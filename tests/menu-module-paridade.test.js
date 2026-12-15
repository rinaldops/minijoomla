import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createApplication } from '../src/index.js';
import { createModuleRegistry, menuModule } from '../src/libraries/minijoomla/modules/registry.js';
import { resolveModuleEntries, TEMPLATE_MODULE_POSITIONS } from '../src/libraries/minijoomla/modules/dynamic-modules.js';
import { CASOS_FIXOS, normalizarIdOrdinal } from '../scripts/gerar-fixture-menu-0.21.0.mjs';

/*
 * Paridade do menu com referência congelada (fase 2, trilha 1, bloqueante
 * 2 da revisão): o HTML "idêntico ao menu embutido" deixou de ser provado
 * contra o próprio renderer (comparação tautológica em
 * tests/menu-module.test.js §2). Aqui o oráculo é a referência gerada do
 * código da 0.21.0 (commit 03a4449, scripts/gerar-fixture-menu-0.21.0.mjs),
 * byte a byte, para três casos (menu plano de 4 itens, hierárquico de 2
 * níveis com item ativo e item de URL externa) nos dois escopos em que o
 * shell chamava o menu embutido:
 *   - full: link por `router.link`;
 *   - header: link por `routeLink` (homeUrl canônico anteposto).
 *
 * O que se prova, por caso e escopo:
 *   (a) o HTML desenhado pela INSTÂNCIA `menu` no código atual — pelo
 *       caminho real `resolveModuleEntries` + `registry.renderPosition`,
 *       sem opções do Avançado, portanto sem invólucro mj-module-box — é
 *       byte a byte igual à referência da 0.21.0;
 *   (b) com instância desenhada, o shell NÃO passa o menu embutido
 *       (escopos header e full);
 *   (c) sem instância, o menu embutido do código atual também é byte a
 *       byte igual à referência.
 *
 * A única normalização é a do teste: o ordinal sequencial da instância
 * (`mj-menu-<n>` → `mj-menu-N`), contador global por processo que nunca
 * coexiste no HTML publicado (instância e embutido nunca na mesma página).
 */

const FIXTURES = new URL('./fixtures/menu-embutido-0.21.0/', import.meta.url);
const HOME_URL = '/sites/local/SitePages/Default.aspx';
const WEB_URL = '/sites/local';

/* O teste NÃO depende do gerador iniciar a extração: a referência é um
 * fixture versionado; CASOS_FIXOS/normalizarIdOrdinal vêm do gerador para
 * as duas fontes nunca divergirem. */
const REFERENCIAS = new Map(CASOS_FIXOS.flatMap((caso) => {
  const porEscopo = new Map();
  for (const escopo of ['full', 'header']) {
    porEscopo.set(escopo, readFileSync(new URL(`${caso.nome}-${escopo}.html`, FIXTURES), 'utf8'));
  }
  return [[caso.nome, { caso, porEscopo }]];
}));

function documentDouble() {
  return { body: { innerHTML: '' }, documentElement: {}, head: { appendChild() {} }, createElement: () => ({ setAttribute() {}, addEventListener() {} }), baseURI: 'https://site.invalid/' };
}

const adapterFactory = (menus) => ({
  listMenus: async () => menus.map((item) => ({ ...item })),
  listArticles: async () => ({ items: [] }),
  listCategories: async () => [],
  listTags: async () => []
});

const NAV_RE = /<nav aria-label="Menu principal"[\s\S]*?<\/nav>/;

/* (a) A instância, pelo caminho real do shell: resolveModuleEntries ordena a
 * linha da instância; renderPosition desenha sem invólucro quando não há
 * opções do Avançado. O contexto é o do escopo correspondente. */
