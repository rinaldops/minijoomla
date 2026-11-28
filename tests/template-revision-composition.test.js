import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createMiniJoomlaAdminApp } from '../src/libraries/minijoomla/composition/createMiniJoomlaAdminApp.js';
import { createSharePointTemplateRevisionFiles } from '../src/libraries/minijoomla/infrastructure/sharepoint-template-revision-files.js';
import { toSharePointFileTransport } from '../src/libraries/minijoomla/infrastructure/sharepoint-media-folder.js';
import { createSharePointFileClient } from '../../SPMIDDLE/packages/sharepoint-files/src/index.js';

/*
 * Reproducao do defeito de producao da 0.17.23: no painel real
 * (#/templates/revision), o "Analisar revisao" falhou com a mensagem generica
 * "Falha ao verificar os dados ou dependências da revisão." e o erro original
 * se perdeu. Falha transitória de transporte/download (reason "unavailable") é
 * mascarada por failure(); este teste usa a composicao REAL do painel
 * (createMiniJoomlaAdminApp + port do host: createSharePointTemplateRevisionFiles)
 * sobre transporte em memoria fiel ao SharePoint REST e injeta exatamente essa
 * falha transitória durante o prepare. Sem o diagnostico no failure(), o erro
 * original é invisível (o teste falha); com ele, console.error registra o erro
 * original completo no console local (sem sanitização garantida), e a
 * mensagem exibida ao usuario permanece inalterada.
 */
const WEB = '/teams/revision-composition';
const OLD = `${WEB}/SiteAssets/templates/sample/1.0.0/`;
const BASE = `${WEB}/SiteAssets/templates/sample/1.0.1/`;
const encode = value => new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value));
const hash = value => createHash('sha256').update(value).digest('hex');
const slots = ['hero', 'menu-principal', 'main-top', 'footer'];
const defs = [{ name: 'accent', type: 'text', default: 'blue', future: { retain: true } }];
const status = (result, expected) => assert.equal(result.status, expected, result.message);

const CAPTURED_ERRORS = [];

