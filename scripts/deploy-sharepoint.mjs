#!/usr/bin/env node
/*
 * Publica uma release imutável no SharePoint pela sessão autenticada do FioriAgent.
 * Uso: node scripts/deploy-sharepoint.mjs --version X.Y.Z --web /sites/site --session <id>
 *      [--rpc 47173] [--skip-provision] [--prepare-only] [--expected-origin https://tenant.sharepoint.com]
 *      [--confirm-component-type] (somente após prévia; migração aditiva da coluna Type)
 *      [--public-page NomeReal.aspx] [--mse-layout FullBleed|Contained]
 *      [--pages Administrator.aspx | --admin-only] [--activate-existing] [--stage-dir <nome>]
 * Recusa versão já existente. Grava em tmp/deploy/ o canvas anterior (rollback) e o
 * mapa de listas. Nenhum cookie/token é lido ou gravado: todo acesso roda no navegador.
 * --public-page informa o nome real do .aspx público já criado no site de
 * destino (default 'MiniJoomla.aspx'); o MINIJOOMLA não assume nenhum nome
 * específico de site/template.
 * --pages restringe a publicação exatamente às páginas nomeadas (lista
 * separada por vírgula). E a única forma de publicar sem a página pública:
 * `--pages Administrator.aspx` (ou o alias `--admin-only`) publica somente o
 * painel e NÃO lê, NÃO escreve e NÃO publica nenhuma outra página, nem gera
 * o rollback dela. Sem a opção, o comportamento é o de sempre (público +
 * Administrator.aspx). Trocar o host do site público pertence a outra frente
 * e não é feito por aqui.
 * --admin-only é exclusivo: combiná-lo com --pages ou com --public-page é
 * rejeitado, para não publicar o site público por ambiguidade.
 * --activate-existing permite ativar uma release já enviada por um
 * --prepare-only anterior. Nada é gravado na release: o readback completo por
 * hash contra o manifest local roda ANTES de qualquer escrita em página e
 * aborta se algo divergir. Sem a opção, a recusa de release existente vale.
 * --stage-dir escolhe o nome do diretório de stage dentro de
 * tmp/deploy/<versão> quando for preciso retomar o stage de uma preparação
 * anterior (ex.: `--stage-dir stage` no passo de ativação). Omitido, cada
 * invocação recebe um destino determinístico e ainda inexplorado (`stage`,
 * `stage.2`, ...), porque stage-release.js recusa, de propósito, sobrescrever
 * um stage já criado; sem isso a sequência preparar→ativar colidiria.
 * --mse-layout é opcional; omitido preserva o snippet legado sem wrapper
 * (sem mudança de comportamento). Quando informado, publishPages() envolve
 * a raiz do CMS no wrapper data-spmiddle-host/data-spmiddle-layout real do
 * SPMIDDLE (ver docs/INSTALACAO.md#host-config-e-layout), e buildStage() copia
 * host/spmiddle-layout/{layout.js,layout.css,spmiddle-mse-host.js} do
 * SPMIDDLE byte-for-byte para a release — essa flag não reimplementa nem
 * modifica o algoritmo de layout em nenhum lugar.
 * R-01 aditivo: TODA execução provisiona (se ausente) e RELÊ com checagem
 * ESTRITA a coluna `ModuleLayout` de MiniJoomlaModuleInstances — mesmo com
 * --skip-provision (PLANO-R-01 "Aditivo — armazenamento seguro do layout de
 * módulo"): a flag não substitui a criação necessária; as OUTRAS listas
 * preservam a semântica de --skip-provision (nenhum outro /fields é tocado).
 * Sem evidência compatível (coluna ausente após falha, ou preexistente
 * incompatível: tipo errado/Required/índice/valor padrão), a ATIVAÇÃO é
 * recusada antes de qualquer escrita de página e antes do upload da release.
 * Convenção (desde 0.17.1): --version aqui deve ser o mesmo valor gravado em
 * package.json "version" neste commit, mantendo uma única fonte de verdade
 * para "qual é a versão do MINIJOOMLA". Atualize package.json manualmente
 * antes de publicar; este script não lê nem escreve esse arquivo.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSharePointRestClient } from '../../SPMIDDLE/packages/sharepoint-rest-browser/src/index.js';
import { createProvisioningManager } from '../../SPMIDDLE/packages/sharepoint-provisioning/src/index.js';
import { MINIJOOMLA_SCHEMAS } from '../src/libraries/minijoomla/infrastructure/spmiddle-schemas.js';
import { probeModuleLayoutColumn, probeExtensionTypeColumn, MODULE_LAYOUT_COLUMN } from '../src/libraries/minijoomla/infrastructure/sharepoint-installation.js';
import { mergeExtensionsConfigs } from '../src/libraries/minijoomla/application/joomla-host-config.js';
import { createJoomlaDiscoveryService } from '../src/libraries/minijoomla/application/joomla-discovery.js';
import { packageAsset } from '../src/libraries/minijoomla/application/package-path.js';
import { createSharePointFileClient } from '../../SPMIDDLE/packages/sharepoint-files/src/files.js';
import { createAtomicExtensionKeyGuard } from '../src/libraries/minijoomla/infrastructure/spmiddle-extension-guard.js';
import { assertJoomlaPackageAssets } from '../src/libraries/minijoomla/application/joomla-package-assets.js';
import { createSharePointBrowserBridge } from './sharepoint-package-transport.mjs';
import { applyComponentTypeMigration, assertComponentTypeMigrationConfirmed, hasComponentTypeConfirmation, inspectComponentTypeMigration } from './component-type-migration.js';

const PROJECT = resolve(fileURLToPath(import.meta.url), '..', '..');
const MODERN_SCRIPT_EDITOR = '3a328f0a-99c4-4b28-95ab-fe0847f657a3';
const argv = process.argv.slice(2);
const flag = (name) => argv.includes(`--${name}`);
const confirmComponentType = hasComponentTypeConfirmation(argv);
const option = (name, fallback) => (flag(name) ? argv[argv.indexOf(`--${name}`) + 1] : fallback);
const version = option('version');
const web = option('web');
const session = option('session');
const rpcPort = option('rpc', '47173');
// Nome real do .aspx público é decidido por quem criou a página no site de
// destino (pode ser 'MiniJoomla.aspx' num site genérico ou algo específico
// do site, ex. 'CAMAP-V3.aspx') — nunca hardcodado aqui, o que violaria o
// confinamento de templates instalados fora do MINIJOOMLA.
const publicPage = option('public-page', 'MiniJoomla.aspx');
if (!publicPage.endsWith('.aspx')) throw new TypeError('--public-page requer um nome de arquivo .aspx.');
const ALL_PAGES = { [publicPage]: { attribute: 'data-minijoomla-site', instance: 'minijoomla-site' }, 'Administrator.aspx': { attribute: 'data-minijoomla-admin-root', instance: 'minijoomla-admin' } };
// Publishing is opt-in per page. Without --pages/--admin-only both pages are
// published exactly as before. With it, only the named pages are touched: no
// other page is located, read, written, published, or given a rollback file.
const requestedPages = flag('pages') ? option('pages') : (flag('admin-only') ? 'Administrator.aspx' : null);
// --admin-only é um atalho restritivo: combiná-lo com uma escolha explícita de
// páginas (ou com --public-page) é ambíguo e poderia publicar o site público
// por engano, então é rejeitado em vez de resolvido por precedência.
if (flag('admin-only') && flag('pages')) throw new TypeError('--admin-only é exclusivo e não pode ser combinado com --pages.');
if (flag('admin-only') && flag('public-page')) throw new TypeError('--admin-only é exclusivo e não pode ser combinado com --public-page.');
if (flag('pages') && !requestedPages) throw new TypeError('--pages requer uma lista de páginas .aspx separada por vírgula.');
const selected = requestedPages === null
  ? Object.keys(ALL_PAGES)
  : requestedPages.split(',').map((name) => name.trim()).filter(Boolean);
if (!selected.length) throw new TypeError('--pages requer ao menos uma página .aspx.');
for (const name of selected) {
  if (!name.endsWith('.aspx')) throw new TypeError(`--pages aceita somente nomes de arquivo .aspx: '${name}'.`);
  if (!ALL_PAGES[name]) throw new TypeError(`Página não suportada em --pages: '${name}'. Use ${Object.keys(ALL_PAGES).map((page) => `'${page}'`).join(' ou ')}.`);
}
const PAGES = Object.fromEntries(selected.map((name) => [name, ALL_PAGES[name]]));
const requestedAdminPage = option('admin-page', 'Administrator.aspx');
if (requestedAdminPage !== 'Administrator.aspx' || !requestedAdminPage.endsWith('.aspx')) throw new TypeError('--admin-page deve ser Administrator.aspx.');
const activationTargets = Object.keys(PAGES);
let activationSnapshots = [];
if (requestedPages !== null) console.log(`publicação restrita a: ${Object.keys(PAGES).join(', ')}`);
// Publisher's explicit choice, same two values mse-layout.js accepts; default
// preserves the legacy unwrapped snippet (no behavior change for existing
// publications that never asked for this).
const mseLayout = option('mse-layout', null);
if (mseLayout !== null && !['FullBleed', 'Contained'].includes(mseLayout)) throw new TypeError('--mse-layout aceita somente FullBleed ou Contained.');
const expectedOrigin = option('expected-origin');
if (expectedOrigin && (new URL(expectedOrigin).origin !== expectedOrigin || new URL(expectedOrigin).protocol !== 'https:')) throw new TypeError('--expected-origin requer uma origem HTTPS exata.');
if (!/^\d+\.\d+\.\d+$/.test(version ?? '') || !web?.startsWith('/') || !session || !/^\d+$/.test(rpcPort)) throw new TypeError('Informe --version X.Y.Z --web /sites/site --session <id> [--rpc <porta>].');
const extensionFiles = argv.flatMap((arg, index) => arg === '--extensions-config' ? [argv[index + 1]] : []);
if (extensionFiles.some((file) => !file || file.startsWith('--'))) throw new TypeError('--extensions-config requer caminho JSON local.');
const extensionConfig = extensionFiles.length ? mergeExtensionsConfigs(extensionFiles.map((file) => JSON.parse(readFileSync(resolve(file), 'utf8'))), { webUrl: web }) : {};
const assets = `${web}/SiteAssets/minijoomla`;
const release = `${assets}/releases/${version}`;
const output = join(PROJECT, 'tmp', 'deploy', version);
mkdirSync(output, { recursive: true });

const bridge = createSharePointBrowserBridge({ web, session, rpcPort, expectedOrigin });
const browser = bridge.callInBrowser;
const bridgeFetch = bridge.bridgeFetch;

async function provision() {
  const transport = createSharePointRestClient({ webUrl: web, fetchImpl: bridgeFetch });
  for (const schema of Object.values(MINIJOOMLA_SCHEMAS)) {
    const safeSchema = schema.internalName === MINIJOOMLA_SCHEMAS.extensions.internalName
      ? { ...schema, fields: schema.fields.map((field) => field.internalName === 'Type' && field.type === 'Choice'
        ? { ...field, choices: field.choices.filter((choice) => choice !== 'Component') } : field) }
      : schema;
    const manager = createProvisioningManager({ schema: safeSchema, transport });
    const { actions } = await manager.inspect();
    for (const action of actions) {
      if (action.supported === false) { console.log(`skip ${schema.internalName}: ${action.kind} ${action.target ?? ''}`); continue; }
      const { __metadata, ...body } = action.body ?? {};
      if (action.kind === 'field' && body.Choices) {
        // O tenant recusa Choices no POST genérico: cria o campo e aplica as opções depois.
        const { Choices, ...create } = body;
        await transport.request(action.path, { method: 'POST', body: create });
        await transport.request(`${action.path}/getbyinternalnameortitle('${body.InternalName}')`, { method: 'MERGE', body: { Choices: Choices.results ?? Choices }, etag: '*', allowWildcardEtag: true });
      } else await transport.request(action.path, { method: action.method, body });
    }
    // inspect só cria campos ausentes: opções novas de um Choice existente precisam de MERGE.
    for (const field of safeSchema.fields.filter((item) => item.type === 'Choice' && !(schema.internalName === MINIJOOMLA_SCHEMAS.extensions.internalName && item.internalName === 'Type'))) {
      await transport.request(`${web}/_api/web/lists/getbytitle('${schema.displayName}')/fields/getbyinternalnameortitle('${field.internalName}')`, { method: 'MERGE', body: { Choices: field.choices }, etag: '*', allowWildcardEtag: true });
    }
    const pending = (await manager.verify()).actions.filter((action) => action.supported !== false);
    if (pending.length) throw new Error(`${schema.internalName}: ${pending.length} ações pendentes após provisionar.`);
    console.log(`lista ok: ${schema.internalName} (${actions.length} ações)`);
  }
}

/*
 * Aditivo R-01 (PLANO-R-01 "Aditivo — armazenamento seguro do layout de
 * módulo", aprovado em 11/12/2026): provisionamento ADITIVO e IDEMPOTENTE da
 * coluna `ModuleLayout` (texto opcional, sem índice nem valor padrão) na
 * lista `MiniJoomlaModuleInstances`, + READBACK ESTRITO. Diferente das
 * outras listas (semântica preservada: --skip-provision não toca em nada
 * de esquema), ESTA coluna é provisionada e relida EM TODA execução, mesmo
 * com --skip-provision: o painel R-01 depende dela e a flag não pode ser
 * usada como substituto da criação necessária ("Não usar --skip-provision
 * como substituto da criação necessária").
 *
 * Sequência (PLANO-R-01: "Antes da publicação, inspeção somente leitura do
 * nome interno, tipo e obrigatoriedade. Se ausente, provisionar pelo
 * mecanismo existente e reler para confirmar tipo e propriedades; se já
 * existir incompatível, interromper sem alterá-la"):
 *
 *   1. probeModuleLayoutColumn (somente leitura, ESTRITO: InternalName/
 *      TypeAsString/Required/Indexed/EnforceUniqueValues/DefaultValue) —
 *      o provisionador atual do SPMIDDLE verifica PRESENÇA, não tipo;
 *   2. coluna ausente → criação PELO MECANISMO SUPORTADO
 *      (createProvisioningManager do SPMIDDLE sobre um schema derivado
 *      SOMENTE da coluna; a LISTA em si nunca é criada aqui — sem lista há
 *      recusa, não adoção);
 *   3. RELEITURA estrita em todos os desfechos — criação concorrente
 *      benigna (alguém criou a coluna certa entre inspeção e POST:
 *      conflito/400) é ACEITA pela releitura; criação com falha parcial
 *      (503) ou permissão negada (403) é RECUSA com estado reinspecionado:
 *      a operação é aditiva e repete sem duplicar;
 *   4. coluna PREEXISTENTE incompatível (tipo errado, Required=true,
 *      índice/valor padrão) → INTERROMPE sem alterá-la — nenhum MERGE de
 *      correção, nenhum dado apagado;
 *   5. sem EVIDÊNCIA compatível no final → nenhuma escrita de página: a
 *      ativação é RECUSADA (nenhum rollback gerado, nenhum canvas tocado).
 */
