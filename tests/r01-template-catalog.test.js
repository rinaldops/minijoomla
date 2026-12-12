/*
 * R-01 fase 4 (catálogo declarativo — PLANO-R-01 §2.1): integração do catálogo
 * `layouts` { target, name, label } no manifesto JSON, manifesto XML, descoberta
 * de templates, envelope de metadados (template-metadata.js) e revisão de
 * template (catálogo+entrypoint no MESMO commit; mudanças aditivas/remoções
 * permitidas; posições/paramDefinitions imutáveis; rollback restaura o envelope
 * exato). O painel nunca executa o entrypoint para montar o catálogo: tudo aqui
 * é validação de DADOS. Suite isolada — não dispara a suíte completa.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { parseExtensionManifest } from '../src/libraries/minijoomla/application/extension-manifest.js';
import { createTemplateDiscoveryService } from '../src/libraries/minijoomla/application/extension-discovery-service.js';
import { layoutCatalogEntries, packTemplateMetadata, readTemplateMetadata } from '../src/libraries/minijoomla/application/template-metadata.js';
import { createTemplateRevisionService } from '../src/libraries/minijoomla/application/template-revision-service.js';
import { parseJoomlaManifest } from '../src/libraries/minijoomla/application/joomla-manifest.js';
import { TEMPLATE_XML, TEMPLATE_XML_OPTIONS } from './joomla-manifest.test.js';
import { ValidationError } from '../src/libraries/minijoomla/core/contracts.js';

const CATALOG = [
  { target: 'com_content.category', name: 'default', label: 'Categoria padrão' },
  { target: 'com_content.category', name: 'grade', label: 'Grade' },
  { target: 'module:articles-latest', name: 'default', label: 'Recentes padrão' },
  { target: 'module:articles-latest', name: 'compacto', label: 'Compacto' },
  { target: 'module:menu', name: 'default', label: 'Menu padrão' }
];
const templateManifest = (overrides = {}) => JSON.stringify({
  type: 'Template', key: 'r01-template', title: 'R-01 template', version: '1.0.0',
  entryPointUrl: '/templates/r01/index.js', positions: ['footer'], styles: ['./r01.css'], layouts: CATALOG, ...overrides
});

/* ---------- 1. Manifesto JSON declarativo (extension-manifest.js) ---------- */

