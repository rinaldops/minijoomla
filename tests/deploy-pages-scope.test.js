import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PROJECT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TMP = join(PROJECT, 'tmp');
const SCRIPT = join(PROJECT, 'scripts', 'deploy-sharepoint.mjs');
const PUBLIC_PAGE = 'MiniJoomla.aspx';
const ADMIN_PAGE = 'Administrator.aspx';
const VERSION = '0.17.14';

/**
 * Stand-in for the FioriAgent browser bridge. Every SharePoint interaction in
 * deploy-sharepoint.mjs funnels through rpc('browser.evaluate', ...), so a
 * local HTTP server passed as --rpc records each expression the script would
 * have evaluated in a real browser and answers with deterministic values.
 * Nothing here contacts SharePoint, so the test asserts on the real execution
 * path (which pages the script addresses) without any network access.
 * `moduleLayout` models the R-01 strict column gate: 'compatible' (default,
 * read-only probe only), 'absent' (gate creates via POST /fields), or an
 * incompatible shape ('required', 'number', 'default', 'indexed'), plus
 * 'list-missing' to refuse without creating the list.
 */
/**
 * Real staged file count, read from the release the script itself built in
 * tmp/deploy/<version>/stage. Deriving it here (instead of hardcoding a
 * number) keeps the comparison honest: the assertion is "the server agrees
 * with what we staged", not "the server agrees with a constant".
 */
function countStagedFiles() {
  const stage = join(PROJECT, 'tmp', 'deploy', VERSION, 'stage');
  const walk = (dir) => readdirSync(dir, { withFileTypes: true })
    .reduce((total, entry) => total + (entry.isDirectory() ? walk(join(dir, entry.name)) : 1), 0);
  return existsSync(stage) ? walk(stage) : 0;
}