async function provisionModuleLayoutColumn() {
  const transport = createSharePointRestClient({ webUrl: web, fetchImpl: bridgeFetch });
  const refused = (detail) => new Error(`Ativacao recusada: coluna ModuleLayout de MiniJoomlaModuleInstances sem evidencia compativel. ${detail} Nenhuma pagina foi alterada; repita o deploy apos tratar o estado real da lista (operacao aditiva, nenhum dado existente foi apagado ou alterado).`);
  const probe = () => probeModuleLayoutColumn({ transport, webUrl: web }).catch((error) => {
    // Erros de transporte da sondagem (403/5xx/rede/forma inesperada)
    // PROPAGAM como recusa explícita com a causa real — nunca como ausência
    // ou compatibilidade presumida (o probe já é fail-closed; aqui apenas
    // nomeamos a recusa para o operador).
    throw refused(`Sondagem falhou (HTTP ${Number.isInteger(error?.status) ? error.status : '?'} ${String(error?.message ?? error).slice(0, 180)}).`);
  });
  const before = await probe();
  if (before.reason === 'list-missing') throw refused(`A lista ${MODULE_LAYOUT_COLUMN.listTitle} nao existe neste site.`);
  if (before.reason === 'incompatible') throw refused(`Coluna preexistente incompativel (${before.issues.join(', ')}); o deploy nao a altera.`);
  if (before.reason === 'compatible') {
    console.log(`coluna ModuleLayout ok (readback estrito: tipo ${before.evidence.typeAsString}, Required=${before.evidence.required})`);
    return before;
  }
  // field-missing: criação PELO MECANISMO SUPORTADO (SPMIDDLE), restrita
  // exatamente à coluna — schema derivado, nunca a lista inteira.
  const instances = MINIJOOMLA_SCHEMAS.moduleInstances;
  const singleFieldSchema = { ...instances, fields: instances.fields.filter((field) => field.internalName === MODULE_LAYOUT_COLUMN.internalName), indexes: [] };
  // O transporte REST usa JSON sem metadata OData, como no provisionamento
  // geral acima. A ação do SPMIDDLE inclui metadata para modo verbose;
  // encaminhá-la ao endpoint nometadata é recusado pelo SharePoint.
  const fieldTransport = {
    ...transport,
    request(path, options = {}) {
      if (options.method !== 'POST' || !options.body) return transport.request(path, options);
      const { __metadata, ...body } = options.body;
      return transport.request(path, { ...options, body });
    }
  };
  const manager = createProvisioningManager({ schema: singleFieldSchema, transport: fieldTransport });
  const inspected = await manager.inspect();
  if (inspected.missing) throw refused(`A lista ${MODULE_LAYOUT_COLUMN.listTitle} desapareceu durante a inspecao.`);
  const planned = inspected.actions.filter((action) => action.kind === 'field' && action.target === MODULE_LAYOUT_COLUMN.internalName);
  const applied = planned.length
    ? await manager.apply({ confirm: true })
    : { results: [] };
  // RELEITURA estrita em todos os desfechos (inclusive criação concorrente
  // entre a sonda e o planejamento): a leitura final é a única evidência,
  // nunca o status da apply. Compatível → prossegue; qualquer outra
  // condição → recusa com estado reinspecionado ("repetir somente após
  // inspeção do estado").
  const after = await probeModuleLayoutColumn({ transport, webUrl: web });
  if (after.reason === 'compatible') {
    const failures = applied.results.filter((result) => result.status === 'failed');
    const outcome = planned.length && failures.length ? 'criação concorrente confirmada pela releitura' : 'criada e confirmada';
    console.log(`coluna ModuleLayout ${outcome} (readback estrito: tipo ${after.evidence.typeAsString}, Required=${after.evidence.required})`);
    return after;
  }
  const failures = applied.results.filter((result) => result.status === 'failed');
  const cause = failures.length ? `Falha na criacao (${failures.map((result) => `${result.action.target}: ${result.error?.status ?? result.error?.message}`).join('; ')}).` : '';
  throw refused(`${cause} Releitura: ${after.reason}${after.issues ? ` (${after.issues.join(', ')})` : ''}.`);
}