function fixture({ failDownloadsAfter = Infinity } = {}) {
  const names = ['articles', 'categories', 'templates', 'siteConfig', 'extensions'];
  const tables = new Map(names.map(name => [name, new Map()]));
  tables.get('templates').set(7, {
    Id: 7, Title: 'Keep title', Key: 'sample-template', Version: '1.0.0',
    EntryPointUrl: `${OLD}index.js`, Enabled: false, DiscoveredFrom: `${OLD}manifest.json`,
    PositionsJson: JSON.stringify(slots), ParamDefinitionsJson: JSON.stringify(defs),
    Styles: JSON.stringify({
      format: 'minijoomla-template-metadata-v1', styles: [`${OLD}theme.css`],
      paramDefinitions: defs, future: { opaque: ['retain', 2] }
    }), __etag: '"139996d1-2048-40ff-9ffd-5282a625dbfb,51"'
  });
  tables.get('siteConfig').set(1, {
    Id: 1, Title: 'config', TemplateKey: 'sample-template',
    TemplateStylesJson: JSON.stringify([{ id: 'sample-home', template: 'sample-template', title: 'Home', home: true, params: { accent: 'blue' } }]),
    ComponentParamsJson: '{"home":{"showComponent":false}}', __etag: '"config-1"'
  });
  const files = new Map([
    [`${OLD}index.js`, encode('legacy')],
    [`${OLD}theme.css`, encode('body { color: black; }')],
    [`${BASE}index.js`, encode('candidate')],
    [`${BASE}theme.css`, encode('body { color: navy; }')],
    [`${BASE}extra.txt`, encode('explicit inventory asset')]
  ]);
  const manifest = { key: 'sample-template', title: 'New title is not a patch', version: '1.0.1',
    positions: slots, paramDefinitions: defs, entryPointUrl: `${BASE}index.js`, styles: [`${BASE}theme.css`] };
  files.set(`${BASE}manifest.json`, encode(manifest));
  const inventory = { version: '1.0.1', algorithm: 'sha256', files: ['manifest.json', 'index.js', 'theme.css', 'extra.txt']
    .map(path => { const bytes = files.get(`${BASE}${path}`); return { path, bytes: bytes.length, sha256: hash(bytes) }; }) };
  files.set(`${BASE}inventory.json`, encode(inventory));
  const candidate = { baseUrl: BASE, manifestPath: 'manifest.json', inventoryPath: 'inventory.json', inventoryHash: hash(files.get(`${BASE}inventory.json`)) };

  const state = { requests: [], downloads: 0, writes: 0 };
  const response = (data, etag = null, code = 200) => ({ data: structuredClone(data), etag, status: code });
  const transport = { webUrl: WEB, async request(path, request = {}) {
    const method = request.method ?? 'GET';
    state.requests.push({ path, method });
    const asset = /GetFileByServerRelativeUrl\('([^']+)'\)\/\$value$/.exec(path)?.[1];
    if (asset) {
      state.downloads++;
      // Falha transitória de transporte após os primeiros downloads: mesma classe
      // de falha da producao (transporte indisponível no meio do prepare).
      if (state.downloads > failDownloadsAfter) {
        throw Object.assign(new Error('network dropped mid-prepare'), { code: 'service-unavailable', status: 503 });
      }
      assert.equal(method, 'GET', 'Revision file port must never write');
      const data = files.get(asset);
      if (!data) throw new Error(`Missing memory asset ${asset}`);
      return response(data);
    }
    const name = /getbytitle\('([^']+)'\)/.exec(path)?.[1];
    const table = tables.get(name);
    assert.ok(table, `Unexpected memory list ${name}`);
    const id = Number(/\/items\((\d+)\)(?:\?|$)/.exec(path)?.[1]);
    if (method === 'GET') return id ? response(table.get(id), table.get(id)?.__etag) : response({ value: [...table.values()] });
    // MERGE real do tenant (28/11/2026): 204 SEM corpo; a ETag nova só no cabeçalho.
    assert.equal(method, 'MERGE', 'prepare é read-only; só o commit envia MERGE');
    assert.equal(name, 'templates'); assert.equal(id, 7);
    const previous = table.get(id);
    assert.equal(request.etag, previous.__etag);
    assert.deepEqual(Object.keys(request.body).sort(), ['EntryPointUrl', 'Styles', 'Version']);
    state.writes++;
    const tag = `"139996d1-2048-40ff-9ffd-5282a625dbfb,${51 + state.writes}"`;
    table.set(id, { ...previous, ...structuredClone(request.body), __etag: tag });
    return response(null, tag, 204);
  } };
  const makePort = webUrl => createSharePointTemplateRevisionFiles({ webUrl,
    fileClient: createSharePointFileClient({ transport: toSharePointFileTransport(transport), libraryPath: webUrl }) });
  const app = createMiniJoomlaAdminApp({ webUrl: WEB,
    lists: Object.fromEntries(names.map(name => [name, { listPath: `lists/getbytitle('${name}')` }])),
    transportFactory: () => transport,
    templateRevisionFileClientFactory: ({ webUrl }) => makePort(webUrl)
  });
  return { app, state, candidate };
}