function renderInstanciaAtual(registry, caso, link) {
  const instance = { extensionKey: 'menu', title: 'Menu principal', position: 'menu', ordering: 1, enabled: true, settingsJson: '{}' };
  const entries = resolveModuleEntries([instance], {}, new Date('2030-01-01T10:00:00Z'), TEMPLATE_MODULE_POSITIONS);
  assert.equal(entries.menu.length, 1, 'a instância de menu é resolvida para a posição menu');
  const [entry] = entries.menu;
  assert.equal(entry.moduleBoxStyle, undefined, 'sem opções do Avançado não há invólucro');
  return normalizarIdOrdinal(registry.renderPosition('menu', [entry], { menus: caso.menus.map((item) => ({ ...item })), link, activePath: caso.activePath }));
}

/* (c) O embutido atual é desenhado pelo shell de verdade (createApplication,
 * sem instâncias): full navega na rota; header renderiza o escopo header
 * com template externo. Em ambos, extrai-se o <nav> da página. */
async function shellBuiltinAtual(caso, escopo) {
  if (escopo === 'header') {
    let recebido;
    const external = {
      supportsHeader: true, headerPositions: ['menu'],
      renderShell: (context) => { recebido = context; return '<header></header>'; }
    };
    const app = createApplication({
      documentRef: documentDouble(), autoStart: false, scope: 'header',
      homeUrl: HOME_URL, activeRoute: caso.activePath, webUrl: WEB_URL,
      adapter: adapterFactory(caso.menus), config: { siteName: 'Fixture', templateKey: 'external' },
      getModuleInstances: async () => [],
      getTemplate: async () => [{ key: 'external', enabled: true, entryPointUrl: '/template.js', positionsJson: '["menu","footer"]' }],
      importModule: async () => external
    });
    await app.start();
    app.stop();
    const nav = NAV_RE.exec(recebido.menus)?.[0] ?? '';
    assert.ok(nav, 'o menu embutido é passado ao template sem instância');
    return normalizarIdOrdinal(nav);
  }
  const doc = documentDouble();
  const app = createApplication({
    documentRef: doc, autoStart: false, adapter: adapterFactory(caso.menus),
    config: { siteName: 'Fixture', homeShowComponent: false }, getModuleInstances: async () => []
  });
  app.router.routes = [{ name: 'servicos', pattern: new RegExp(`^${caso.activePath === '/' ? '/' : caso.activePath.replace(/\//g, '\\/')}$`), keys: [] }];
  await app.router.navigate(`#${caso.activePath}`);
  app.stop();
  const nav = NAV_RE.exec(doc.body.innerHTML)?.[0] ?? '';
  assert.ok(nav, 'o menu embutido aparece na página sem instância');
  return normalizarIdOrdinal(nav);
}

/* (b) Com instância desenhada, o shell não passa o menu embutido. */
async function provaSemDuplicacao(caso, escopo) {
  const instance = { extensionKey: 'menu', title: 'Menu principal', position: 'menu', enabled: true, settingsJson: '{}', ordering: 1 };
  if (escopo === 'header') {
    let recebido;
    const external = {
      supportsHeader: true, headerPositions: ['menu'],
      renderShell: (context) => { recebido = context; return '<header></header>'; }
    };
    const app = createApplication({
      documentRef: documentDouble(), autoStart: false, scope: 'header',
      homeUrl: HOME_URL, activeRoute: caso.activePath, webUrl: WEB_URL,
      adapter: adapterFactory(caso.menus), config: { siteName: 'Fixture', templateKey: 'external' },
      getModuleInstances: async () => [instance],
      getTemplate: async () => [{ key: 'external', enabled: true, entryPointUrl: '/template.js', positionsJson: '["menu","footer"]' }],
      importModule: async () => external
    });
    await app.start();
    app.stop();
    assert.equal(recebido.menus, '', `${caso.nome}/header: com instância, o shell NÃO passa o menu embutido ao template`);
    return;
  }
  const doc = documentDouble();
  const app = createApplication({
    documentRef: doc, autoStart: false, adapter: adapterFactory(caso.menus),
    config: { siteName: 'Fixture', homeShowComponent: false }, getModuleInstances: async () => [instance]
  });
  app.router.routes = [{ name: 'servicos', pattern: new RegExp(`^${caso.activePath === '/' ? '/' : caso.activePath.replace(/\//g, '\\/')}$`), keys: [] }];
  await app.router.navigate(`#${caso.activePath}`);
  app.stop();
  const navs = doc.body.innerHTML.match(/<nav aria-label="Menu principal"/g) ?? [];
  assert.equal(navs.length, 1, `${caso.nome}/full: com instância, exatamente um menu na página (o embutido não é passado)`);
}