async function probeComponentTypeColumn() {
  const transport = createSharePointRestClient({ webUrl: web, fetchImpl: bridgeFetch });
  const result = await inspectComponentTypeMigration({
    probe: () => probeExtensionTypeColumn({ transport, webUrl: web })
  });
  const state = result.reason === 'compatible'
    ? 'já compatível'
    : result.reason === 'incompatible'
      ? `incompatível (${result.issues.join(', ')}; opções atuais: ${JSON.stringify(result.field?.choices)})`
      : result.reason;
  console.log(`prévia somente leitura da coluna Type: ${state}`);
  return result;
}

async function migrateComponentTypeChoice(initialProbe) {
  const transport = createSharePointRestClient({ webUrl: web, fetchImpl: bridgeFetch });
  const readback = await applyComponentTypeMigration({
    initialProbe,
    probe: () => probeExtensionTypeColumn({ transport, webUrl: web }),
    confirmed: confirmComponentType,
    mergeChoices: (choices) => transport.request(`${web}/_api/web/lists/getbytitle('MiniJoomlaExtensions')/fields/getbyinternalnameortitle('Type')`, {
      method: 'MERGE', body: { Choices: choices }, etag: '*', allowWildcardEtag: true
    })
  });
  console.log('opção Component confirmada por readback estrito da coluna Type');
  return readback;
}