export function startBridge({ releaseExists = true, stagedFiles = 0, hybridPage = false, moduleLayout = 'compatible', componentType = 'compatible' } = {}) {
  const seen = [];
  const restSeen = [];
  let canvasReads = 0;
  let pageReads = 0;
  // Estado real da coluna ModuleLayout para o gate estrito R-01: a criação
  // (POST /fields) muda o estado para a coluna compatível criada.
  const moduleLayoutStates = {
    compatible: { InternalName: 'ModuleLayout', Title: 'ModuleLayout', TypeAsString: 'Text', Required: false, Indexed: false, EnforceUniqueValues: false, DefaultValue: null },
    required: { InternalName: 'ModuleLayout', Title: 'ModuleLayout', TypeAsString: 'Text', Required: true, Indexed: false, EnforceUniqueValues: false, DefaultValue: null },
    number: { InternalName: 'ModuleLayout', Title: 'ModuleLayout', TypeAsString: 'Number', Required: false, Indexed: false, EnforceUniqueValues: false, DefaultValue: null },
    default: { InternalName: 'ModuleLayout', Title: 'ModuleLayout', TypeAsString: 'Text', Required: false, Indexed: false, EnforceUniqueValues: false, DefaultValue: 'grade' },
    indexed: { InternalName: 'ModuleLayout', Title: 'ModuleLayout', TypeAsString: 'Text', Required: false, Indexed: true, EnforceUniqueValues: false, DefaultValue: null }
  };
  let componentTypeMerges = 0;
  const componentTypeField = () => ({
    InternalName: 'Type', TypeAsString: 'Choice', Required: true, Indexed: false,
    EnforceUniqueValues: false, Choices: { results: componentType === 'compatible' ? ['Module', 'Plugin', 'Component'] : ['Module', 'Plugin'] },
    DefaultValue: null
  });
  const answerRest = (data, status = 200) => data === null
    ? { status, headers: {}, text: '' }
    : { status, headers: {}, text: JSON.stringify(data) };
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => { body += chunk; });
    request.on('end', () => {
      const { method, params } = JSON.parse(body || '{}');
      const expression = params?.expression ?? '';
      const answer = (data) => {
        const payload = JSON.stringify({ result: { ok: true, data } });
        response.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) });
        response.end(payload);
      };
      if (method !== 'browser.evaluate') return answer({});
      seen.push(expression);
      if (expression.includes('const r=await fetch(')) restSeen.push(expression);
      // O preflight executa no navegador real: a expressão conta os controles
      // do canvas e lança a recusa híbrida. A ponte simulada reproduz o
      // veredito do navegador para a página-alvo do cenário híbrido.
      if (hybridPage && expression.includes('for(const page of') && expression.includes(`"${PUBLIC_PAGE}"`)) {
        return answer({ failure: `deploy-sharepoint recusa página híbrida ${PUBLIC_PAGE}` });
      }
      if (expression.includes('for(const page of')) {
        // O preflight endereça exatamente as páginas na expressão (achado 8):
        // responder somente as páginas nomeadas, com canvas híbrido quando pedido.
        const named = [PUBLIC_PAGE, ADMIN_PAGE].filter((page) => expression.includes(`"${page}"`));
        const rows = named.map((page) => ({
          page,
          id: page === ADMIN_PAGE ? 8 : 7,
          etag: '"snapshot"',
          canvas: page === PUBLIC_PAGE && hybridPage ? hybridCanvas : '<div></div>',
        }));
        return answer({ value: rows });
      }
      if (expression.includes('data-spmiddle-layout') && expression.includes('X-HTTP-Method')) { const page = expression.includes(PUBLIC_PAGE) ? PUBLIC_PAGE : ADMIN_PAGE; return answer({ value: { page } }); }
      if (expression.includes('const controls') && expression.includes('const mse')) return answer({ value: { hybrid: false, controls: 1, mse: 1 } });
      // Release-existence probe: the script unwraps .value from this result.
      if (expression.includes(')/Exists')) return answer({ value: releaseExists });
      // Request digest (bridgeFetch POST precisa antes de qualquer escrita REST).
      // A ponte browser() também menciona contextinfo no prelude: casar SOMENTE
      // a forma de expressão do bridgeFetch (const r=await fetch(...)).
      if (expression.includes('const r=await fetch(') && expression.includes('/_api/contextinfo')) return answer(answerRest({ FormDigestValue: 'memory-only', FormDigestTimeoutSeconds: 1800 }));
      if (expression.includes(`lists/getbytitle('MiniJoomlaExtensions')?$select=Id,Title`)) {
        return answer(answerRest({ Id: '00000000-0000-4000-8000-000000000001', Title: 'MiniJoomlaExtensions' }));
      }
      if (expression.includes(`lists(guid'00000000-0000-4000-8000-000000000001')/fields?`)) {
        return answer(answerRest({ value: [componentTypeField()] }));
      }
      if (expression.includes(`fields/getbyinternalnameortitle('Type')`) && expression.includes('X-HTTP-Method') && expression.includes('MERGE')) {
        componentTypeMerges += 1;
        componentType = 'compatible';
        return answer(answerRest(null, 204));
      }
      // --- R-01 gate: probe estrito da coluna ModuleLayout (bridgeFetch REST) ---
      // Expressões bridgeFetch devolvem o pseudo-Response DIRETO como result.data
      // (sem envelope {value:...} como browser()); ver sharepoint-package-transport.mjs.
      // O probe confirma a lista por getbytitle e lê a COLEÇÃO de fields POR
      // GUID (verificado no tenant real: o GET individual de coluna ausente
      // devolve HTTP 400, não 404 — nunca consultado pelo probe corrigido).
      if (expression.includes(`lists/getbytitle('MiniJoomlaModuleInstances')?$select=Id,Title,ListItemEntityTypeFullName`)) {
        if (moduleLayout === 'list-missing') return answer(answerRest(null, 404));
        return answer(answerRest({ Id: '00000000-0000-4000-8000-000000000016', Title: 'MiniJoomlaModuleInstances', ListItemEntityTypeFullName: 'SP.Data.MiniJoomlaModuleInstancesListItem' }));
      }
      if (expression.includes(`lists/getbytitle('MiniJoomlaModuleInstances')?$select=Id,Title`)) {
        if (moduleLayout === 'list-missing') return answer(answerRest(null, 404));
        return answer(answerRest({ Id: '00000000-0000-4000-8000-000000000016', Title: 'MiniJoomlaModuleInstances' }));
      }
      // Fiel ao tenant real: o endpoint individual de coluna inexistente é
      // HTTP 400 (System.ArgumentException) — nenhum chamador do gate pode
      // tratá-lo como ausência. Mantido APENAS para o manager do SPMIDDLE
      // (que usa por título/presença, nunca para classificar ausência).
      if (expression.includes(`fields/getbyinternalnameortitle('ModuleLayout')`)) {
        if (moduleLayout === 'absent') return answer(answerRest({ 'odata.error': { code: '-2147024809, System.ArgumentException', message: { value: "Column 'ModuleLayout' does not exist. It may have been deleted by another user." } } }, 400));
        const state = moduleLayoutStates[moduleLayout];
        if (!state) return answer(answerRest(null, 404));
        return answer(answerRest(state));
      }
      // Probe corrigido: coleção de fields da lista POR GUID (200 comprova
      // ausência/presença; nunca classificado como erro).
      if (expression.includes(`lists(guid'00000000-0000-4000-8000-000000000016')/fields`)) {
        const state = moduleLayoutStates[moduleLayout];
        const listing = state ? [state] : moduleLayout === 'compatible' ? [moduleLayoutStates.compatible] : [];
        return answer(answerRest({ value: listing }));
      }
      // Manager inspect: fields collection (apenas quando o gate precisa criar).
      if (expression.includes(`MiniJoomlaModuleInstances')/fields?$select=InternalName`)) {
        const listing = moduleLayout === 'absent' ? [] : [moduleLayoutStates.compatible];
        return answer(answerRest({ value: listing }));
      }
      if (expression.includes(`MiniJoomlaModuleInstances')/indexes`)) return answer(answerRest(null, 404));
      // Manager apply: POST da coluna — criação REST do campo (R-01). A forma
      // do bridgeFetch é {method:"POST",...}: a CHAVE sai sem aspas.
      if (expression.includes(`MiniJoomlaModuleInstances')/fields"`) && expression.includes('method:"POST"') && expression.includes('ModuleLayout')) {
        if (expression.includes('__metadata')) return answer(answerRest({ error: { message: '__metadata não é permitido em nometadata' } }, 400));
        if (['required', 'number', 'default', 'indexed', 'list-missing', 'compatible'].includes(moduleLayout)) {
          // Sem estado ausente não há criação: o deploy nem chega aqui
          // (a sonda estrita identifica a coluna antes). Recusa de segurança.
          return answer({ failure: 'POST /fields inesperado para um estado não ausente' });
        }
        const created = { ...moduleLayoutStates.compatible };
        moduleLayout = 'compatible'; // readback seguinte confirma a criação
        return answer(answerRest(created, 201));
      }
      // Page read for the rollback file: the returned value identifies which
      // page asked for it, so the written rollback names the page.
      if (expression.includes('return current.body.CanvasContent1')) {
        canvasReads += 1;
        const page = expression.includes(PUBLIC_PAGE) ? PUBLIC_PAGE : ADMIN_PAGE;
        return answer({ value: `rollback-de-${page}-${canvasReads}` });
      }
      // Remote file-count walk: the script compares this to the staged file
      // count. The number is derived from the real stage produced by the
      // previous call in the sequence, so it never drifts when the package
      // gains or loses a file.
      if (expression.includes('return walk(')) return answer({ value: stagedFiles || countStagedFiles() });
      // listMap(): an array of [domain, descriptor] pairs, one per schema.
      if (expression.includes('const out = [];') && expression.includes('listId')) {
        const titles = expression.match(/\[\"([a-zA-Z]+)\",\"[^\"]+\"\]/g) ?? [];
        const pairs = titles.map((hit) => {
          const domain = JSON.parse(`[${hit}]`)[0];
          return [domain, { listId: `${domain}-list-guid` }];
        });
        return answer({ value: pairs });
      }
      // The MERGE expression returns the page it published; the script logs it.
      if (expression.includes('data-spmiddle-layout')) { const page = expression.includes(PUBLIC_PAGE) ? PUBLIC_PAGE : ADMIN_PAGE; return answer({ value: { page } }); }
      if (expression.includes('X-HTTP-Method')) {
        const page = expression.includes(PUBLIC_PAGE) ? PUBLIC_PAGE : ADMIN_PAGE;
        return answer({ value: { page } });
      }
      if (expression.includes('BaseTemplate eq 119') && expression.includes('FileLeafRef,CanvasContent1')) return answer({ value: [] });
      return answer({ value: null });
    });
  });
  return new Promise((ready) => {
    server.listen(0, '127.0.0.1', () => ready({
      port: server.address().port,
      seen,
      restSeen,
      moduleLayoutState: () => moduleLayout,
      componentTypeState: () => componentType,
      componentTypeMerges: () => componentTypeMerges,
      close: () => new Promise((done) => server.close(done)),
    }));
  });
}

