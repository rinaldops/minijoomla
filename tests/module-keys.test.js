/*
 * Fase F1a (docs/PLANO-PADRONIZACAO-NOMES.md, seções 3.1 e 4.4): os 17 tipos
 * nativos passam a ter chave canônica `mod_*` (o nome da pasta do Joomla) e a
 * tabela de correspondência permanente aceita as chaves antigas em toda
 * entrada de dados. Provas deste arquivo:
 *   (1) a tabela tem 17 entradas, todas canônicas `mod_`, e canonização
 *       idempotente (canônica já canonizada não muda);
 *   (2) instância gravada com chave ANTIGA desenha exatamente o mesmo HTML
 *       da mesma instância com a canônica, em página completa (custom-html,
 *       menu, layout-row e articles-category);
 *   (3) salvar pelo painel uma instância com chave antiga grava a canônica;
 *   (4) override de layout (R-01) com alvo antigo `module:<antiga>` é
 *       aplicado ao módulo canônico;
 *   (5) `{loadmodule custom-html}` e `{loadmodule mod_custom}` desenham o mesmo;
 *   (6) os dados de exemplo gravam só chaves canônicas;
 *   (7) chave desconhecida ou de extensão (camap-v3-hero, mod_mj_hero) passa
 *       intacta pela canonização.
 */
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { LEGACY_MODULE_KEYS, canonicalModuleKey, isLegacyModuleKey } from '../src/libraries/minijoomla/application/module-keys.js';
import { BUILTIN_MODULE_TYPES, NATIVE_MODULE_PACKAGES, moduleTypeCatalog, findModuleType } from '../src/libraries/minijoomla/application/module-catalog.js';
import { BUILTIN_MODULE_KEYS } from '../src/libraries/minijoomla/application/extension-input.js';
import { resolveModuleEntries } from '../src/libraries/minijoomla/modules/dynamic-modules.js';
import { createAdminService } from '../src/libraries/minijoomla/application/admin-service.js';
import { createApplication } from '../src/index.js';
import { createFakeAdapter } from '../src/libraries/minijoomla/infrastructure/fake-adapter.js';
import { JOOMLA_BLOG_DATA } from '../src/plugins/sampledata/blog/data.js';
import { packTemplateMetadata } from '../src/libraries/minijoomla/application/template-metadata.js';

/* --------- duplês mínimos (mesma forma de tests/menu-module.test.js) --------- */

function documentDouble() {
  const links = [];
  return { body: { innerHTML: '', querySelector: () => null, querySelectorAll: () => [] }, documentElement: {}, title: '', head: { appendChild: (link) => links.push(link) }, createElement: () => ({ setAttribute() {}, addEventListener() {}, remove() {} }), baseURI: 'https://site.invalid/', links };
}

const MENUS = [
  { id: 1, title: 'Início', path: '/', ordering: 1 },
  { id: 2, title: 'Serviços', path: '/servicos', ordering: 2 }
];

const ARTICLES = [
  { alias: 'artigo', title: 'Artigo', category: 'news', published: true, featured: false, publishUp: '2026-01-01', publishDown: null, introtext: '<p>Intro</p>', fulltext: '' }
];

const CATEGORIES = [{ id: 1, title: 'News', alias: 'news', parentId: null, description: '' }];

const ADAPTER = {
  ...createFakeAdapter({ menus: MENUS, articles: ARTICLES, categories: CATEGORIES })
};

function createFakeRepository(seed = []) {
  const items = new Map(seed.map((item) => [item.id, { ...item }]));
  let nextId = Math.max(0, ...seed.map((item) => item.id)) + 1;
  let nextVersion = 1;
  return {
    async findMany() { return { items: [...items.values()].map(({ etag, ...rest }) => ({ ...rest })) }; },
    async findById(id) { const item = items.get(id); if (!item) throw Object.assign(new Error('not found'), { code: 'not-found', status: 404 }); return { ...item }; },
    async create(input) { const id = nextId++; const etag = `"${nextVersion++}"`; const item = { id, etag, ...input }; items.set(id, item); return { ...item }; },
    async update(id, input, { etag } = {}) { const item = items.get(id); if (!item) throw Object.assign(new Error('not found'), { code: 'not-found', status: 404 }); if (etag !== item.etag) throw Object.assign(new Error('etag mismatch'), { code: 'concurrency-conflict', status: 412 }); const updated = { ...item, ...input, etag: `"${nextVersion++}"` }; items.set(id, updated); return null; },
    async delete(id, { etag } = {}) { const item = items.get(id); if (!item) throw Object.assign(new Error('not found'), { code: 'not-found', status: 404 }); if (etag !== item.etag) throw Object.assign(new Error('etag mismatch'), { code: 'concurrency-conflict', status: 412 }); items.delete(id); }
  };
}