// Published packages must already exist and match the pinned bytes before any write.
async function verifyExtensionPackages() {
  for (const root of extensionConfig.joomlaDiscoveryRoots ?? []) {
    const client = createSharePointFileClient({ transport: createSharePointRestClient({ webUrl: web, fetchImpl: bridgeFetch }), libraryPath: root.baseUrl });
    const files = {
      listFolders: client.listFoldersAll,
      async downloadFile({ folderPath, fileName, maxBytes }) {
        const path = packageAsset(root.baseUrl, [folderPath, fileName].filter(Boolean).join('/'));
        const base64 = await browser(`
          const response = await fetch(${JSON.stringify(path)}, { cache: 'no-store', credentials: 'same-origin' });
          if (!response.ok || response.redirected) throw new Error('Pacote indisponivel ou redirecionado.');
          const limit = ${JSON.stringify(maxBytes)};
          const announced = response.headers.get('content-length');
          if (announced !== null && Number(announced) > limit) { await response.body?.cancel(); throw new Error('Limite do pacote excedido.'); }
          const reader = response.body.getReader(); const chunks = []; let total = 0;
          try { while (true) { const { done, value } = await reader.read(); if (done) break; total += value.byteLength;
            if (total > limit) { await reader.cancel(); throw new Error('Limite do pacote excedido.'); } chunks.push(value); }
          } finally { reader.releaseLock(); }
          const bytes = new Uint8Array(total); let offset = 0;
          for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
          let binary = ''; for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
          return btoa(binary);`);
        return { data: Buffer.from(base64, 'base64') };
      }
    };
    const service = createJoomlaDiscoveryService({ roots: [{ ...root, discover: true, files }] });
    const report = await service.scanReport();
    if (!report.complete || !report.entries.length || report.entries.some((entry) => entry.error)) throw new Error(`Preflight XML falhou: ${root.id}.`);
    const descriptors = [];
    for (const candidate of report.entries) descriptors.push(await service.verify(candidate));
    assertJoomlaPackageAssets(extensionConfig, descriptors);
    console.log(`pacote XML verificado sem executar codigo: ${root.id}`);
  }
}