export function runManifestJsonCatalogTests() {
  const parsed = parseExtensionManifest(templateManifest());
  assert.equal(parsed.type, 'Template');
  assert.deepEqual(parsed.layoutCatalog, CATALOG.map((entry) => ({ ...entry })), 'catálogo preservado como dados');
  assert.ok(parsed.layoutCatalog.every((entry) => Object.isFrozen(entry)), 'entradas congeladas');
  // Legado sem layouts: [] é o caso normal, não um erro.
  const legacy = parseExtensionManifest(templateManifest({ layouts: undefined }));
  assert.equal(Object.hasOwn(legacy, 'layoutCatalog'), true);
  assert.deepEqual(legacy.layoutCatalog, []);
  assert.deepEqual(JSON.parse(templateManifest({ layouts: [] })).layouts, []);
  assert.deepEqual(parseExtensionManifest(templateManifest({ layouts: [] })).layoutCatalog, [], 'layouts [] explícito');
  assert.deepEqual(parseExtensionManifest(templateManifest({ layouts: null })).layoutCatalog, [], 'layouts null é legado');
  assert.deepEqual(parseExtensionManifest(templateManifest({ layouts: '' })).layoutCatalog, []);
  //Uma string JSON serializada também é aceita (mesma forma do wire do envelope).
  assert.deepEqual(parseExtensionManifest(templateManifest({ layouts: JSON.stringify(CATALOG) })).layoutCatalog, parsed.layoutCatalog);
  // Módulo/plugin nunca ganha catálogo.
  const moduleManifest = parseExtensionManifest({ type: 'Module', key: 'r01-module', title: 'M', version: '1.0.0', entryPointUrl: '/m.js', layouts: CATALOG });
  assert.equal(Object.hasOwn(moduleManifest, 'layoutCatalog'), false, 'catálogo é exclusivo de Template');
  // Rejeições estritas (forma de dados, nunca execução): alvo, nome, rótulo, duplicatas, limites.
  for (const bad of [
    { layouts: '{}' }, { layouts: '{bad' }, { layouts: 42 }, { layouts: [[123]] },
    { layouts: [{}] }, { layouts: [{ target: 12, name: 'default', label: 'L' }] },
    { layouts: [{ target: 'com_content.unknown', name: 'default', label: 'L' }] },
    { layouts: [{ target: 'module:', name: 'default', label: 'L' }] },
    { layouts: [{ target: 'module:layout-row', name: 'default', label: 'L' }] },
    { layouts: [{ target: 'module:menu', name: 'alternativo', label: 'A' }] },
    { layouts: [{ target: 'module:bad key', name: 'default', label: 'L' }] },
    { layouts: [{ target: 'com_content.category', name: 'Grade', label: 'L' }] },
    { layouts: [{ target: 'com_content.category', name: 'default', label: '' }] },
    { layouts: [{ target: 'com_content.category', name: 'default', label: 'x'.repeat(101) }] },
    { layouts: [{ target: 'com_content.category', name: 'default', label: 42 }] },
    { layouts: [{ target: 'com_content.category', name: 'default', label: 'L' }, { target: 'com_content.category', name: 'default', label: 'L2' }] }
  ]) {
    assert.throws(() => parseExtensionManifest(templateManifest(bad)), ValidationError, `deve rejeitar: ${JSON.stringify(bad).slice(0, 60)}`);
  }
  // limites: 50 por alvo e 50 alvos (chaves module: bem formadas contam como alvo distinto)
  const within = Array.from({ length: 50 }, (_, i) => ({ target: 'module:reg-' + i, name: 'default', label: 'L' }));
  assert.equal(parseExtensionManifest(templateManifest({ layouts: within })).layoutCatalog.length, 50);
  assert.throws(() => parseExtensionManifest(templateManifest({ layouts: [...within, { target: 'module:extra', name: 'default', label: 'L' }] })), ValidationError, '51º alvo é rejeitado');
  const perTarget = Array.from({ length: 50 }, (_, i) => ({ target: 'com_content.category', name: 'alt-' + i, label: 'L' }));
  assert.equal(parseExtensionManifest(templateManifest({ layouts: perTarget })).layoutCatalog.length, 50, '50 por alvo ok');
  assert.throws(() => parseExtensionManifest(templateManifest({ layouts: [...perTarget, { target: 'com_content.category', name: 'a-mais', label: 'L' }] })), ValidationError, '51º por alvo é rejeitado');
  // listas esparsas/accessores nunca executam código: o manifesto entra como
  // OBJETO (o helper templateManifest serializaria — executando o trap no
  // próprio fixture) — aqui o caminho testado é o do parser sobre o objeto.
  let getters = 0;
  const manifestObject = (layouts) => ({ type: 'Template', key: 'r01-template', title: 'R-01 template', version: '1.0.0', entryPointUrl: '/templates/r01/index.js', positions: ['footer'], styles: ['./r01.css'], layouts });
  const sparse = Object.defineProperty([CATALOG[0]], 1, { enumerable: true, get() { getters++; return CATALOG[1]; } });
  assert.throws(() => parseExtensionManifest(manifestObject(sparse)), ValidationError, 'índice com accessor é lista não densa');
  const trappedObject = manifestObject(CATALOG);
  Object.defineProperty(trappedObject, 'layouts', { enumerable: true, get() { getters++; return CATALOG; } });
  assert.throws(() => parseExtensionManifest(trappedObject), (error) => error instanceof ValidationError || error instanceof TypeError, 'accessor em layouts nunca é executado');
  const trappedEntry = manifestObject([{}]);
  Object.defineProperty(trappedEntry.layouts[0], 'target', { enumerable: true, get() { getters++; return 'com_content.category'; } });
  assert.throws(() => parseExtensionManifest(trappedEntry), ValidationError, 'accessor em entrada é rejeitado');
  // toJSON numa entrada nunca roda — a entrada com chaves extras é validada
  // pelos 3 campos exigidos e o envelope só carrega { target, name, label }
  // reconstruídos, nunca o hook.
  const hooked = manifestObject([{ target: 'com_content.category', name: 'default', label: 'L', toJSON() { getters++; return CATALOG[0]; } }]);
  const hookedParsed = parseExtensionManifest(hooked);
  assert.deepEqual(hookedParsed.layoutCatalog, [{ target: 'com_content.category', name: 'default', label: 'L' }]);
  assert.equal(typeof hookedParsed.layoutCatalog[0].toJSON, 'undefined', 'hooks nunca entram no catálogo normalizado');
  assert.equal(getters, 0, 'getters nunca invocados');
  console.log('ok - r01 template catalog: manifesto JSON com layouts declarativos, legado [], rejeições estritas e dados inertes');
}

/* ---------- 2. Manifesto XML declarativo (joomla-manifest.js) ---------- */