export async function runTemplateRevisionCompositionTests() {
  let checks = 0;
  const check = async (name, run) => { await run(); checks++; console.log(`ok - revision composition: ${name}`); };

  await check('composicao real do painel: prepare ready com transportes em memoria fiéis ao REST', async () => {
    const f = fixture();
    const ready = await f.app.templateRevision.prepare({ templateId: 7, candidate: f.candidate });
    status(ready, 'ready');
    assert.equal(f.state.downloads, 7); // inventory + manifest + 3 candidate assets + 2 legacy assets
    assert.equal(f.state.requests.some(r => r.method !== 'GET'), false, 'prepare never writes');
  });

  await check('falha transitória de transporte no prepare: mensagem generica inalterada E erro original visivel no console.error', async () => {
    // f.failDownloadsAfter: o primeiro download é o inventory; o segundo (manifest)
    // falha. Sem a correcao, o erro "network dropped mid-prepare" era invisível.
    const f = fixture({ failDownloadsAfter: 1 });
    CAPTURED_ERRORS.length = 0;
    const originalError = console.error;
    console.error = (...args) => { CAPTURED_ERRORS.push(args); };
    let result;
    try {
      result = await f.app.templateRevision.prepare({ templateId: 7, candidate: f.candidate });
    } finally {
      console.error = originalError;
    }
    // Mesma resposta visível ao usuário na produção 0.17.23: genérica.
    status(result, 'unavailable');
    assert.equal(result.reason, 'unavailable');
    assert.equal(result.message, 'Falha ao verificar os dados ou dependências da revisão.');
    assert.equal(result.message.includes('network dropped'), false, 'mensagem exibida nunca vaza o erro interno');
    // O diagnóstico: o erro ORIGINAL deve ter sido registrado via console.error,
    // com nome da classe, mensagem e stack — sem ele o defeito é invisível.
    assert.equal(CAPTURED_ERRORS.length, 1, 'failure() deve registrar o erro original exatamente uma vez via console.error');
    const [firstArg, errorArg] = CAPTURED_ERRORS[0];
    assert.equal(typeof firstArg, 'string');
    assert.match(firstArg, /unavailable/);
    assert.match(firstArg, /Error/);
    assert.ok(errorArg instanceof Error, 'o objeto do erro original deve ser passado ao console.error');
    assert.equal(errorArg.message, 'network dropped mid-prepare');
    assert.equal(errorArg.constructor.name, 'Error');
    assert.ok(String(errorArg.stack).includes('network dropped mid-prepare'), 'stack do erro original deve estar presente');
    // Nesta fixture o erro não carrega as ETags do registro; o log não as acrescenta.
    const logged = `${firstArg} ${errorArg.message} ${errorArg.stack ?? ''}`;
    assert.equal(logged.includes('139996d1-2048-40ff-9ffd-5282a625dbfb'), false);
    assert.equal(logged.includes('"config-1"'), false);
    // Nenhuma escrita aconteceu: prepare é somente leitura mesmo com falha.
    assert.equal(f.state.requests.some(r => r.method !== 'GET'), false);
  });

  await check('composicao real do painel: MERGE 204 sem corpo + GET independente com ETag com virgula aplicam a revisao (defeito 0.20.38-40)', async () => {
    // Reproducao integral do caminho real do "Aplicar revisao" no painel: o
    // transporte responde ao MERGE com 204 sem corpo (a ETag nova so no
    // cabeçalho), o data-core entrega null ao servico e o proximo
    // GET items(7) devolve o registro com a ETag do cabeçalho "<guid>,52".
    // Sem a correcao, este exato caminho terminava "Escrita/readback
    // indeterminado" nas duas trocas reais de 27-28/11 mesmo gravando o plano.
    const spTag = n => `"139996d1-2048-40ff-9ffd-5282a625dbfb,${n}"`;
    const f = fixture();
    const ready = await f.app.templateRevision.prepare({ templateId: 7, candidate: f.candidate });
    status(ready, 'ready');
    assert.equal(ready.expectedETag.template, spTag(51), 'ETag do registro no formato real do tenant');
    assert.equal(ready.expectedETag.config, '"config-1"');
    const receipt = await f.app.templateRevision.commit({ plan: ready.plan, expectedETag: ready.expectedETag, confirm: true });
    status(receipt, 'committed');
    assert.equal(f.state.writes, 1, 'exatamente um MERGE no item 7');
    assert.equal(receipt.postUpdateETag, spTag(52), 'a ETag confirmada vem do GET independente, nao do ack 204');
    assert.equal(receipt.rollback.postUpdateETag, spTag(52));
    assert.equal(receipt.rollback.expectedETag.template, spTag(52));
    // Replay do plano consumido segue proibido.
    status(await f.app.templateRevision.commit({ plan: ready.plan, expectedETag: ready.expectedETag, confirm: true }), 'concurrency-conflict');
    assert.equal(f.state.writes, 1);
    // Readback final do registro: o plano gravado exatamente (os tres campos do patch).
    const after = await f.app.admin.templates.get(7);
    assert.equal(after.version, '1.0.1');
    assert.equal(after.entryPointUrl, `${BASE}index.js`);
    assert.equal(JSON.parse(after.styles).styles[0], `${BASE}theme.css`);
    assert.equal(after.etag, spTag(52));
  });

  console.log(`ok - template revision composition: composicao real do painel, falha transitória de transporte visível no diagnóstico, MERGE 204 real aplicado pela releitura (${checks} checks)`);
}