async function listMap() {
  const titles = Object.fromEntries(Object.entries(MINIJOOMLA_SCHEMAS).map(([domain, schema]) => [domain, schema.displayName]));
  return Object.fromEntries(await browser(`const out = [];
    for (const [domain, title] of Object.entries(${JSON.stringify(titles)})) out.push([domain, { listId: (await call('web/lists/getbytitle(' + q(title) + ')?$select=Id')).body.Id }]);
    return out;`));
}

function walk(dir) {
  return readdirSync(dir).flatMap((name) => { const path = join(dir, name); return statSync(path).isDirectory() ? walk(path) : [path]; });
}

// Só o que é global no CSS administrativo precisa virar raiz do escopo.
function scopedAdminCss(css) {
  return `@scope ([data-minijoomla-admin-root]) {\n${css.replace(/^(:root|body)\s*\{/gm, ':scope{')}\n}\n`;
}

// O stage é a matriz local dos bytes enviados. `stage-release.js` recusa de
// propósito qualquer destino já existente, então cada invocação precisa do seu
// próprio diretório: sem isso, o passo 2 (`--activate-existing`) morreria ao
// tentar regravar o stage criado pelo passo 1 (`--prepare-only`), antes mesmo
// do readback e de qualquer escrita em página. `--stage-dir` permite retomar
// explicitamente o stage de uma preparação anterior; sem ele, o destino é
// determinístico e novo (`stage`, `stage.2`, ...), nunca reaproveitado.
function resolveStageDir() {
  const explicit = option('stage-dir');
  if (explicit) {
    if (basename(explicit) !== explicit) throw new TypeError('--stage-dir deve ser um diretório dentro de tmp/deploy/<versão> (ex.: stage-ativacao).');
    return join('tmp', 'deploy', version, explicit);
  }
  const parent = join(PROJECT, 'tmp', 'deploy', version);
  try {
    if (!existsSync(join(parent, 'stage'))) return join('tmp', 'deploy', version, 'stage');
    for (let n = 2; n < 1000; n += 1) {
      const candidate = join('tmp', 'deploy', version, `stage.${n}`);
      if (!existsSync(join(PROJECT, candidate))) return candidate;
    }
    throw new Error('Não foi possível reservar um diretório de stage novo.');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return join('tmp', 'deploy', version, 'stage');
  }
}

function buildStage(lists) {
  const stage = resolveStageDir();
  execFileSync(process.execPath, ['scripts/stage-release.js', '--version', version, '--output', stage, '--target', 'all'], { cwd: PROJECT, stdio: 'inherit' });
  const root = join(PROJECT, stage);
  const host = readFileSync(join(PROJECT, 'host-adapters', 'modern-script-editor', 'host.js'), 'utf8')
    .replace('/* MINIJOOMLA_CONFIG */ null', () => JSON.stringify({ webUrl: web, libraryPath: assets, lists, ...extensionConfig }));
  if (host.includes('/* MINIJOOMLA_CONFIG */ null')) throw new Error('Host com configuração não substituída.');
  mkdirSync(join(root, 'host'), { recursive: true });
  writeFileSync(join(root, 'host', 'host.js'), host);
  writeFileSync(join(root, 'host', 'installation-context.js'), readFileSync(join(PROJECT, 'host-adapters', 'modern-script-editor', 'installation-context.js')));
  writeFileSync(join(root, 'host', 'installation-preflight.js'), readFileSync(join(PROJECT, 'host-adapters', 'modern-script-editor', 'installation-preflight.js')));
  writeFileSync(join(root, 'host', 'mse-layout.js'), readFileSync(join(PROJECT, 'host-adapters', 'modern-script-editor', 'mse-layout.js')));
  writeFileSync(join(root, 'host', 'roots-window.js'), readFileSync(join(PROJECT, 'host-adapters', 'modern-script-editor', 'roots-window.js')));
  writeFileSync(join(root, 'host', 'loader.js'), `import(${JSON.stringify(`${release}/host/host.js`)}).catch((error) => console.error('MINIJOOMLA: falha ao importar o host.', error));\n`);
  writeFileSync(join(root, 'host', 'admin.scoped.css'), scopedAdminCss(readFileSync(join(PROJECT, 'src', 'media', 'templates', 'administrator', 'atum', 'css', 'template.css'), 'utf8')));
  // FullBleed/Contained layout wrapper assets: the real SPMIDDLE host adapter,
  // byte-for-byte, same three files scripts/stage-generic-installation.js
  // already copies for the offline copyable package. Publishing a page's
  // snippet with data-spmiddle-host/data-spmiddle-layout requires these to
  // exist at this exact path; mse-layout.js (host above) only looks for the
  // CSS/module here, it never fabricates the layout algorithm itself.
  mkdirSync(join(root, 'host', 'spmiddle-layout'), { recursive: true });
  for (const name of ['layout.js', 'layout.css', 'spmiddle-mse-host.js']) {
    writeFileSync(join(root, 'host', 'spmiddle-layout', name), readFileSync(join(PROJECT, '..', 'SPMIDDLE', 'host-adapters', 'modern-script-editor', name)));
  }
  return walk(root).map((path) => ({ path, name: relative(root, path).split(sep).join('/') }));
}