export function runManifestXmlCatalogTests() {
  const withLayouts = TEMPLATE_XML.replace('<positions>',
    `<layouts><layout target="com_content.category" name="grade">Grade</layout><layout target="com_content.category" name="default">Padrão</layout></layouts><positions>`);
  const descriptor = parseJoomlaManifest(withLayouts, TEMPLATE_XML_OPTIONS);
  assert.equal(descriptor.type, 'Template');
  assert.deepEqual(descriptor.layoutCatalog, [
    { target: 'com_content.category', name: 'grade', label: 'Grade' },
    { target: 'com_content.category', name: 'default', label: 'Padrão' }
  ]);
  // Legado sem <layouts>: [] (todos os templates XML existentes continuam válidos).
  const legacy = parseJoomlaManifest(TEMPLATE_XML, TEMPLATE_XML_OPTIONS);
  assert.deepEqual(legacy.layoutCatalog, [], 'template XML sem <layouts> é o caso normal');
  // <layouts> vazio é explícito: catálogo vazio.
  const empty = parseJoomlaManifest(TEMPLATE_XML.replace('<positions>', '<layouts></layouts><positions>'), TEMPLATE_XML_OPTIONS);
  assert.deepEqual(empty.layoutCatalog, []);
  // module: alvo com chave bem formada e shell default-only.
  const moduleTarget = parseJoomlaManifest(TEMPLATE_XML.replace('<positions>',
    '<layouts><layout target="module:articles-latest" name="compacto">C</layout><layout target="module:menu" name="default">Menu</layout></layouts><positions>'), TEMPLATE_XML_OPTIONS);
  assert.deepEqual(moduleTarget.layoutCatalog, [
    { target: 'module:articles-latest', name: 'compacto', label: 'C' },
    { target: 'module:menu', name: 'default', label: 'Menu' }
  ]);
  // Rejeições: alvo inválido, layout-row, alternativa em módulo embutido, campos ausentes, elemento não suportado.
  for (const bad of [
    TEMPLATE_XML.replace('<positions>', '<layouts><layout target="com_content.unknown" name="grade">G</layout></layouts><positions>'),
    TEMPLATE_XML.replace('<positions>', '<layouts><layout target="module:layout-row" name="default">L</layout></layouts><positions>'),
    TEMPLATE_XML.replace('<positions>', '<layouts><layout target="module:menu" name="alternativo">A</layout></layouts><positions>'),
    TEMPLATE_XML.replace('<positions>', '<layouts><layout target="com_content.category" name="Grade">G</layout></layouts><positions>'),
    TEMPLATE_XML.replace('<positions>', '<layouts><layout target="com_content.category" name="grade"></layout></layouts><positions>'),
    TEMPLATE_XML.replace('<positions>', '<layouts><layout target="com_content.category" label="G">G</layout></layouts><positions>'),
    TEMPLATE_XML.replace('<positions>', '<layouts><layout target="com_content.category" name="grade">G</layout><layout target="com_content.category" name="grade">G</layout></layouts><positions>'),
    TEMPLATE_XML.replace('<positions>', '<layouts><wrapper /></layouts><positions>')
  ]) {
    assert.throws(() => parseJoomlaManifest(bad, TEMPLATE_XML_OPTIONS), ValidationError, `XML deve rejeitar: ${bad.slice(0, 80)}`);
  }
  // <layouts> duplicado.
  const duplicated = TEMPLATE_XML.replace('<positions>', '<layouts /><layouts /><positions>');
  assert.throws(() => parseJoomlaManifest(duplicated, TEMPLATE_XML_OPTIONS), ValidationError);
  // módulo/plugin XML nunca ganha catálogo.
  const moduleXml = '<extension type="module" client="site"><name>M</name><version>1.0.0</version><files><filename module="mod_x">mod_x.js</filename></files><layouts><layout target="com_content.category" name="default">L</layout></layouts></extension>';
  const moduleDescriptor = parseJoomlaManifest(moduleXml, { baseUrl: '/b', manifestPath: 'modules/mod_x/mod_x.xml' });
  assert.equal(Object.hasOwn(moduleDescriptor, 'layoutCatalog'), false, 'catálogo é exclusivo de template XML');
  console.log('ok - r01 template catalog: manifesto XML com <layouts>, legado [], alvos module/shell e rejeições');
}

/* ---------- 3. Descoberta de templates (extension-discovery-service.js) ---------- */

