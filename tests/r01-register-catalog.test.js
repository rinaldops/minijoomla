/*
 * R-01 fase de registro (PLANO-R-01 §2.1): ligação do catálogo declarativo
 * `layouts` no REGISTRO INICIAL de template — create/update pelo admin-service,
 * instalador manual JSON (admin.installer.install), instalador XML
 * (createJoomlaTemplateInstaller) e catálogo do painel (templateCatalog),
 * com envelope inteiro e colisões validadas. O painel NUNCA executa o
 * entrypoint: `layoutCatalog` viaja como dado. Suite isolada, sem suíte completa.
 */
import assert from 'node:assert/strict';
import { createAdminService } from '../src/libraries/minijoomla/application/admin-service.js';
import { readTemplateMetadata } from '../src/libraries/minijoomla/application/template-metadata.js';
import { createJoomlaTemplateInstaller } from '../src/libraries/minijoomla/application/joomla-extension-installer.js';
import { createJoomlaDiscoveryService } from '../src/libraries/minijoomla/application/joomla-discovery.js';
import { templatePackage } from './joomla-discovery.test.js';
import { TEMPLATE_XML } from './joomla-manifest.test.js';
import { ValidationError } from '../src/libraries/minijoomla/core/contracts.js';

const CATALOG = [
  { target: 'com_content.category', name: 'default', label: 'Categoria padrão' },
  { target: 'com_content.category', name: 'grade', label: 'Grade' },
  { target: 'module:articles-latest', name: 'default', label: 'Recentes padrão' }
];
const same = (list) => list.map((entry) => ({ ...entry }));

/* Repositório em memória com ETag, mesma forma das fixtures do admin. */
function memoryRepository() {
  const rows = new Map();
  let version = 1;
  const conflict = () => Object.assign(new Error('ETag mismatch'), { code: 'concurrency-conflict' });
  const repo = {
    rows, lastCreate: null, lastPatch: null,
    async findMany() { return { items: [...rows.values()].map(({ etag: _etag, ...row }) => ({ ...row })), hasNextPage: false }; },
    async findById(id) { const row = rows.get(Number(id)); return row ? { ...row } : null; },
    async create(input) {
      repo.lastCreate = { ...input };
      const row = { ...input, id: rows.size + 1, etag: `"v${version++}"` };
      rows.set(row.id, row);
      return { ...row };
    },
    async update(id, input, { etag } = {}) {
      const row = rows.get(Number(id));
      if (!row || row.etag !== etag) throw conflict();
      repo.lastPatch = { ...input };
      rows.set(row.id, { ...row, ...input, etag: `"v${version++}"` });
      return { ...rows.get(Number(id)) };
    },
    async delete(id, { etag } = {}) { if (rows.get(Number(id))?.etag !== etag) throw conflict(); rows.delete(Number(id)); }
  };
  return repo;
}

/* Repositório estilo joomla-discovery: unique key por linha, writes auditados. */
function uniqueRepository() {
  const rows = new Map();
  let seq = 0;
  return {
    rows, writes: [],
    async findMany() { return { items: [...rows.values()].map(({ etag: _etag, ...row }) => structuredClone(row)) }; },
    async findById(id) { return structuredClone(rows.get(id) ?? null); },
    async create(value) {
      this.writes.push({ operation: 'create', value: structuredClone(value) });
      if ([...rows.values()].some((row) => row.key === value.key)) throw new Error('duplicate key');
      const row = { ...structuredClone(value), id: ++seq, etag: `"${seq}"` };
      rows.set(row.id, row);
      return structuredClone(row);
    },
    async update(id, patch, { etag }) {
      this.writes.push({ operation: 'update', id, patch: structuredClone(patch), etag });
      const row = rows.get(id);
      if (row?.etag !== etag) throw Object.assign(new Error('ETag conflict'), { code: 'concurrency-conflict' });
      rows.set(id, { ...row, ...structuredClone(patch), etag: `"${++seq}"` });
      return structuredClone(rows.get(id));
    },
    async delete(id, { etag }) {
      this.writes.push({ operation: 'delete', id, etag });
      if (rows.get(id)?.etag !== etag) throw new Error('ETag conflict');
      rows.delete(id);
    }
  };
}