export async function runDeploy(args, { releaseExists = true, clean = true, hybridPage = false, moduleLayout = 'compatible', componentType = 'compatible' } = {}) {
  const bridge = await startBridge({ releaseExists, hybridPage, moduleLayout, componentType });
  // The suite also runs from a staged contributor copy, where tmp/ may not exist.
  mkdirSync(TMP, { recursive: true });
  const base = mkdtempSync(join(TMP, 'deploy-pages-scope-'));
  const deployDir = join(PROJECT, 'tmp', 'deploy', VERSION);
  // The script stages into a fixed tmp/deploy/<version>/stage path and refuses
  // to overwrite, so each case starts from a clean deploy directory. The
  // two-step sequence passes clean: false to share one tree across both calls.
  if (clean) rmSync(deployDir, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
  try {
    const child = spawn(process.execPath, [
      SCRIPT, '--version', VERSION, '--web', '/teams/camap-agp', '--session', '1',
      '--rpc', String(bridge.port), ...args,
    ], { cwd: PROJECT, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    const status = await new Promise((done) => child.on('close', done));
    const written = existsSync(deployDir) ? readdirSync(deployDir).filter((name) => name.startsWith('rollback-')) : [];
    return {
      status,
      stdout: String(stdout),
      stderr: String(stderr),
      seen: bridge.seen,
      restSeen: bridge.restSeen,
      componentTypeState: bridge.componentTypeState(),
      componentTypeMerges: bridge.componentTypeMerges(),
      written,
    };
  } finally {
    await bridge.close();
    rmSync(base, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
  }
}

/**
 * The real activation sequence: `--prepare-only` and then `--activate-existing`
 * on one shared deploy tree, with nothing removed between the two runs. The
 * second call must build its own stage instead of colliding with the first.
 */
async function runDeploySequence() {
  const deployDir = join(PROJECT, 'tmp', 'deploy', VERSION);
  rmSync(deployDir, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
  // Step 1 uploads the release, so it must start from a release that does not
  // exist yet; step 2 then finds it present, exactly like the real activation.
  const prepare = await runDeploy(['--prepare-only', '--skip-provision'], { clean: false, releaseExists: false });
  const activate = await runDeploy(['--activate-existing', '--admin-only', '--skip-provision'], { clean: false, releaseExists: true });
  return { prepare, activate };
}

/** Page names appearing in any expression the script sent to the bridge. */
const pagesMentioned = (seen) => {
  const named = new Set();
  for (const expression of seen) {
    for (const page of [PUBLIC_PAGE, ADMIN_PAGE]) if (expression.includes(page)) named.add(page);
  }
  return [...named].sort();
};

/** Readback hashes carried in the verification envelope (64 hex chars each). */
const readbackHashes = (seen) => seen
  .flatMap((expression) => (expression.match(/"sha256":"([0-9a-f]{64})"/g) ?? []).map((hit) => hit.slice(10, 74)));

export async function runDeployPagesScopeTests() {
  const cases = [];

  // 1. --admin-only: the public page is never named in any evaluation, so it
  //    cannot be located, read, written, published, or given a rollback file.
  const adminOnly = await runDeploy(['--admin-only', '--skip-provision', '--activate-existing']);
  assert.equal(adminOnly.status, 0, `--admin-only deve concluir: ${adminOnly.stderr}`);
  assert.deepEqual(pagesMentioned(adminOnly.seen), [ADMIN_PAGE],
    '--admin-only nao pode enderecar a pagina publica em nenhuma chamada');
  assert.ok(!adminOnly.stdout.includes(PUBLIC_PAGE) && !adminOnly.stderr.includes(PUBLIC_PAGE),
    '--admin-only nao pode mencionar a pagina publica nem na saida');
  assert.deepEqual(adminOnly.written, [`rollback-${ADMIN_PAGE}.html`],
    'o rollback deve ser gerado somente para Administrator.aspx');
  cases.push('admin-only-nao-toca-a-pagina-publica');

  /*
   * --skip-provision nao pode escrever ESQUEMA das outras listas. `provision()`
   * regrava sem condicao os Choices de todos os campos Choice de todas as listas
   * MiniJoomla com etag '*', porque o `inspect()` so cria campos ausentes e
   * as opcoes novas de um Choice existente exigem MERGE. Sem o provisionamento
   * completo, NENHUMA escrita a /fields e permitida — exceto a coluna
   * ModuleLayout (R-01 aditivo: provisionada e relida em TODA execucao,
   * inclusive com --skip-provision; ver PLANO-R-01 "Aditivo").
   */
  const schemaWrites = (seen) => seen.filter((expression) => expression.includes('/fields') && expression.includes('method:"POST"') && !expression.includes('ModuleLayout'));
  /*
   * O probe corrigido faz o readback estrito pela COLEÇÃO de fields POR GUID
   * (tenant real: o GET individual de coluna ausente devolve HTTP 400, não
   * 404 — jamais consultado pelo gate). A prova de que todo deploy executa o
   * readback é a coleção por GUID; e nenhuma expressão individual pode
   * aparecer.
   */
  const moduleLayoutProbe = (seen) => seen.filter((expression) => expression.includes(`lists(guid'00000000-0000-4000-8000-000000000016')/fields`));
  const moduleLayoutIndividualGet = (seen) => seen.filter((expression) => expression.includes("getbyinternalnameortitle('ModuleLayout')") && expression.includes('const r=await fetch('));
  assert.deepEqual(schemaWrites(adminOnly.seen), [],
    '--skip-provision nao pode escrever esquema fora da coluna ModuleLayout (R-01)');
  assert.ok(moduleLayoutProbe(adminOnly.seen).length > 0,
    'todo deploy EXECUTA o readback estrito da coluna ModuleLayout pela coleção por GUID, mesmo com --skip-provision');
  assert.equal(moduleLayoutIndividualGet(adminOnly.seen).length, 0,
    'o gate jamais consulta o endpoint individual da coluna (400 real para ausente no tenant)');
  cases.push('skip-provision-nao-escreve-esquema-fora-do-modulolayout');

  // 2. --pages Administrator.aspx is the explicit long form: same restriction.
  const explicit = await runDeploy(['--pages', ADMIN_PAGE, '--skip-provision', '--activate-existing']);
  assert.equal(explicit.status, 0, `--pages ${ADMIN_PAGE} deve concluir: ${explicit.stderr}`);
  assert.deepEqual(pagesMentioned(explicit.seen), [ADMIN_PAGE],
    `--pages ${ADMIN_PAGE} nao pode enderecar a pagina publica`);
  assert.deepEqual(explicit.written, [`rollback-${ADMIN_PAGE}.html`],
    `--pages ${ADMIN_PAGE} deve gerar rollback apenas do painel`);
  cases.push('pages-explicito-restrito-ao-painel');

  // 3. Exclusivity: --admin-only mixed with an explicit page choice that could
  //    reach the public page is rejected instead of silently resolved.
  const conflicting = await runDeploy(['--admin-only', '--pages', PUBLIC_PAGE, '--skip-provision']);
  assert.notEqual(conflicting.status, 0, '--admin-only com --pages deve falhar');
  assert.match(`${conflicting.stdout}${conflicting.stderr}`, /exclusivo/,
    '--admin-only com --pages deve explicar a exclusividade');
  assert.equal(conflicting.seen.length, 0, 'a recusa deve ocorrer antes de contatar o host');
  assert.deepEqual(conflicting.written, [], 'a recusa nao pode gerar rollback algum');

  const withPublicPage = await runDeploy(['--admin-only', '--public-page', PUBLIC_PAGE, '--skip-provision']);
  assert.notEqual(withPublicPage.status, 0, '--admin-only com --public-page deve falhar');
  assert.match(`${withPublicPage.stdout}${withPublicPage.stderr}`, /exclusivo/,
    '--admin-only com --public-page deve explicar a exclusividade');
  assert.equal(withPublicPage.seen.length, 0, 'a recusa deve ocorrer antes de contatar o host');
  cases.push('admin-only-e-exclusivo');

  // 4. Without the option the legacy behavior is preserved: both pages are
  //    still published and the public page still gets its rollback file.
  const defaultRun = await runDeploy(['--skip-provision', '--activate-existing']);
  assert.equal(defaultRun.status, 0, `execucao padrao deve concluir: ${defaultRun.stderr}`);
  assert.deepEqual(pagesMentioned(defaultRun.seen), [ADMIN_PAGE, PUBLIC_PAGE].sort(),
    'sem a opcao as duas paginas continuam sendo publicadas');
  assert.ok(defaultRun.written.includes(`rollback-${PUBLIC_PAGE}.html`) && defaultRun.written.includes(`rollback-${ADMIN_PAGE}.html`),
    'sem a opcao o rollback das duas paginas continua sendo gerado');
  cases.push('sem-opcao-o-comportamento-nao-muda');

  // 5. --activate-existing skips the refusal on an already-present release and
  //    still performs the full hash readback before touching any page.
  const withoutFlag = await runDeploy(['--admin-only', '--skip-provision']);
  assert.notEqual(withoutFlag.status, 0, 'release existente sem --activate-existing deve ser recusada');
  assert.match(`${withoutFlag.stdout}${withoutFlag.stderr}`, /ja existe|já existe/,
    'a recusa deve citar a release existente');
  assert.deepEqual(withoutFlag.written, [], 'a recusa nao pode gerar rollback algum');

  assert.ok(readbackHashes(adminOnly.seen).length > 0,
    '--activate-existing deve refazer o readback por hash antes de escrever na pagina');
  const firstPageWrite = adminOnly.seen.findIndex((expression) => expression.includes('X-HTTP-Method'));
  const lastReadback = adminOnly.seen.reduce((last, expression, index) => (/"sha256":"[0-9a-f]{64}"/.test(expression) ? index : last), -1);
  assert.ok(lastReadback !== -1 && (firstPageWrite === -1 || lastReadback < firstPageWrite),
    'o readback por hash deve preceder qualquer escrita em pagina');
  assert.ok(!adminOnly.seen.some((expression) => expression.includes('addusingpath') && expression.includes('overwrite=false') && expression.includes('base64')),
    '--activate-existing nao pode regravar arquivos na release');
  cases.push('activate-existing-verifica-antes-de-ativar');

  // 6. Malformed selections fail fast, before any host contact.
  for (const value of ['Administrator.aspx,X.aspx', 'garbage', '']) {
    const outcome = await runDeploy(['--pages', value, '--skip-provision']);
    assert.notEqual(outcome.status, 0, `--pages ${JSON.stringify(value)} deve falhar`);
    assert.match(`${outcome.stdout}${outcome.stderr}`, /--pages|\.aspx/,
      `--pages ${JSON.stringify(value)} deve reportar a opcao ofensora`);
    assert.equal(outcome.seen.length, 0,
      `--pages ${JSON.stringify(value)} deve falhar antes de contatar o host`);
  }
  cases.push('pages-invalido-recusado-antes-do-host');

  // 7. A non-existent release without the flag is still prepared normally.
  const fresh = await runDeploy(['--admin-only', '--skip-provision'], { releaseExists: false });
  assert.equal(fresh.status, 0, `release nova deve ser preparada: ${fresh.stderr}`);
  cases.push('release-nova-comportamento-inalterado');

  // 8. The real two-step activation sequence: --prepare-only followed by
  //    --activate-existing on the SAME tree, with nothing deleted in between.
  //    step-release.js refuses to overwrite a stage, so this is the case that
  //    catches the stage collision: the second run must build its own stage
  //    instead of dying before the readback and the panel write.
  const sequence = await runDeploySequence();
  assert.equal(sequence.prepare.status, 0,
    `--prepare-only (passo 1) deve concluir: ${sequence.prepare.stderr}`);
  assert.deepEqual(sequence.prepare.written, [],
    '--prepare-only nao pode gerar rollback: nenhuma pagina pode ser escrita');
  assert.equal(sequence.prepare.seen.some((expression) => expression.includes('X-HTTP-Method')), false,
    '--prepare-only nao pode publicar pagina alguma');
  assert.equal(sequence.activate.status, 0,
    `--activate-existing (passo 2) deve concluir apos o passo 1: ${sequence.activate.stderr}`);
  assert.deepEqual(schemaWrites(sequence.prepare.seen), [],
    'o preparo com --skip-provision nao pode escrever esquema fora da coluna ModuleLayout (R-01)');
  assert.deepEqual(schemaWrites(sequence.activate.seen), [],
    'a ativacao com --skip-provision nao pode escrever esquema fora da coluna ModuleLayout (R-01)');
  assert.deepEqual(sequence.activate.written, [`rollback-${ADMIN_PAGE}.html`],
    'o passo de ativacao deve gerar rollback somente de Administrator.aspx');
  assert.deepEqual(pagesMentioned(sequence.activate.seen), [ADMIN_PAGE],
    'a sequencia ativada com --admin-only nao pode enderecar a pagina publica');
  assert.ok(!/Destino já existe/.test(`${sequence.activate.stdout}${sequence.activate.stderr}`),
    'a ativacao nao pode colidir com o stage deixado pelo passo de preparo');
  // Both stages coexist: the second invocation did not reuse or destroy the first.
  const stageDirs = readdirSync(join(PROJECT, 'tmp', 'deploy', VERSION))
    .filter((name) => name === 'stage' || /^stage\.\d+$/.test(name)).sort();
  assert.ok(stageDirs.length >= 2,
    `o passo de ativacao deve montar o proprio stage sem apagar o do preparo: ${stageDirs.join(', ')}`);
  assert.ok(stageDirs.includes('stage'), 'o stage do passo 1 deve continuar intacto');
  cases.push('prepare-only-depois-activate-existing-na-mesma-arvore');

  /*
   * 9. `--mse-layout FullBleed` so escreve a pagina em publishPages(), ou seja,
   *    combinado com --admin-only so pode aparecer no canvas de
   *    Administrator.aspx. O wrapper FullBleed e o que destrava o painel da
   *    coluna de ~1200px; se a flag vazasse para a pagina publica, o site
   *    publico mudaria de layout numa rodada restrita ao painel.
   */
  const fullBleed = await runDeploy(['--admin-only', '--mse-layout', 'FullBleed', '--skip-provision', '--activate-existing']);
  assert.equal(fullBleed.status, 0, `--mse-layout FullBleed deve concluir: ${fullBleed.stderr}`);
  assert.deepEqual(pagesMentioned(fullBleed.seen), [ADMIN_PAGE],
    '--mse-layout com --admin-only nao pode enderecar a pagina publica');
  assert.deepEqual(fullBleed.written, [`rollback-${ADMIN_PAGE}.html`],
    '--mse-layout com --admin-only deve gerar rollback somente do painel');
  const layoutWrites = fullBleed.seen.filter((expression) => expression.includes('data-spmiddle-layout'));
  assert.ok(layoutWrites.length > 0,
    '--mse-layout FullBleed deve emitir o wrapper data-spmiddle-layout na pagina escrita');
  // O MERGE endereca a pagina pelo Id do preflight (achado 8), nao pelo nome:
  // provar o destino pelo id interpolado -- o id publico (7) nunca pode receber o wrapper.
  assert.ok(layoutWrites.every((expression) => expression.includes("' + 8 + '") && !expression.includes("' + 7 + '")),
    'o wrapper FullBleed so pode aparecer no canvas de Administrator.aspx');
  cases.push('mse-layout-fullbleed-restrito-ao-painel');

  // 9b. The layout helper assets must be staged for the wrapper to work: the
  //     snippet references <release>/host/spmiddle-layout/*, copied from the
  //     real SPMIDDLE adapter. A missing file means a blank wrapper in prod.
  const layoutStage = join(PROJECT, 'tmp', 'deploy', VERSION, 'stage', 'host', 'spmiddle-layout');
  assert.ok(existsSync(layoutStage), 'o stage deve conter host/spmiddle-layout/');
  assert.deepEqual(readdirSync(layoutStage).sort(),
    ['layout.css', 'layout.js', 'spmiddle-mse-host.js'],
    'os tres ativos do adaptador SPMIDDLE devem estar no stage, no caminho exato');
  for (const name of readdirSync(layoutStage)) {
    const staged = readFileSync(join(layoutStage, name));
    const source = readFileSync(join(PROJECT, '..', 'SPMIDDLE', 'host-adapters', 'modern-script-editor', name));
    assert.ok(staged.equals(source), `host/spmiddle-layout/${name} deve ser byte-identico ao adaptador SPMIDDLE`);
  }
  cases.push('layout-spmiddle-empacotado-byte-identico');

  // 9c. An invalid layout value is rejected before any host contact.
  const badLayout = await runDeploy(['--admin-only', '--mse-layout', 'Wide', '--skip-provision']);
  assert.notEqual(badLayout.status, 0, '--mse-layout invalido deve falhar');
  assert.match(`${badLayout.stdout}${badLayout.stderr}`, /FullBleed|Contained/,
    'a recusa deve citar os valores aceitos');
  assert.equal(badLayout.seen.length, 0, 'a recusa deve ocorrer antes de contatar o host');
  cases.push('mse-layout-invalido-recusado-antes-do-host');

  const hybrid = await runDeploy(['--pages', PUBLIC_PAGE, '--skip-provision', '--activate-existing'], { hybridPage: true });
  assert.notEqual(hybrid.status, 0, 'Deploy must refuse a page with native web parts besides MSE');
  assert.match(`${hybrid.stdout}${hybrid.stderr}`, /recusa página híbrida/);
  assert.deepEqual(hybrid.written, [], 'Hybrid refusal must happen before a rollback write');
  cases.push('deploy-recusa-pagina-hibrida-antes-de-gravar');
  // Achado 8: o MERGE tem de carregar a revalidação do snapshot do preflight
  // (ETag e canvas exatos) e nova checagem de híbrida sobre esse mesmo estado;
  // o transporte RPC não executa o navegador, então a prova contratuais é a
  // presença do guard contra o snapshot interpolado na expressão de escrita.
  const concurrent = await runDeploy(['--pages', PUBLIC_PAGE, '--skip-provision', '--activate-existing']);
  assert.equal(concurrent.status, 0, `--pages ${PUBLIC_PAGE} deve concluir: ${concurrent.stderr}`);
  const mergeWrites = concurrent.seen.filter((expression) => expression.includes('X-HTTP-Method'));
  assert.ok(mergeWrites.length > 0, 'A ativação publica a página com MERGE');
  for (const write of mergeWrites) {
    assert.match(write, /Página mudou depois do preflight; nenhum MERGE foi feito/, 'O MERGE revalida o snapshot do preflight antes de gravar');
    assert.match(write, /current\.etag!==.*snapshot/, 'O MERGE compara o ETag do snapshot de preflight');
    assert.match(write, /recusa página híbrida antes do MERGE/, 'O MERGE repete a checagem de híbrida sobre o mesmo snapshot');
  }
  cases.push('deploy-revalida-snapshot-no-merge');

  return cases;
}