export async function runDiscoveryCatalogTests() {
  const manifests = {
    'com-catalogo.manifest.json': JSON.stringify({ title: 'Com catálogo', version: '0.1.0', entryPointUrl: '/templates/ok.js', positions: ['footer'], styles: '/templates/ok.css', layouts: CATALOG }),
    'sem-catalogo.manifest.json': JSON.stringify({ title: 'Sem catálogo', version: '0.1.0', entryPointUrl: '/templates/ok.js', positions: ['footer'], styles: '/templates/ok.css' }),
    'catalogo-lixo.manifest.json': JSON.stringify({ title: 'Lixo', version: '0.1.0', entryPointUrl: '/templates/ok.js', positions: ['footer'], styles: '/templates/ok.css', layouts: [{ target: 'nope', name: 'Grade', label: 'G' }] })
  };
  const service = createTemplateDiscoveryService({
    async listFiles() { return { value: Object.keys(manifests).map((Name) => ({ Name })) }; },
    async downloadFile({ fileName }) { return { data: manifests[fileName] }; }
  });
  const found = await service.scan();
  assert.equal(found.length, 3);
  const comCatalogo = found.find((entry) => entry.key === 'com-catalogo');
  assert.equal(comCatalogo.error, null);
  assert.deepEqual(comCatalogo.layoutCatalog, CATALOG.map((entry) => ({ ...entry })), 'descoberta preserva catálogo sem executar entrypoint');
  const semCatalogo = found.find((entry) => entry.key === 'sem-catalogo');
  assert.equal(semCatalogo.error, null);
  assert.deepEqual(semCatalogo.layoutCatalog, [], 'manifesto legado: catálogo vazio');
  const lixo = found.find((entry) => entry.key === 'catalogo-lixo');
  assert.notEqual(lixo.error, null, 'catálogo inválido reporta erro, não interrompe a varredura');
  assert.deepEqual(lixo.layoutCatalog, []);
  assert.equal(lixo.type, null);
  // manifesto com accessor: pela via string (download devolve texto/bytes), o
  // JSON.parse nunca materializa getters — o caminho hostil via string é o
  // lixo estrutural, já coberto por 'catalogo-lixo' acima. Aqui apenas
  // confirmamos que o scan de um manifesto com layouts serializáveis válidos
  // continua aceito e que bytes de resposta (não string pura) seguem o mesmo
  // contrato usado pelo restante da suite.
  const bytesService = createTemplateDiscoveryService({
    async listFiles() { return { value: [{ Name: 'bytes.manifest.json' }] }; },
    async downloadFile({ fileName }) {
      if (fileName === 'bytes.manifest.json') return { data: new TextEncoder().encode(manifests['com-catalogo.manifest.json']).buffer };
      throw new Error('unexpected file');
    }
  });
  const bytesFound = await bytesService.scan();
  assert.equal(bytesFound[0].error, null);
  assert.deepEqual(bytesFound[0].layoutCatalog, CATALOG.map((entry) => ({ ...entry })));
  console.log('ok - r01 template catalog: descoberta lê catálogo declarativo sem executar entrypoint; legado [] e lixo reportado');
}

/* ---------- 4. Envelope de metadados (template-metadata.js) ---------- */