const fixture = () => {
  const repositories = Object.fromEntries(['templates', 'moduleInstances', 'extensions', 'siteConfig'].map((domain) => [domain, memoryRepository()]));
  return { repositories, admin: createAdminService(repositories, { initialSiteConfig: { siteName: 'S', templateKey: 'cassiopeia' } }) };
};
const templateInput = (overrides = {}) => ({
  title: 'Cat template', key: 'cat-template', version: '1.0.0', entryPointUrl: '/templates/cat/index.js',
  positions: ['footer'], styles: './cat.css', paramDefinitions: [{ name: 'title', type: 'text', default: 'T' }], ...overrides
});

export async function runRegisterCatalogTests() {
  /* ---- 1. create com layoutCatalog: entra no envelope e volta lido ---- */
  {
    const { admin } = fixture();
    const created = await admin.templates.create(templateInput({ layoutCatalog: CATALOG }));
    assert.equal(created.enabled, true, 'create pela descoberta habilita como antes');
    const metadata = readTemplateMetadata(created);
    assert.equal(metadata.metadataPresent, true);
    assert.deepEqual(metadata.layouts, same(CATALOG), 'create grava catálogo no envelope');
    assert.equal(JSON.parse(created.styles).layouts.length, 3);
    const legacy = await admin.templates.create(templateInput({ key: 'legacy-template' }));
    assert.equal(JSON.parse(legacy.styles).layouts, undefined, 'create sem catálogo não cria chave layouts');
    assert.deepEqual(readTemplateMetadata(legacy).layouts, [], 'leitura de legado devolve []');
  }

  /* ---- 2. update: preservação quando ausente, substituição e remoção ---- */
  {
    const { admin, repositories } = fixture();
    const created = await admin.templates.create(templateInput({ layoutCatalog: CATALOG }));
    let current = await admin.templates.get(created.id);
    // update simples: não reempacota styles nada muda no envelope
    await admin.templates.update(created.id, { title: 'Renamed' }, { etag: current.etag });
    assert.deepEqual(repositories.templates.lastPatch, { title: 'Renamed' }, 'update simples não toca styles');
    current = await admin.templates.get(created.id);
    assert.deepEqual(readTemplateMetadata(current).layouts, same(CATALOG), 'catálogo preservado em update sem layoutCatalog');
    // update de definitions reempacota retendo o catálogo
    await admin.templates.update(created.id, { paramDefinitions: [{ name: 'title', type: 'text', default: 'N' }] }, { etag: current.etag });
    current = await admin.templates.get(created.id);
    assert.deepEqual(readTemplateMetadata(current).layouts, same(CATALOG), 'catálogo retido ao atualizar definitions');
    assert.equal(readTemplateMetadata(current).definitions[0].default, 'N');
    // update com layoutCatalog novo substitui
    const novo = [{ target: 'com_tags.tags', name: 'default', label: 'Tags' }];
    await admin.templates.update(created.id, { layoutCatalog: novo }, { etag: current.etag });
    current = await admin.templates.get(created.id);
    assert.deepEqual(readTemplateMetadata(current).layouts, novo, 'update substitui catálogo');
    assert.equal(JSON.parse(current.styles).layouts.length, 1);
    // [] remove (chave some)
    await admin.templates.update(created.id, { layoutCatalog: [] }, { etag: current.etag });
    current = await admin.templates.get(created.id);
    assert.equal(JSON.parse(current.styles).layouts, undefined, 'update [] remove a chave do envelope');
    // colisão layoutCatalog + layouts recusada
    await assert.rejects(admin.templates.update(created.id, { layoutCatalog: [], layouts: [] }, { etag: current.etag }), ValidationError, 'alias simultâneo recusado');
  }

  /* ---- 3. validações sem escrita: lixo, legado puro, dupla colisão, 64 KiB ---- */
  {
    const { admin, repositories } = fixture();
    for (const bad of [
      [{ target: 'nope', name: 'default', label: 'L' }],
      [{ target: 'module:layout-row', name: 'default', label: 'L' }],
      [{ target: 'module:menu', name: 'alternativo', label: 'A' }],
      'not-a-list', [[1]],
      [{ target: 'com_content.category', name: 'd', label: 'L' }, { target: 'com_content.category', name: 'd', label: 'L2' }]
    ]) {
      await assert.rejects(() => admin.templates.create(templateInput({ layoutCatalog: bad })), ValidationError, `create recusa ${JSON.stringify(bad).slice(0, 50)}`);
    }
    assert.equal(repositories.templates.rows.size, 0, 'nenhuma escrita com catálogo inválido');
    // create com styles CSS puro + layoutCatalog: o envelope é gerado com CSS
    const plainCreated = await admin.templates.create({ title: 'V', key: 'v', version: '1', entryPointUrl: '/templates/v/index.js', positions: ['footer'], styles: './plain.css', layoutCatalog: CATALOG });
    const plainMetadata = readTemplateMetadata(plainCreated);
    assert.deepEqual(plainMetadata.styles, ['./plain.css'], 'CSS puro preservado no envelope novo');
    assert.deepEqual(plainMetadata.layouts, same(CATALOG), 'catálogo entra no envelope gerado no create');
    // no UPDATE de registro legado (CSS puro), declarar catálogo migra o
    // registro para o envelope preservando o CSS — a mesma semântica aditiva
    // que o admin-service já aplica para paramDefinitions; nenhum byte de CSS
    // é perdido e nenhum formato legado é reescrito por engano.
    {
      const updateFixture = fixture();
      const legacyRow = await updateFixture.admin.templates.create({ title: 'L2', key: 'l2', version: '1', entryPointUrl: '/templates/l2/index.js', positions: ['footer'], styles: './legacy2.css' });
      assert.equal(readTemplateMetadata(legacyRow).metadataPresent, false, 'fixture parte do legado puro');
      await updateFixture.admin.templates.update(legacyRow.id, { layoutCatalog: CATALOG }, { etag: legacyRow.etag });
      const migrated = await updateFixture.admin.templates.get(legacyRow.id);
      const migratedMetadata = readTemplateMetadata(migrated);
      assert.equal(migratedMetadata.metadataPresent, true, 'update com catálogo migra legado para envelope');
      assert.deepEqual(migratedMetadata.styles, ['./legacy2.css'], 'CSS do legado preservado na migração');
      assert.deepEqual(migratedMetadata.layouts, same(CATALOG), 'catálogo gravado na migração');
      assert.deepEqual(migratedMetadata.definitions, [], 'definitions seguem vazias quando não declaradas');
    }
    const bigCatalog = Array.from({ length: 60 }, (_, i) => ({ target: `module:reg-${i}`, name: 'default', label: 'x'.repeat(100) }));
    const bigDefs = Array.from({ length: 3 }, (_, i) => ({ name: `d${i}`, type: 'text', default: 'x'.repeat(20000) }));
    await assert.rejects(
      () => admin.templates.create(templateInput({ key: 'big-template', paramDefinitions: bigDefs, layoutCatalog: bigCatalog })),
      ValidationError, 'envelope inteiro acima de 64 KiB é recusado sem truncar'
    );
    assert.equal(repositories.templates.rows.size, 1, 'big-template não foi gravado; só o envelope plain legítimo permanece');
  }

  /* ---- 4. instalador manual JSON (admin.installer.install) fio completo ---- */
  {
    const { admin } = fixture();
    const manifest = JSON.stringify({
      type: 'Template', key: 'installer-template', title: 'Installer', version: '1.0.0',
      entryPointUrl: '/templates/installer/index.js', positions: ['footer'], styles: ['./i.css'],
      paramDefinitions: [{ name: 'title', type: 'text', default: 'I' }], layouts: CATALOG
    });
    const installed = await admin.installer.install(manifest);
    assert.equal(installed.enabled, false, 'instalador manual nunca ativa');
    assert.deepEqual(readTemplateMetadata(installed).layouts, same(CATALOG), 'instalador JSON grava catálogo no envelope');
    const legacyManifest = JSON.stringify({
      type: 'Template', key: 'installer-legacy', title: 'Legado', version: '1.0.0',
      entryPointUrl: '/templates/legacy/index.js', positions: ['footer'], styles: ['./l.css'],
      paramDefinitions: [{ name: 'title', type: 'text', default: 'L' }]
    });
    const legacyInstalled = await admin.installer.install(legacyManifest);
    assert.equal(JSON.parse(legacyInstalled.styles).layouts, undefined, 'manifesto sem layouts segue sem chave no envelope');
    // preview também expõe o catálogo (painel mostra antes de gravar)
    const preview = admin.installer.preview(manifest);
    assert.deepEqual(preview.layoutCatalog, same(CATALOG), 'preview devolve catálogo normalizado');
  }

  /* ---- 5. instalador XML (createJoomlaTemplateInstaller) fio completo ---- */
  {
    const withLayouts = TEMPLATE_XML.replace('<positions>',
      '<layouts><layout target="com_content.category" name="default">Categoria</layout><layout target="module:articles-latest" name="compacto">Compacto</layout></layouts><positions>');
    const pkg = await templatePackage({ id: 'r01t', xml: withLayouts });
    const repositories = { templates: uniqueRepository() };
    const admin = createAdminService(repositories);
    const discovery = createJoomlaDiscoveryService({ roots: [pkg.root] });
    const report = await discovery.scanReport();
    const candidate = report.entries[0];
    assert.equal(candidate.status, 'ready', 'template XML com layouts continua candidato válido');
    const installer = createJoomlaTemplateInstaller({ discovery, admin });
    const installed = await installer.install(candidate);
    assert.equal(installed.key, 'camap-v3');
    assert.deepEqual(readTemplateMetadata(installed).layouts, [
      { target: 'com_content.category', name: 'default', label: 'Categoria' },
      { target: 'module:articles-latest', name: 'compacto', label: 'Compacto' }
    ], 'instalador XML grava catálogo no envelope sem executar entrypoint');
    // template XML legacy (sem <layouts>) continua instalável com [] implícito
    const legacyPkg = await templatePackage({ id: 'r01l' });
    const legacyAdmin = createAdminService({ templates: uniqueRepository() });
    const legacyDiscovery = createJoomlaDiscoveryService({ roots: [legacyPkg.root] });
    const legacyCandidate = (await legacyDiscovery.scanReport()).entries[0];
    const legacyInstalledTemplate = await createJoomlaTemplateInstaller({ discovery: legacyDiscovery, admin: legacyAdmin }).install(legacyCandidate);
    assert.deepEqual(readTemplateMetadata(legacyInstalledTemplate).layouts, [], 'XML sem <layouts> registra catálogo vazio');
  }

  /* ---- 6. templateCatalog do painel expõe layouts por template ---- */
  {
    const { admin } = fixture();
    const created = await admin.templates.create(templateInput({ layoutCatalog: CATALOG }));
    const listed = await admin.templateStyles.list();
    const entry = listed.catalog.find((item) => item.key === created.key);
    assert.deepEqual(entry.layouts, same(CATALOG), 'templateCatalog expõe layouts para os seletores');
    assert.ok(listed.catalog.some((item) => item.builtin === true), 'builtins continuam no catálogo');
    assert.equal(listed.catalog.find((item) => item.builtin === true).layouts, undefined, 'builtins não declaram layouts aqui');
  }

  console.log('ok - r01 register catalog: create/update/installer JSON/installer XML/layoutCatalog expostos ao painel gravam e preservam o catálogo no envelope, com colisões e 64 KiB validados sem escrita parcial');
}

if (process.argv[1] && import.meta.url === new URL(`file:///${process.argv[1].replace(/\\/g, '/')}`).href) {
  runRegisterCatalogTests().catch((error) => { console.error(error); process.exitCode = 1; });
}