// Sites SharePoint com a feature "Document ID" ativada injetam metadados
// XML dentro do primeiro `<head>` (ou, na ausência de um, logo após o fim
// do byte original) de todo arquivo `.html` enviado via REST — confirmado
// nesta iteração por upload de sondagem descartável num site de teste real
// (ver tmp/it7-investigation, removido após a sondagem): o conteúdo
// original sempre aparece intacto como PREFIXO exato dos bytes remotos; a
// injeção é estritamente um APÊNDICE, nunca uma truncagem/alteração do
// conteúdo original. `.js`/`.css`/`.json` saem bit-a-bit idênticos (o
// recurso só atua em `.html`). Por isso, só para `.html`, a verificação
// aceita esse apêndice SE E SOMENTE SE os primeiros `byteLength` bytes
// remotos repetirem o hash SHA-256 original exato — qualquer divergência
// no prefixo (truncagem, corrupção, substituição de conteúdo) continua
// rejeitada. Todas as outras extensões mantêm a exigência de hash idêntico
// de sempre, sem excecão.
const WEAK_INTEGRITY_EXTENSIONS = new Set(['.html']);
// Leitura de volta + hash, sem escrever nada. Usada pelo upload (após gravar)
// e por --activate-existing, que precisa provar que a release já enviada
// continua íntegra contra o manifest local ANTES de tocar qualquer página.
async function verifyReadback(files) {
  const integrity = files.map(({ path, name }) => {
    const bytes = readFileSync(path);
    return { name, sha256: createHash('sha256').update(bytes).digest('hex'), byteLength: bytes.length, weakIntegrity: WEAK_INTEGRITY_EXTENSIONS.has(name.slice(name.lastIndexOf('.')).toLowerCase()) };
  });
  for (let i = 0; i < integrity.length; i += 8) {
    const chunk = integrity.slice(i, i + 8);
    await browser(`const hex = (buffer) => [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
      await Promise.all(${JSON.stringify(chunk)}.map(async (file) => {
        const parts = file.name.split('/');
        const leaf = parts.pop();
        const folder = [${JSON.stringify(release)}, ...parts].join('/');
        const remote = await (await fetch(folder + '/' + leaf + '?verify=' + Date.now(), { cache: 'no-store' })).arrayBuffer();
        if (file.weakIntegrity) {
          if (remote.byteLength < file.byteLength) throw new Error('arquivo truncado pelo servidor (verificação frouxa .html): ' + file.name);
          const prefix = remote.slice(0, file.byteLength);
          if (hex(await crypto.subtle.digest('SHA-256', prefix)) !== file.sha256) throw new Error('prefixo divergente do conteúdo original (verificação frouxa .html): ' + file.name);
        } else if (hex(await crypto.subtle.digest('SHA-256', remote)) !== file.sha256) throw new Error('hash divergente: ' + file.name);
      }));
      return true;`);
    process.stdout.write(`\r${Math.min(i + 8, integrity.length)}/${integrity.length} verificados`);
  }
  console.log();
}
async function upload(files) {
  const folders = [...new Set(files.flatMap(({ name }) => name.split('/').slice(0, -1).map((_, i, parts) => parts.slice(0, i + 1).join('/'))))].sort();
  const shared = [assets, `${assets}/releases`, `${assets}/uploads`, `${assets}/extensions`, `${assets}/templates`];
  await browser(`for (const folder of ${JSON.stringify(shared)}) {
      const node = 'web/GetFolderByServerRelativePath(decodedurl=' + q(folder) + ')/Exists';
      if (!(await call(node)).body.value) await call('web/folders/addusingpath(decodedurl=' + q(folder) + ')', { method: 'POST' });
    }
    // Idempotente: o FIORI repete a expressão por CDP quando o evaluate do Playwright lança, e a 2ª execução achava as
    // pastas já criadas (400 "already exists"). A imutabilidade continua garantida pela recusa de release existente
    // antes de qualquer escrita e pelos uploads com overwrite=false.
    for (const folder of ${JSON.stringify([release, ...folders.map((folder) => `${release}/${folder}`)])}) {
      if (!(await call('web/GetFolderByServerRelativePath(decodedurl=' + q(folder) + ')/Exists')).body.value) await call('web/folders/addusingpath(decodedurl=' + q(folder) + ')', { method: 'POST' });
    }
    return true;`);
  for (let i = 0; i < files.length; i += 8) {
    const chunk = files.slice(i, i + 8).map(({ path, name }) => {
      const bytes = readFileSync(path);
      return { name, base64: bytes.toString('base64') };
    });
    await browser(`await Promise.all(${JSON.stringify(chunk)}.map(async (file) => {
        const bytes = Uint8Array.from(atob(file.base64), (char) => char.charCodeAt(0));
        const parts = file.name.split('/');
        const leaf = parts.pop();
        const folder = [${JSON.stringify(release)}, ...parts].join('/');
        await call('web/GetFolderByServerRelativePath(decodedurl=' + q(folder) + ')/Files/addusingpath(decodedurl=' + q(leaf) + ',overwrite=false)', { method: 'POST', body: bytes });
      }));
      return true;`);
    process.stdout.write(`\r${Math.min(i + 8, files.length)}/${files.length} enviados`);
  }
  await verifyReadback(files);
}