export function runMetadataCatalogTests() {
  const defs = [{ name: 'title', type: 'text', default: 'T' }];
  // pack sem layouts: envelope sem a chave (legado absoluto).
  const packedLegacy = packTemplateMetadata('["./t.css"]', defs);
  const readLegacy = readTemplateMetadata({ styles: packedLegacy });
  assert.equal(readLegacy.metadataPresent, true);
  assert.deepEqual(readLegacy.layouts, [], 'envelope sem layouts lê catálogo vazio');
  assert.equal(JSON.parse(packedLegacy).layouts, undefined, 'chave layouts só existe quando declarada');
  // pack com layouts: entra no envelope e volta idêntico.
  const packed = packTemplateMetadata('["./t.css"]', defs, undefined, CATALOG);
  const read = readTemplateMetadata({ styles: packed });
  assert.deepEqual(read.layouts, CATALOG.map((entry) => ({ ...entry })), 'round-trip de catálogo no envelope');
  assert.ok(read.layouts.every((entry) => Object.isFrozen(entry)));
  // pack SEM passar layouts em existing COM layouts: retém.
  const retained = packTemplateMetadata('["./outro.css"]', defs, packed);
  assert.deepEqual(readTemplateMetadata({ styles: retained }).layouts, read.layouts, 'layouts retidos quando undefined');
  assert.deepEqual(readTemplateMetadata({ styles: retained }).styles, ['./outro.css'], 'css atualizado');
  // pack passando [] remove o catálogo.
  const removed = packTemplateMetadata('["./outro.css"]', defs, packed, []);
  assert.deepEqual(readTemplateMetadata({ styles: removed }).layouts, [], 'substituição por [] remove o catálogo');
  assert.equal(JSON.parse(removed).layouts, undefined, 'remoção total também tira a chave');
  // pack passando lista nova substitui.
  const replaced = packTemplateMetadata('["./a.css"]', defs, packed, [{ target: 'com_tags.tags', name: 'default', label: 'Tags' }]);
  assert.deepEqual(readTemplateMetadata({ styles: replaced }).layouts, [{ target: 'com_tags.tags', name: 'default', label: 'Tags' }]);
  // string JSON é aceita no pack (wire).
  const fromWire = packTemplateMetadata('["./a.css"]', defs, undefined, JSON.stringify(CATALOG));
  assert.deepEqual(readTemplateMetadata({ styles: fromWire }).layouts, read.layouts, 'wire JSON entra igual');
  // campos desconhecidos do envelope continuam preservados com catálogo.
  const unknown = JSON.parse(packed);
  unknown.future = { keep: [1, 2] };
  const preserved = JSON.parse(packTemplateMetadata(undefined, defs, JSON.stringify(unknown), [{ target: 'com_content.archive', name: 'default', label: 'A' }]));
  assert.deepEqual(preserved.future, { keep: [1, 2] }, 'campos desconhecidos preservados');
  assert.equal(preserved.layouts.length, 1);
  // legacy CSS puro (sem envelope) lê layouts [] e metadataPresent false.
  assert.deepEqual(readTemplateMetadata({ styles: './plain.css' }).layouts, []);
  // envelope com layouts inválidos é REJEITADO na leitura (strict, como paramDefinitions).
  for (const bad of [
    '{"format":"minijoomla-template-metadata-v1","styles":[],"paramDefinitions":[],"layouts":"nope"}',
    '{"format":"minijoomla-template-metadata-v1","styles":[],"paramDefinitions":[],"layouts":[[1]]}',
    '{"format":"minijoomla-template-metadata-v1","styles":[],"paramDefinitions":[],"layouts":[{"target":"module:layout-row","name":"default","label":"L"}]}',
    '{"format":"minijoomla-template-metadata-v1","styles":[],"paramDefinitions":[],"layouts":[{"target":"module:menu","name":"alt","label":"L"}]}',
    '{"format":"minijoomla-template-metadata-v1","styles":[],"paramDefinitions":[],"layouts":[{"target":"com_content.category","name":"default","label":"L"},{"target":"com_content.category","name":"default","label":"L2"}]}'
  ]) {
    assert.throws(() => readTemplateMetadata({ styles: bad }), ValidationError, `envelope com layouts inválidos deve lançar: ${bad.slice(0, 60)}`);
  }
  // validação direta: layoutCatalogEntries aceita null/undefined/'' → [].
  for (const empty of [undefined, null, '', '[]']) assert.deepEqual(layoutCatalogEntries(empty), []);
  // Limite do envelope INTEIRO: catálogo dentro dos limites de contagem (50×50
  // com rótulos de 100) excede 64 KiB serializado — a gravação é RECUSADA,
  // nunca truncada. Este é o caso em que a validação de contagem NÃO basta.
  const big = [];
  for (const target of ['com_content.article', 'com_content.category', 'com_content.categories', 'com_content.featured', 'com_content.archive', 'com_tags.tag', 'com_tags.tags', 'com_finder.search', 'module:mod-extra']) {
    for (let i = 0; i < 50; i += 1) big.push({ target, name: `n-${String(i).padStart(2, '0')}`, label: 'x'.repeat(100) });
  }
  const bigString = JSON.stringify(big);
  assert.ok(new TextEncoder().encode(bigString).length > 64 * 1024, 'fixture de catálogo (450 entradas com rótulos de 100) excede 64 KiB serializado');
  const CheapDefs = [{ name: 'x', type: 'text', default: 'x'.repeat(200) }];
  assert.throws(() => packTemplateMetadata('["./a.css"]', CheapDefs, undefined, big), ValidationError, 'envelope inteiro acima de 64 KiB é recusado sem truncar');
  // um catálogo menor que AINDA CABE no envelope passa íntegro (nunca truncado).
  const small = big.slice(0, 10);
  const fits = packTemplateMetadata('["./a.css"]', defs, undefined, small);
  assert.deepEqual(readTemplateMetadata({ styles: fits }).layouts.length, 10, 'catálogo dentro do envelope passa íntegro');
  // e o envelope quase cheio com catálogo: somados, recusa — o limite é do
  // envelope INTEIRO (css+defs+layouts), não do catálogo isolado.
  const nearDefs = Array.from({ length: 3 }, (_, i) => ({ name: `d${i}`, type: 'text', default: 'x'.repeat(20000) }));
  const packableAlone = packTemplateMetadata('["./a.css"]', nearDefs, undefined, undefined);
  assert.ok(new TextEncoder().encode(packableAlone).length > 64 * 1024 * 0.9, 'defs sozinhos quase enchem o envelope');
  assert.throws(() => packTemplateMetadata('["./a.css"]', nearDefs, undefined, big.slice(0, 50)), ValidationError, 'defs grandes + catálogo excedem o envelope inteiro');
  console.log('ok - r01 template catalog: envelope preserva/retém/substitui layouts, unknown fields intactos, stricter on read e limite de 64 KiB recusado sem truncar');
}

/* ---------- 5. Revisão de template (template-revision-service.js) ---------- */

const WEB = '/teams/r01-revision';
const OLD = `${WEB}/SiteAssets/templates/sample/1.0.0/`;
const BASE = `${WEB}/SiteAssets/templates/sample/1.0.1/`;
const encode = (value) => new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value));
const hash = (value) => createHash('sha256').update(value).digest('hex');
const copy = (value) => JSON.parse(JSON.stringify(value));
const defs = [{ name: 'accent', type: 'text', default: 'blue' }];
const slots = ['hero', 'main-top', 'footer'];
const CURRENT_CATALOG = [{ target: 'com_content.category', name: 'default', label: 'Categoria padrão' }];