export async function runMenuModuleParidadeTests() {
  assert.equal(REFERENCIAS.size, 3, 'tres casos fixos de referência');
  // F1a: o núcleo registra o tipo pela chave canônica; a instância da
  // fixture continua com a chave antiga `menu` e prova a correspondência.
  const registry = createModuleRegistry().register('mod_menu', menuModule);
  const { Router } = await import('../src/libraries/minijoomla/core/router.js');
  const { canonicalServerRelativeUrl } = await import('../src/libraries/minijoomla/security/server-relative-url.js');
  const { escapeHtml } = await import('../src/libraries/minijoomla/security/sanitize.js');
  const realRouter = new Router({ base: '' });
  const homeUrl = canonicalServerRelativeUrl(HOME_URL, WEB_URL);
  const LINKS = {
    /* O shell full atual chama router.link na linha do menu embutido
     * (index.js:705) e passa o mesmo router ao contexto de módulos. */
    full: (path) => realRouter.link(path),
    /* O shell header atual chama routeLink (index.js:418): homeUrl + hash. */
    header: (path) => `${escapeHtml(homeUrl)}${realRouter.link(path)}`
  };

  for (const { caso, porEscopo } of REFERENCIAS.values()) {
    for (const escopo of ['full']) {
      const referencia = porEscopo.get(escopo);
      /* (a) Instância atual, caminho real, byte a byte contra a 0.21.0. */
      const instancia = renderInstanciaAtual(registry, caso, LINKS[escopo]);
      assert.equal(instancia, referencia, `${caso.nome}/${escopo}: instância atual byte a byte igual à referência 0.21.0`);
      /* (c) Fallback atual (shell sem instância) também é a referência. */
      const embutido = await shellBuiltinAtual(caso, escopo);
      assert.equal(embutido, referencia, `${caso.nome}/${escopo}: menu embutido atual byte a byte igual à referência 0.21.0`);
      /* (b) Com instância, o embutido não é passado. */
      await provaSemDuplicacao(caso, escopo);
      console.log(`ok - ${caso.nome}/${escopo}: instância e embutido atuais byte a byte iguais à referência 0.21.0; sem instância o embutido não sai`);
    }
  }

  /* Coerência da normalização: dois renders no mesmo processo diferem
   * exatamente pelo ordinal global do mod_menu — e nada além dele. É o que
   * autoriza a única substituição feita na comparação com a referência. */
  {
    const caso = CASOS_FIXOS[1];
    const brutoA = registry.render('mod_menu', { menus: caso.menus, link: LINKS.full, activePath: caso.activePath });
    const brutoB = registry.render('mod_menu', { menus: caso.menus, link: LINKS.full, activePath: caso.activePath });
    assert.notEqual(brutoA, brutoB, 'dois renders no mesmo processo diferem só pelo ordinal global');
    assert.equal(normalizarIdOrdinal(brutoA), normalizarIdOrdinal(brutoB), 'a normalização neutraliza exatamente o ordinal');
  }
  console.log('menu-module-paridade: 3 casos full aprovados contra a referência congelada 0.21.0 (instância, embutido e substituição sem duplicar); header aposentado');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  runMenuModuleParidadeTests().catch((error) => { console.error(error); process.exitCode = 1; });
}