async function publishPages() {
  // B.5: UM único preflight (o do chamador) fornece os snapshots usados para
  // rollback E para a revalidação pré-MERGE — nunca leituras separadas.
  if (!Array.isArray(activationSnapshots) || activationSnapshots.length !== Object.keys(PAGES).length) throw new Error('Preflight de páginas incompleto; nenhuma gravação foi realizada.');
  const preflight = activationSnapshots;
  for (const [page, { attribute, instance }] of Object.entries(PAGES)) {
    const snapshot = preflight.find((row) => row.page === page);
    if (!snapshot) throw new Error(`Preflight ausente para ${page}.`);
    const script = mseLayout
      ? `<link rel="stylesheet" data-minijoomla-mse-layout href="${release}/host/spmiddle-layout/layout.css">\n<div data-spmiddle-host data-spmiddle-instance="${instance}" data-spmiddle-layout="${mseLayout}">\n  <div ${attribute}></div>\n</div>\n<script src="${release}/host/loader.js"></script>\n`
      : `<div ${attribute}></div>\n<script src="${release}/host/loader.js"></script>\n`;
    // getbytitle('Site Pages') responde 404 ("List '...' does not exist") de
    // forma consistente neste tenant, mesmo a lista existindo (confirmado
    // nesta iteração: GetList(url) e $filter=Title eq '...' funcionam contra
    // a mesma lista) — causa raiz real do SharePoint, não um bug deste
    // script. Localizar por Id (lists(guid'...')) evita o método getbytitle
    // por completo.
      const locate = `const listId = (await call('web/lists?$select=Id&$filter=BaseTemplate eq 119')).body.value[0].Id;
      const list = "web/lists(guid'" + listId + "')";
      const row = (await call(list + '/items(' + ${JSON.stringify(snapshot.id)} + ')?$select=Id,FileRef,FileLeafRef')).body;
      const current = await call(list + '/items(' + row.Id + ')?$select=CanvasContent1');`;
    const result = await browser(`${locate}
       if(current.etag!==${JSON.stringify(snapshot.etag)}||current.body.CanvasContent1!==${JSON.stringify(snapshot.canvas)})throw new Error('Página mudou depois do preflight; nenhum MERGE foi feito.');
       const decoded = String(current.body.CanvasContent1||'').replace(/&quot;/g,'"').replace(/&#58;/g,':').replace(/&amp;/g,'&');
       const controls=[...decoded.matchAll(/data-sp-webpartdata=/g)].length;
       const mse=[...decoded.matchAll(/"id"\s*:\s*"${MODERN_SCRIPT_EDITOR}"/g)].length;
       if(controls>1&&mse>0)throw new Error('deploy-sharepoint recusa página híbrida antes do MERGE.');
       const canvas = new DOMParser().parseFromString(current.body.CanvasContent1, 'text/html');
      const parts = [...canvas.querySelectorAll('[data-sp-webpartdata]')].filter((node) => JSON.parse(node.getAttribute('data-sp-webpartdata')).id === ${JSON.stringify(MODERN_SCRIPT_EDITOR)});
      if (parts.length !== 1) throw new Error('esperado um Modern Script Editor em ' + row.FileLeafRef);
      const data = JSON.parse(parts[0].getAttribute('data-sp-webpartdata'));
      Object.assign(data.properties, { script: ${JSON.stringify(script)}, scriptCode: ${JSON.stringify(script)}, removePadding: true });
      parts[0].setAttribute('data-sp-webpartdata', JSON.stringify(data));
      await call(list + '/items(' + row.Id + ')', { method: 'POST', headers: { 'Content-Type': 'application/json;odata=nometadata', 'X-HTTP-Method': 'MERGE', 'IF-MATCH': current.etag }, body: JSON.stringify({ CanvasContent1: canvas.body.innerHTML }) });
      const file = 'web/GetFileByServerRelativePath(decodedurl=' + q(row.FileRef) + ')';
      const state = (await call(file + '?$select=Level')).body;
      if (state.Level !== 1) await call(file + '/Publish(' + q(${JSON.stringify(`MINIJOOMLA ${version}`)}) + ')', { method: 'POST' });
       return { page: row.FileLeafRef };`);
    console.log(`página publicada: ${result.page}`);
  }
}