function revisionFixture({ legacy = false } = {}) {
  const state = {
    template: {
      id: 7, key: 'sample-template', title: 'Keep title', version: '1.0.0',
      entryPointUrl: `${OLD}index.js`, enabled: false, discoveredFrom: `${OLD}manifest.json`,
      positionsJson: JSON.stringify(slots), paramDefinitionsJson: JSON.stringify(defs),
      styles: legacy ? `[ "${OLD}theme.css" ]` : JSON.stringify({
        format: 'minijoomla-template-metadata-v1', styles: [`${OLD}theme.css`],
        paramDefinitions: defs, layouts: copy(CURRENT_CATALOG), future: { opaque: 'keep' }
      })
    },
    config: { id: 1, templateKey: 'sample-template' },
    templateETag: '"t-1"', configETag: '"c-1"', writes: [], downloads: []
  };
  const manifest = {
    key: 'sample-template', title: 'Not a patch', version: '1.0.1', positions: slots,
    paramDefinitions: defs, entryPointUrl: `${BASE}index.js`, styles: [`${BASE}theme.css`]
  };
  const files = new Map([
    [`${OLD}index.js`, encode('legacy never executes')],
    [`${OLD}theme.css`, encode('body{}')],
    [`${BASE}index.js`, encode('candidate never executes')],
    [`${BASE}theme.css`, encode('body{color:navy}')]
  ]);
  const candidate = { baseUrl: BASE, manifestPath: 'manifest.json', inventoryPath: 'inventory.json', inventoryHash: '' };
  const repin = () => {
    files.set(`${BASE}manifest.json`, encode(manifest));
    const inventory = { version: manifest.version, algorithm: 'sha256', files: ['manifest.json', 'index.js', 'theme.css'].map((path) => {
      const data = files.get(`${BASE}${path}`);
      return { path, bytes: data.length, sha256: hash(data) };
    }) };
    files.set(`${BASE}inventory.json`, encode(inventory));
    candidate.inventoryHash = hash(files.get(`${BASE}inventory.json`));
  };
  repin();
  const transport = (record, etag) => Object.defineProperty(record, 'etag', { value: etag, enumerable: false, writable: false, configurable: false });
  const admin = {
    templates: { async get(id) { return transport(state.template, state.templateETag); } },
    siteConfig: { async get() { return transport(state.config, state.configETag); } }
  };
  const repositories = {
    templates: {
      findById: async (id) => transport(state.template, state.templateETag),
      async update(id, patch, options) {
        state.writes.push(copy(patch));
        assert.equal(options.etag, state.templateETag);
        state.template = { ...state.template, ...copy(patch) };
        state.writesCount = (state.writesCount ?? 0) + 1;
        state.templateETag = `"t-${state.writesCount + 1}"`;
        return transport(state.template, state.templateETag);
      }
    },
    siteConfig: { async update() { assert.fail('SiteConfig nunca é escrito pela revisão'); } }
  };
  const filePort = { async downloadFile({ folderPath, fileName }) {
    const path = `${folderPath}/${fileName}`;
    state.downloads.push(path);
    return { data: files.get(path).slice() };
  } };
  const service = createTemplateRevisionService({ admin, repositories, files: filePort, webUrl: WEB });
  return { state, manifest, files, candidate, repin, service };
}