function repositoriesFixture() {
  return {
    articles: createFakeRepository([]), categories: createFakeRepository([]), tags: createFakeRepository([]),
    menu: createFakeRepository([]), extensions: createFakeRepository([]), moduleInstances: createFakeRepository([]), siteConfig: createFakeRepository([])
  };
}

/* Renderiza uma página completa (rota home) com as instâncias dadas. */
async function renderSite(instances, options = {}) {
  const doc = documentDouble();
  const app = createApplication({
    autoStart: false, documentRef: doc, adapter: ADAPTER,
    config: { siteName: 'Site', homeShowComponent: false, ...(options.config ?? {}) },
    getModuleInstances: async () => instances,
    getExtensions: async () => options.extensions ?? [],
    getTemplate: async () => options.template ?? [],
    importModule: options.importModule ?? (async () => ({ default: { render: () => '<p>x</p>', settings: {} } })),
    ...(options.plugins ? { plugins: options.plugins } : {})
  });
  app.router.routes = [{ name: 'home', pattern: /^\/$/, keys: [] }];
  await app.router.navigate('#/');
  app.stop();
  return doc.body.innerHTML;
}

const neutralizeMenuOrdinal = (html) => String(html ?? '').replace(/mj-menu-\d+-sub-/g, 'mj-menu-N-sub-');

/* (2) Instâncias por tipo: a chave antiga e a canônica da MESMA instância. */
const SAME_RENDER_CASES = [
  {
    legacy: 'custom-html', canonical: 'mod_custom',
    instances: () => [{
      extensionKey: 'custom-html', title: 'Bloco', position: 'sidebar-right', enabled: true, ordering: 1,
      settingsJson: JSON.stringify({ html: '<p>Corpo do bloco</p>' })
    }]
  },
  {
    legacy: 'menu', canonical: 'mod_menu',
    instances: () => [{
      extensionKey: 'menu', title: 'Menu', position: 'top-a', enabled: true, ordering: 1, settingsJson: '{}'
    }]
  },
  {
    legacy: 'layout-row', canonical: 'mod_layout_row',
    instances: () => [{
      extensionKey: 'layout-row', title: 'Linha', position: 'main-bottom', enabled: true, ordering: 1,
      settingsJson: JSON.stringify({ columns: 2, column1: 'col-a', column2: 'col-b', gap: 24 })
    }]
  },
  {
    legacy: 'articles-category', canonical: 'mod_articles_category',
    instances: () => [{
      extensionKey: 'articles-category', title: 'Categoria', position: 'sidebar-right', enabled: true, ordering: 1,
      settingsJson: JSON.stringify({ limit: 3, category: 'news' })
    }]
  },
  /* F2-b: par da família CAMAP — a instância gravada com a chave antiga
   * canoniza na canônica e desenha o MESMO HTML do módulo migrado
   * (sob demanda pelo carregador nativo, mesma rota dos 17). */
  {
    legacy: 'camap-v3-hero', canonical: 'mod_banner_hero',
    instances: () => [{
      extensionKey: 'camap-v3-hero', title: 'Hero CAMAP', position: 'banner', enabled: true, ordering: 1,
      settingsJson: JSON.stringify({ kicker: 'K', title: 'T', lead: 'L' })
    }]
  },
  /* F2-c1: par do Mermaid — mesma regra (a instância legada canoniza na
   * mod_diagram; classes .mod-mj-mermaid* preservadas — decisão 5). O
   * render é síncrono (HTML de origem visível); o VENDOR não é provado
   * aqui: a suíte própria (tests/mod-diagram.test.js) cobre o bind. */
  {
    legacy: 'mod_mj_mermaid', canonical: 'mod_diagram',
    instances: () => [{
      extensionKey: 'mod_mj_mermaid', title: 'Diagrama', position: 'main-bottom', enabled: true, ordering: 1,
      settingsJson: JSON.stringify({ mermaidText: 'graph TD\nA --> B' })
    }]
  }
];