// Recusa antes de qualquer escrita: versão já publicada é imutável.
const releaseExists = await browser(`return (await call('web/GetFolderByServerRelativePath(decodedurl=' + q(${JSON.stringify(release)}) + ')/Exists')).body.value;`);
if (releaseExists && !flag('activate-existing')) throw new Error(`Release ${version} já existe; publique uma versão nova ou use --activate-existing para apenas ativar a release já enviada.`);
await verifyExtensionPackages();
const componentTypePreview = await probeComponentTypeColumn();
assertComponentTypeMigrationConfirmed(componentTypePreview, confirmComponentType);
if (!flag('skip-provision')) await provision();
// R-01 aditivo: A coluna ModuleLayout é provisionada e RELIDA EM TODA
// execução, incluindo --skip-provision (aditiva e restrita a ela; as outras
// listas preservam a semântica da flag). Sem EVIDÊNCIA compatível ao final,
// a ativação é RECUSADA: nenhuma escrita de página acontece. O gate roda
// antes do stage/upload — a release imutável nem começa a ser enviada.
await provisionModuleLayoutColumn();
await migrateComponentTypeChoice(componentTypePreview);
const lists = await listMap();
if (extensionConfig.joomlaDiscoveryRoots?.length && !await createAtomicExtensionKeyGuard({ transport: createSharePointRestClient({ webUrl: web, fetchImpl: bridgeFetch }), webUrl: web, listId: lists.extensions?.listId })()) throw new Error('Ativacao XML bloqueada: Key precisa de Indexed e EnforceUniqueValues reais no catalogo. Nenhuma pagina foi alterada.');
writeFileSync(join(output, 'lists.json'), JSON.stringify(lists, null, 2));
   const files = buildStage(lists);
  if (flag('activate-existing')) {
  // Ativação de release já enviada: nada é gravado na release. O readback
  // completo por hash contra o manifest local roda ANTES de qualquer escrita
  // em página; qualquer divergência (arquivo ausente, truncado ou alterado)
  // aborta sem tocar o site.
  console.log(`--activate-existing: verificando a release já enviada ${release} contra o manifest local`);
  await verifyReadback(files);
} else await upload(files);
const remote = await browser(`const walk = async (folder) => {
    const node = 'web/GetFolderByServerRelativePath(decodedurl=' + q(folder) + ')';
    const inner = (await call(node + '/Files?$select=Name')).body.value.length;
    const children = (await call(node + '/Folders?$select=ServerRelativeUrl')).body.value;
    let total = inner;
    for (const child of children) total += await walk(child.ServerRelativeUrl);
    return total;
  };
  return walk(${JSON.stringify(release)});`);
if (remote !== files.length) throw new Error(`Release incompleta no servidor: ${remote}/${files.length}.`);
console.log(`servidor confirma ${remote} arquivos`);
if (!flag('prepare-only')) {
  const targetResult = await browser(`const listId=(await call('web/lists?$select=Id&$filter=BaseTemplate eq 119')).body.value[0].Id;const list="web/lists(guid'"+listId+"')";const rows=[];for(const page of ${JSON.stringify(activationTargets)}){const matches=(await call(list+"/items?$select=Id,FileRef,FileLeafRef&$filter=FileLeafRef eq "+q(page))).body.value;if(matches.length!==1)throw new Error('Página não localizada de forma única: '+page);const current=await call(list+'/items('+matches[0].Id+')?$select=CanvasContent1');const decoded=String(current.body.CanvasContent1||'').replace(/&quot;/g,'"').replace(/&#58;/g,':').replace(/&amp;/g,'&');const controls=[...decoded.matchAll(/data-sp-webpartdata=/g)].length;const mse=[...decoded.matchAll(/"id"\s*:\s*"${MODERN_SCRIPT_EDITOR}"/g)].length;if(controls>1&&mse>0)throw new Error('deploy-sharepoint recusa página híbrida '+page);rows.push({page,id:matches[0].Id,fileRef:matches[0].FileRef,etag:current.etag,canvas:current.body.CanvasContent1});}return rows;`);
  const targets = Array.isArray(targetResult) ? targetResult : targetResult?.value?.value ?? targetResult?.value?.rows ?? targetResult?.value ?? [];
  const publicationTargets = Object.keys(PAGES);
  if (!Array.isArray(targets) || publicationTargets.some((page) => !targets.some((target) => target.page === page))) throw new Error('Preflight obrigatório de site/painel incompleto; nenhuma escrita iniciada.');
  activationSnapshots = targets;
  for (const page of publicationTargets) {
    const target = targets.find((item) => item.page === page);
    if (!target) throw new Error(`Snapshot de preflight ausente: ${page}.`);
    writeFileSync(join(output, `rollback-${page}.html`), target.canvas);
  }
  await publishPages();
  console.log(`release ${version} ativa em ${release}`);
  try {
    const references = await browser(`const listId=(await call('web/lists?$select=Id&$filter=BaseTemplate eq 119')).body.value[0].Id;const list="web/lists(guid'"+listId+"')";const rows=[];let next=list+"/items?$select=FileLeafRef,CanvasContent1&$filter=FSObjType eq 0";while(next){const response=await call(next);const body=response.body;if(!Array.isArray(body?.value))throw new Error('Resposta paginada de Site Pages inválida.');rows.push(...body.value);next=body['@odata.nextLink']||body['odata.nextLink']||null;}return{value:rows.flatMap(row=>[...String(row.CanvasContent1||'').matchAll(/SiteAssets\\/minijoomla\\/releases\\/(\\d+\\.\\d+\\.\\d+)/g)].filter(match=>match[1]!==${JSON.stringify(version)}).map(match=>({page:row.FileLeafRef,version:match[1]})))};`);
    for (const item of (Array.isArray(references) ? references : references?.value ?? [])) console.warn(`Página ${item.page} ainda referencia releases/${item.version}/; confira o inventário e o canvas antes de alterar a referência. O suporte a páginas híbridas foi aposentado.`);
  } catch (error) { console.warn(`Inventário pós-ativação não disponível: ${error.message}`); }
} else console.log(`release ${version} preparada e verificada; paginas nao alteradas: ${release}`);