export async function runRevisionCatalogTests() {
  const status = (result, expected) => assert.equal(result.status, expected, result.message);
  // (a) candidato SEM layouts: catálogo atual retido (comportamento legado inalterado).
  {
    const f = revisionFixture();
    const ready = await f.service.prepare({ templateId: 7, candidate: f.candidate });
    status(ready, 'ready');
    const receipt = await f.service.commit({ plan: ready.plan, expectedETag: ready.expectedETag, confirm: true });
    status(receipt, 'committed');
    const patched = JSON.parse(f.state.template.styles);
    if (patched.format) {
      assert.deepEqual(patched.layouts, CURRENT_CATALOG, 'sem layouts no manifesto, catálogo atual retido');
      assert.deepEqual(patched.future, { opaque: 'keep' }, 'campos desconhecidos preservados');
    } else {
      // legado CSS puro: sem envelope, sem layouts — nada inventado.
      assert.equal(patched.layouts, undefined);
    }
    status(await f.service.rollback({ rollback: receipt.rollback, expectedETag: receipt.rollback.expectedETag, confirm: true }), 'rolled-back');
    assert.equal(JSON.parse(f.state.template.styles).layouts ? JSON.parse(f.state.template.styles).layouts.length : 0, CURRENT_CATALOG.length, 'rollback restaura o envelope exato');
  }
  // (b) candidato COM layouts: commit atualiza catálogo+entrypoint JUNTOS.
  {
    const f = revisionFixture();
    const newCatalog = [
      ...copy(CURRENT_CATALOG),
      { target: 'com_content.category', name: 'grade', label: 'Grade' },
      { target: 'module:articles-latest', name: 'default', label: 'Recentes' }
    ];
    f.manifest.layouts = newCatalog;
    f.repin();
    const ready = await f.service.prepare({ templateId: 7, candidate: f.candidate });
    status(ready, 'ready');
    assert.deepEqual(ready.plan.after.styles, JSON.stringify({
      format: 'minijoomla-template-metadata-v1', styles: [`${BASE}theme.css`], paramDefinitions: defs,
      layouts: newCatalog, future: { opaque: 'keep' }
    }), 'patch planeja catálogo novo junto com entrypoint/css no MESMO envelope');
    const receipt = await f.service.commit({ plan: ready.plan, expectedETag: ready.expectedETag, confirm: true });
    status(receipt, 'committed');
    assert.equal(f.state.writes.length, 1, 'um único PATCH');
    assert.deepEqual(Object.keys(f.state.writes[0]).sort(), ['entryPointUrl', 'styles', 'version'], 'nenhuma coluna nova: catálogo via envelope Styles');
    const patched = JSON.parse(f.state.template.styles);
    assert.deepEqual(patched.layouts, newCatalog);
    assert.equal(patched.styles[0], `${BASE}theme.css`);
    assert.equal(f.state.template.entryPointUrl, `${BASE}index.js`);
    assert.equal(f.state.template.version, '1.0.1');
    assert.deepEqual(patched.future, { opaque: 'keep' }, 'unknown fields preservados na atualização de catálogo');
    // readback prova o plano; replay proibido como antes.
    status(await f.service.commit({ plan: ready.plan, expectedETag: ready.expectedETag, confirm: true }), 'concurrency-conflict');
    // rollback restaura catálogo antigo + entrypoint antigo juntos.
    const undone = await f.service.rollback({ rollback: receipt.rollback, expectedETag: receipt.rollback.expectedETag, confirm: true });
    status(undone, 'rolled-back');
    const restored = JSON.parse(f.state.template.styles);
    assert.deepEqual(restored.layouts, CURRENT_CATALOG, 'rollback devolve o catálogo anterior');
    assert.equal(f.state.template.entryPointUrl, `${OLD}index.js`, 'rollback devolve o entrypoint anterior');
    assert.equal(f.state.template.version, '1.0.0');
    assert.deepEqual(restored.future, { opaque: 'keep' });
  }
  // (c) layouts [] explícito: remoção total do catálogo no commit.
  {
    const f = revisionFixture();
    f.manifest.layouts = [];
    f.repin();
    const ready = await f.service.prepare({ templateId: 7, candidate: f.candidate });
    status(ready, 'ready');
    const receipt = await f.service.commit({ plan: ready.plan, expectedETag: ready.expectedETag, confirm: true });
    status(receipt, 'committed');
    const patched = JSON.parse(f.state.template.styles);
    assert.equal(patched.layouts, undefined, 'remoção total também tira a chave do envelope');
    status(await f.service.rollback({ rollback: receipt.rollback, expectedETag: receipt.rollback.expectedETag, confirm: true }), 'rolled-back');
    assert.deepEqual(JSON.parse(f.state.template.styles).layouts, CURRENT_CATALOG);
  }
  // (d) manifesto com layouts inválidos: prepare falha ANTES de qualquer escrita.
  for (const bad of [
    [{ target: 'nope', name: 'default', label: 'L' }],
    [{ target: 'com_content.category', name: 'default' }],
    [{ target: 'module:menu', name: 'alternativo', label: 'A' }],
    [{ target: 'module:layout-row', name: 'default', label: 'L' }],
    'not-a-list',
    [[1, 2]],
    [{ target: 'com_content.category', name: 'd', label: 'L' }, { target: 'com_content.category', name: 'd', label: 'L2' }]
  ]) {
    const f = revisionFixture();
    f.manifest.layouts = bad;
    f.repin();
    const result = await f.service.prepare({ templateId: 7, candidate: f.candidate });
    status(result, 'validation-failed');
    assert.equal(f.state.writes.length, 0, 'nenhuma escrita com catálogo inválido');
  }
  // (e) salvaguardas imutáveis continuam: posições e paramDefinitions alterados rejeitados.
  {
    const f = revisionFixture();
    f.manifest.positions = [...slots, 'extra-slot'];
    f.repin();
    status(await f.service.prepare({ templateId: 7, candidate: f.candidate }), 'validation-failed');
    assert.equal(f.state.writes.length, 0);
  }
  {
    const f = revisionFixture();
    f.manifest.paramDefinitions = [];
    f.repin();
    status(await f.service.prepare({ templateId: 7, candidate: f.candidate }), 'validation-failed');
    assert.equal(f.state.writes.length, 0);
  }
  // (f) envelope do registro com layouts corrompidos (gravação externa) falha fechado.
  {
    const f = revisionFixture();
    const envelope = JSON.parse(f.state.template.styles);
    envelope.layouts = [{ target: 'bad' }];
    f.state.template.styles = JSON.stringify(envelope);
    status(await f.service.prepare({ templateId: 7, candidate: f.candidate }), 'validation-failed');
    assert.equal(f.state.writes.length, 0);
  }
  // (g) legado CSS puro (sem envelope) com candidato declarando layouts:
  // REJEITADO — o patch do legado preserva o formato wire e enxertar um
  // catálogo aí o descartaria silenciosamente. O envelope é pré-requisito
  // (PLANO-R-01 §2.1 "gravam esse catálogo no envelope de metadados de
  // template já existente"); a migração para o envelope usa o caminho
  // existente do admin-service e não cabe à revisão.
  {
    const f = revisionFixture({ legacy: true });
    f.manifest.layouts = [{ target: 'com_tags.tags', name: 'default', label: 'Tags' }];
    f.repin();
    const result = await f.service.prepare({ templateId: 7, candidate: f.candidate });
    status(result, 'validation-failed');
    assert.match(result.message, /envelope/);
    assert.equal(f.state.writes.length, 0, 'legado + layouts não escreve nada');
    // o mesmo legado SEM layouts no manifesto continua revisável como antes.
    const g = revisionFixture({ legacy: true });
    const ready = await g.service.prepare({ templateId: 7, candidate: g.candidate });
    status(ready, 'ready');
    const receipt = await g.service.commit({ plan: ready.plan, expectedETag: ready.expectedETag, confirm: true });
    status(receipt, 'committed');
    assert.deepEqual(JSON.parse(g.state.template.styles), [`${BASE}theme.css`], 'legado sem declaração segue patch legado exato');
    status(await g.service.rollback({ rollback: receipt.rollback, expectedETag: receipt.rollback.expectedETag, confirm: true }), 'rolled-back');
    assert.deepEqual(JSON.parse(g.state.template.styles), [`${OLD}theme.css`], 'rollback devolve o CSS puro legado exato');
  }
  // (h) o envelope INTEIRO (css + defs + campos desconhecidos retidos + catálogo)
  // passa de 64 KiB com o catálogo novo: recusado, nunca truncado. O registro
  // atual já tem um campo desconhecido grande (preservado pelo patch), o
  // manifesto candidato cabe nos seus próprios 64 KiB — o que estoura é a soma.
  {
    const f = revisionFixture();
    const envelope = JSON.parse(f.state.template.styles);
    envelope.future = { bulky: 'y'.repeat(21000), second: 'z'.repeat(21000), third: 'w'.repeat(21000) };
    f.state.template.styles = JSON.stringify(envelope);
    const alone = new TextEncoder().encode(f.state.template.styles).length;
    assert.ok(alone > 64 * 1024 * 0.85 && alone <= 64 * 1024, 'registro quase cheio, ainda dentro do limite');
    const fatLabels = [];
    for (let i = 0; i < 25; i += 1) fatLabels.push({ target: 'com_content.category', name: `alt-${String(i).padStart(2, '0')}`, label: 'x'.repeat(100) });
    f.manifest.layouts = fatLabels;
    f.repin();
    assert.ok(new TextEncoder().encode(JSON.stringify(f.manifest)).length <= 64 * 1024, 'manifesto candidato cabe nos seus próprios 64 KiB');
    const result = await f.service.prepare({ templateId: 7, candidate: f.candidate });
    status(result, 'validation-failed');
    assert.match(result.message, /64 KiB/, 'limite do envelope inteiro recusado');
    assert.equal(f.state.writes.length, 0);
  }
  console.log('ok - r01 template catalog: revisão atualiza catálogo+entrypoint no mesmo commit/envelope, retém quando ausente, [] remove, posições/defs imutáveis, rollback exato e 64 KiB recusado');
}

export async function runTemplateCatalogTests() {
  runManifestJsonCatalogTests();
  runManifestXmlCatalogTests();
  await runDiscoveryCatalogTests();
  runMetadataCatalogTests();
  await runRevisionCatalogTests();
  console.log('ok - r01-template-catalog: manifesto JSON/XML, descoberta, envelope e revisão integrados ao catálogo declarativo (dados, nunca execução)');
}

if (process.argv[1] && import.meta.url === new URL(`file:///${process.argv[1].replace(/\\/g, '/')}`).href) {
  runTemplateCatalogTests().catch((error) => { console.error(error); process.exitCode = 1; });
}