export async function runModuleKeysTests() {
  /* (1) A tabela: 27 entradas (17 F1a + 9 CAMAP F2-b + mod_diagram F2-c1),
   * todas canônicas mod_*, canonização idempotente. */
  const entries = Object.keys(LEGACY_MODULE_KEYS);
    assert.equal(entries.length, 41, 'a tabela de correspondência tem as 41 entradas (17 F1a + 9 CAMAP + diagram + 14 SPFx)');
  for (const [legacy, canonical] of Object.entries(LEGACY_MODULE_KEYS)) {
    assert.ok(canonical.startsWith('mod_'), `${legacy} → ${canonical} começa com mod_`);
    assert.ok(isLegacyModuleKey(legacy), `${legacy} é reconhecida como chave antiga`);
    assert.equal(isLegacyModuleKey(canonical), false, `${canonical} não é chave antiga`);
    assert.equal(canonicalModuleKey(canonical), canonical, `canonização de ${canonical} é idempotente`);
    assert.equal(canonicalModuleKey(legacy), canonical, `${legacy} canoniza para ${canonical}`);
  }
  // Valores não-string passam sem mudar (inclusive null/undefined/número).
  for (const value of [null, undefined, 42, {}, [], true]) {
    assert.strictEqual(canonicalModuleKey(value), value, `valor não-string ${String(value)} passa intacto`);
  }
    assert.equal(BUILTIN_MODULE_TYPES.length, 41, 'os tipos nativos continuam no catálogo (total 41 da F2-c2)');
  assert.deepEqual(new Set(BUILTIN_MODULE_TYPES.map((type) => type.key)), new Set(Object.values(LEGACY_MODULE_KEYS)), 'as chaves do catálogo builtin são exatamente as canônicas da tabela');
  assert.deepEqual(new Set(BUILTIN_MODULE_KEYS), new Set(Object.values(LEGACY_MODULE_KEYS)), 'BUILTIN_MODULE_KEYS é a lista canônica');
    assert.equal(NATIVE_MODULE_PACKAGES.length, 41, 'o número de pacotes nativos acompanha o catálogo');
  for (const pack of NATIVE_MODULE_PACKAGES) assert.equal(pack.folder, pack.key, `a pasta de ${pack.key} é a própria chave`);
    console.log('ok - keys (1) tabela com 41 entradas canônicas mod_* (17 F1a + 9 CAMAP + diagram + 14 SPFx F2-c2), canonização idempotente');

  /* (2) Chave antiga e canônica desenham o MESMO HTML numa página completa. */
  for (const { legacy, canonical, instances } of SAME_RENDER_CASES) {
    const legacyHtml = await renderSite(instances());
    const canonicalHtml = await renderSite(instances().map((row) => ({ ...row, extensionKey: canonical })));
    assert.ok(legacyHtml.length > 0, `${legacy}: a página com a chave antiga é desenhada`);
    assert.ok(canonicalHtml.length > 0, `${canonical}: a página com a chave canônica é desenhada`);
    assert.equal(
      neutralizeMenuOrdinal(legacyHtml),
      neutralizeMenuOrdinal(canonicalHtml),
      `${legacy} e ${canonical}: páginas completas byte a byte idênticas`
    );
  }
  console.log('ok - keys (2) instância com chave antiga desenha o mesmo HTML da canônica (custom-html, menu, layout-row, articles-category)');

  /* (3) Salvar pelo painel uma instância com chave antiga grava a canônica. */
  {
    const repositories = repositoriesFixture();
    const admin = createAdminService(repositories);
    const created = await admin.moduleInstances.create({
      title: 'Recentes', extensionKey: 'articles-latest', position: 'sidebar-right',
      settings: { limit: 3 }
    });
    assert.equal(created.extensionKey, 'mod_articles_latest', 'create pela chave antiga grava a canônica');
    const updated = await admin.moduleInstances.update(created.id, { title: 'Recentes 2' }, { etag: created.etag });
    assert.equal(updated, null, 'update devolve null no repositório fake (MERGE sem corpo), como o SPMIDDLE');
    const row = await admin.moduleInstances.get(created.id);
    assert.equal(row.extensionKey, 'mod_articles_latest', 'update preserva/grav a canônica');
    // create direto com a canônica também é aceito (as duas formas).
    const canonical = await admin.moduleInstances.create({
      title: 'Recentes canônico', extensionKey: 'mod_articles_latest', position: 'sidebar-right', settings: { limit: 5 }
    });
    assert.equal(canonical.extensionKey, 'mod_articles_latest');
    // O catálogo do painel resolve as DUAS formas para achar o tipo.
    assert.ok(findModuleType(moduleTypeCatalog([]), 'articles-latest'), 'findModuleType acha o tipo pela chave antiga');
    assert.ok(findModuleType(moduleTypeCatalog([]), 'mod_articles_latest'), 'findModuleType acha o tipo pela canônica');
  }
  {
    const repositories = repositoriesFixture();
    repositories.extensions = createFakeRepository([
      { id: 1, key: 'articles-latest', type: 'Module', enabled: false },
      { id: 2, key: 'articles-featured', type: 'Module', enabled: true },
      { id: 3, key: 'third-party-block', type: 'Module', enabled: true }
    ]);
    repositories.moduleInstances = createFakeRepository([
      { id: 10, etag: '"old"', title: 'Antigo', extensionKey: 'articles-latest', position: 'sidebar-right', settingsJson: '{"limit":3}' },
      /* Chave de extensão genuinamente externa (nenhum alias/nativo): a
       * F2-b tornou `camap-v3-*` alias — o exemplo externo agora é uma
       * extensão de terceiros sem correspondência no núcleo. */
      { id: 11, etag: '"external"', title: 'Externo', extensionKey: 'third-party-block', position: 'sidebar-right', settingsJson: '{}' }
    ]);
    const admin = createAdminService(repositories);
    const native = await admin.moduleInstances.create({ title: 'Recentes', extensionKey: 'articles-latest', position: 'sidebar-right', settings: { limit: 3 } });
    assert.equal(native.extensionKey, 'mod_articles_latest', 'registro legado desabilitado não toma a posse do nativo');
    const featured = await admin.moduleInstances.create({ title: 'Destaque legado', extensionKey: 'articles-featured', position: 'sidebar-right', settings: {} });
    assert.equal(featured.extensionKey, 'articles-featured', 'extensão articles-featured registrada mantém a posse');
    await admin.moduleInstances.update(10, { title: 'Atualizado' }, { etag: '"old"' });
    assert.equal((await admin.moduleInstances.get(10)).extensionKey, 'mod_articles_latest', 'edição converte a chave nativa antiga');
    await admin.moduleInstances.update(11, { title: 'Externo atualizado' }, { etag: '"external"' });
    assert.equal((await admin.moduleInstances.get(11)).extensionKey, 'third-party-block', 'edição preserva a chave da extensão externa');
  }
  console.log('ok - keys (3) painel aceita antiga e canônica e grava sempre a canônica');

  /* (4) Override de layout R-01 com alvo antigo aplica ao módulo canônico. */
  {
    const catalog = [{ target: 'module:articles-latest', name: 'relevo', label: 'Recentes com relevo' }];
    const templateRow = {
      key: 'f1a-layout', enabled: true, entryPointUrl: '/templates/f1a-layout.js',
      positionsJson: '["sidebar-right"]', styles: packTemplateMetadata([], [], undefined, catalog)
    };
    const template = {
      renderShell: ({ content = '', modules = {} } = {}) => `<div data-template="f1a">${content}${Object.entries(modules).map(([position, html]) => `<div data-mj-position-${position}>${html}</div>`).join('')}</div>`,
      layouts: { 'module:articles-latest': { relevo: () => '<p data-f1a-layout="relevo">recentes com relevo</p>' } }
    };
    const legacyInstance = {
      id: 1, title: 'Instância', extensionKey: 'articles-latest', position: 'sidebar-right', enabled: true, ordering: 1,
      settingsJson: '{}', moduleLayout: 'relevo'
    };
    const html = await renderSite([legacyInstance], {
      config: { templateKey: 'f1a-layout' },
      template: [templateRow],
      importModule: async () => template
    });
    assert.match(html, /data-f1a-layout="relevo"/, 'alvo module:articles-latest (antigo) aplica ao módulo canônico mod_articles_latest');
  }
  console.log('ok - keys (4) override com alvo antigo é aplicado ao módulo canônico');

  /* (5) {loadmodule custom-html} e {loadmodule mod_custom} desenham o mesmo. */
  {
    const pluginWith = (text) => ({
      name: 'f1a-loadmodule-prova', group: 'content',
      events: { onContentPrepare: async (value, context) => context.renderModule ? `${value}${await context.renderModule(text)}` : value }
    });
    const renderArticlePage = async (name) => {
      const doc = documentDouble();
      const app = createApplication({
        autoStart: false, documentRef: doc, adapter: ADAPTER,
        config: { siteName: 'Site' },
        getModuleInstances: async () => [],
        getExtensions: async () => [],
        plugins: [pluginWith(name)]
      });
      app.router.routes = [{ name: 'article', pattern: /^\/article\/([^/]+)$/, keys: ['alias'] }];
      await app.router.navigate('#/article/artigo');
      app.stop();
      return doc.body.innerHTML;
    };
    const byLegacy = await renderArticlePage('custom-html');
    const byCanonical = await renderArticlePage('mod_custom');
    const byUnknown = await renderArticlePage('chave-que-nao-existe');
    // O mod_custom sem settings desenha o estado vazio DOCUMENTADO do módulo
    // (achou o tipo); chave desconhecida desenha NADA (renderModule devolve '').
    assert.ok(byLegacy.includes('Nenhum conteúdo configurado.'), '{loadmodule custom-html} alcança o módulo canônico (estado vazio do tipo)');
    assert.ok(byCanonical.includes('Nenhum conteúdo configurado.'), '{loadmodule mod_custom} alcança o módulo canônico (estado vazio do tipo)');
    assert.ok(!byUnknown.includes('Nenhum conteúdo configurado.'), 'chave desconhecida não desenha o estado do módulo (controle negativo)');
    assert.equal(byLegacy, byCanonical, 'os dois placeholders desenham páginas completas byte a byte idênticas');
  }
  console.log('ok - keys (5) {loadmodule custom-html} equivale a {loadmodule mod_custom}');

  /* (6) Os dados de exemplo só têm chaves canônicas. */
  {
    const instances = JOOMLA_BLOG_DATA.domains.moduleInstances;
    assert.ok(instances.length > 0, 'o pacote de exemplo tem instâncias');
    for (const row of instances) {
      const key = row.values.extensionKey;
      assert.ok(key.startsWith('mod_'), `chave ${key} do dado de exemplo é canônica (mod_*)`);
      assert.equal(canonicalModuleKey(key), key, `chave ${key} já é canônica (idempotente)`);
    }
  }
  console.log('ok - keys (6) dados de exemplo gravam só chaves canônicas');

  /* (7) Chave desconhecida ou de extensão passa intacta; alias de família
   * migrada (F2-b/CAMAP, F2-c1/diagram, F2-c2/SPFx) canoniza — o
   * comportamento é DIFERENTE por design desde que a família é nativa. */
  {
    for (const untouched of ['extensao-qualquer', 'mod_desconhecido', 'third-party-block', 'mod_mj_widget_nao_migrado']) {
      assert.equal(canonicalModuleKey(untouched), untouched, `${untouched} passa intacta`);
      assert.equal(isLegacyModuleKey(untouched), false, `${untouched} não é tratada como chave antiga de nativo`);
    }
    // F2-b: a família CAMAP agora é alias — canoniza na fronteira.
    for (const [alias, canonical] of [['camap-v3-hero', 'mod_banner_hero'], ['camap-v3-mission', 'mod_quote_band'], ['camap-v3-footer', 'mod_footer_menu']]) {
      assert.equal(canonicalModuleKey(alias), canonical, `${alias} canoniza para ${canonical} (F2-b)`);
      assert.equal(isLegacyModuleKey(alias), true, `${alias} é reconhecida como chave antiga da família migrada`);
    }
    // F2-c2: os 14 SPFx agora são aliases — canonizam na fronteira
    // (`mod_mj_*` era chaves de extensão até a F2-c2; a migração as torna
    // legado com canônica nativa, a MESMA regra da F2-b/F2-c1).
    for (const [alias, canonical] of [['mod_mj_hero', 'mod_articles_showcase'], ['mod_mj_news', 'mod_news_feed'], ['mod_mj_group_viewer', 'mod_site_groups'], ['mod_mj_enhanced_button', 'mod_button']]) {
      assert.equal(canonicalModuleKey(alias), canonical, `${alias} canoniza para ${canonical} (F2-c2)`);
      assert.equal(isLegacyModuleKey(alias), true, `${alias} é reconhecida como chave antiga da família migrada (F2-c2)`);
    }
    // No resolvedor de entradas, a chave de extensão também chega como está;
    // a da família migrada canoniza (alias ativo).
    const entries = resolveModuleEntries([
      { extensionKey: 'camap-v3-hero', position: 'sidebar', enabled: true },
      { extensionKey: 'mod_mj_hero', position: 'sidebar', enabled: true },
      { extensionKey: 'third-party-block', position: 'sidebar', enabled: true }
    ]);
    assert.deepEqual(entries.sidebar.map((entry) => entry.name), ['mod_banner_hero', 'mod_articles_showcase', 'third-party-block'], 'as chaves das famílias migradas (CAMAP F2-b, SPFx F2-c2) canonizam no resolvedor; a de extensão externa trafega como está');
  }
  console.log('ok - keys (7) chave desconhecida ou de extensão passa intacta; alias das famílias migradas (CAMAP F2-b, diagram F2-c1, SPFx F2-c2) canoniza');

  console.log('module keys f1a: 7 grupos de testes aprovados');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  runModuleKeysTests().catch((error) => { console.error(error); process.exitCode = 1; });
}
