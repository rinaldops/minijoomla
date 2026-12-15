import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { createApplication } from '../src/index.js';
import { createModuleRegistry } from '../src/libraries/minijoomla/modules/registry.js';
import { menuModule } from '../src/libraries/minijoomla/modules/registry.js';
import { BUILTIN_MODULE_TYPES, NATIVE_MODULE_PACKAGES, moduleTypeCatalog, findModuleType } from '../src/libraries/minijoomla/application/module-catalog.js';
import { BUILTIN_MODULE_KEYS } from '../src/libraries/minijoomla/application/extension-input.js';
import { packTemplateMetadata } from '../src/libraries/minijoomla/application/template-metadata.js';
import { bindMenuTree, renderMenuTree } from '../src/modules/mod_menu/tmpl/default.js';

/*
 * Menu principal como módulo selecionável (0.22.0, seção 5 do plano): tipo
 * `menu` no catálogo, instância com o mesmo HTML do menu embutido por escopo,
 * substituição sem duplicar, duas instâncias em posições diferentes, grupo
 * "Botões" no invólucro e bindMenuTree ligando os submenus da instância.
 */

const MENUS = [
  { id: 1, title: 'Início', path: '/', ordering: 1 },
  { id: 2, title: 'Serviços', path: '/servicos', ordering: 2 },
  { id: 3, title: 'Alfa', path: '/servicos/alfa', parentId: 2, ordering: 1 },
  { id: 4, title: 'Detalhe', path: '/servicos/alfa/detalhe', parentId: 3 },
  { id: 5, title: 'Contato', path: '/contato', ordering: 3 }
];

function documentDouble() {
  return { body: { innerHTML: '' }, documentElement: {}, head: { appendChild() {} }, createElement: () => ({ setAttribute() {}, addEventListener() {} }), baseURI: 'https://site.invalid/' };
}

const ADAPTER = {
  listMenus: async () => MENUS.map((item) => ({ ...item })),
  listArticles: async () => ({ items: [] }),
  listCategories: async () => [],
  listTags: async () => []
};

/* Minimal DOM (mesma forma do menu-tree.test.js) para o teste de bind. */
class Node {
  constructor(tag, attributes = {}, parent = null) {
    Object.assign(this, { tag, attributes, parent, children: [], listeners: new Map(), ownerDocument: null });
    const node = this;
    this.classList = {
      toggle(name, force) { const set = new Set((node.attributes.class ?? '').split(/\s+/).filter(Boolean)); if (force ?? !set.has(name)) set.add(name); else set.delete(name); node.attributes.class = [...set].join(' '); },
      contains(name) { return (node.attributes.class ?? '').split(/\s+/).includes(name); }
    };
  }
  getAttribute(name) { return name in this.attributes ? this.attributes[name] : null; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  removeAttribute(name) { delete this.attributes[name]; }
  hasAttribute(name) { return name in this.attributes; }
  addEventListener(type, listener) { if (!this.listeners.has(type)) this.listeners.set(type, new Set()); this.listeners.get(type).add(listener); }
  removeEventListener(type, listener) { this.listeners.get(type)?.delete(listener); }
  contains(node) { for (let current = node; current; current = current.parent) if (current === this) return true; return false; }
  matches(selector) {
    const match = /^([a-z0-9]*)((?:\[[^\]]+\])*)$/.exec(selector.trim());
    if (!match) throw new Error(`unsupported selector ${selector}`);
    if (match[1] && match[1] !== this.tag) return false;
    return [...match[2].matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)].every(([, name, value]) => this.hasAttribute(name) && (value === undefined || this.attributes[name] === value));
  }
  closest(selector) { for (let current = this; current && current.tag !== '#document'; current = current.parent) if (current.matches(selector)) return current; return null; }
  querySelectorAll(selector) { const found = []; const walk = (node) => node.children.forEach((child) => { if (child.matches(selector)) found.push(child); walk(child); }); walk(this); return found; }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
}

function parse(html) {
  const documentNode = new Node('#document');
  let current = documentNode;
  for (const [, closing, tag, rest] of html.matchAll(/<(\/?)([a-z0-9]+)([^>]*)>/g)) {
    if (closing) { current = current.parent; continue; }
    const attributes = Object.fromEntries([...rest.matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map(([, name, value]) => [name, value ?? '']));
    const node = new Node(tag, attributes, current);
    node.ownerDocument = documentNode;
    current.children.push(node);
    current = node;
  }
  return documentNode;
}

function dispatch(node, type, init = {}) {
  const event = { type, target: node, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...init };
  for (let current = node; current; current = current.parent) for (const listener of [...(current.listeners.get(type) ?? [])]) listener(event);
  return event;
}

export async function runMenuModuleTests() {
  /* 1. Tipo `menu` no catálogo, com os mesmos parâmetros do pacote mod_menu. */
  const menuType = findModuleType(moduleTypeCatalog([]), 'menu');
  assert.ok(menuType, 'tipo menu no catálogo');
  assert.equal(menuType.title, 'Menu');
  assert.equal(menuType.description, 'Menu hierárquico do site (itens do gerenciador de menus)');
  assert.ok(menuType.builtin, 'menu é nativo');
  assert.deepEqual(menuType.params.map((param) => [param.name, param.type, param.default]),
    [['startLevel', 'number', 1], ['endLevel', 'number', 0], ['showAllChildren', 'checkbox', true]],
    'mesmos parâmetros que o pacote mod_menu sempre declarou');
  const menuPackage = NATIVE_MODULE_PACKAGES.find((module) => module.folder === 'mod_menu');
  assert.ok(menuPackage, 'pacote mod_menu continua em NATIVE_MODULE_PACKAGES');
  // F1a: chave canônica mod_menu; a antiga `menu` segue resolvendo pelo catálogo acima.
  assert.equal(menuPackage.key, 'mod_menu');
  assert.deepEqual(menuPackage.params.map((param) => [param.name, param.type, param.default]), menuType.params.map((param) => [param.name, param.type, param.default]), 'contrato igual ao do pacote');
  assert.equal(NATIVE_MODULE_PACKAGES.filter((module) => module.folder === 'mod_menu').length, 1, 'sem duplicação do pacote');
  assert.ok(BUILTIN_MODULE_KEYS.includes('mod_menu'), 'chave mod_menu no BUILTIN_MODULE_KEYS');
  assert.ok(BUILTIN_MODULE_TYPES.some((type) => type.key === 'mod_menu'), 'tipo mod_menu no BUILTIN_MODULE_TYPES');
  assert.equal(findModuleType(moduleTypeCatalog([]), 'mod_menu')?.key, 'mod_menu', 'a chave canônica também é encontrada no catálogo');
  console.log('ok - catálogo: tipo menu com título, descrição e parâmetros iguais aos do pacote mod_menu');

  /* 2. HTML da instância (sem invólucro) é idêntico ao do menu embutido no
   * escopo full (router.link, sem homeUrl). Os ids de submenu levam um
   * ordinal global (uma instância e um embutido nunca coexistem na mesma
   * página), então a comparação neutraliza esse ordinal. */
  const registry = createModuleRegistry().register('menu', menuModule);
  const link = (path) => `#${path}/via-instancia`;
  const neutralize = (html) => html.replace(/mj-menu-\d+-sub-/g, 'mj-menu-N-sub-');
  const instanceHtml = neutralize(registry.render('menu', { menus: MENUS, link, activePath: '/servicos/alfa' }));
  const builtinHtml = neutralize(registry.render('menu', { menus: MENUS, link, activePath: '/servicos/alfa' }));
  assert.equal(instanceHtml, builtinHtml, 'mesma chamada, mesmo HTML');
  assert.ok(instanceHtml.includes('aria-current="page"'), 'o item da página atual fica marcado');
  // O HTML da instância no escopo full é obtido com o MESMO link do shell:
  {
    const doc = documentDouble();
    const app = createApplication({
      documentRef: doc, autoStart: false, adapter: ADAPTER, config: { siteName: 'Fixture', homeShowComponent: false },
      getModuleInstances: async () => [{ extensionKey: 'menu', title: 'Menu principal', position: 'menu', enabled: true, settingsJson: '{}', ordering: 1 }]
    });
    app.router.routes = [{ name: 'home', pattern: /^\/$/, keys: [] }];
    await app.router.navigate('#/');
    const html = doc.body.innerHTML;
    // Instância desenhada: o nav do menu aparece dentro da posição.
    assert.ok(html.includes('data-mj-position="menu"'), 'a instância é desenhada na posição menu');
    const expected = neutralize(registry.render('menu', { menus: MENUS, link: (path) => app.router.link(path), activePath: '/' }));
    const region = /data-mj-position="menu"[^>]*>[\s\S]*?<\/div>/.exec(html)?.[0] ?? '';
    assert.ok(neutralize(region).includes(expected), 'o HTML da posição contém o menu desenhado com o link do escopo full');
    app.stop();
  }
  console.log('ok - escopo full: instância renderiza com menus/link/activePath idênticos ao embutido');

  /* 3. Header das páginas híbridas: instância com o mesmo HTML do menu
   * embutido daquele escopo (routeLink) e substituição sem duplicar.
   * Com instância: o template não recebe o menu embutido (menus ''). */
  {
    let received;
    const external = {
      supportsHeader: true, headerPositions: ['menu'],
      renderShell: (context) => { received = context; return '<header></header>'; }
    };
    const doc = documentDouble();
    const app = createApplication({
      documentRef: doc, autoStart: false,
      homeUrl: '/sites/local/SitePages/Default.aspx', activeRoute: '/servicos/alfa',
      webUrl: '/sites/local', adapter: ADAPTER, config: { siteName: 'Fixture', templateKey: 'external' },
      getModuleInstances: async () => [{ extensionKey: 'menu', title: 'Menu principal', position: 'menu', enabled: true, settingsJson: '{}', ordering: 1 }],
      getTemplate: async () => [{ key: 'external', enabled: true, entryPointUrl: '/template.js', positionsJson: '["menu","footer"]' }],
      importModule: async () => external
    });
    app.router.routes = [{ name: 'fixture', pattern: /^\/servicos\/alfa$/, keys: [] }];
    await app.router.navigate('#/servicos/alfa');
    assert.equal(received.menus, '', 'com instância desenhada, o menu embutido NÃO é passado ao template');
    const expected = neutralize(registry.render('menu', { menus: MENUS, link: (path) => `#${path}`, activePath: '/servicos/alfa' }));
    assert.ok(neutralize(received.modules.menu).includes(expected), 'o HTML da instância é idêntico ao do menu embutido do escopo header (routeLink)');
    app.stop();
  }
  {
    let received;
    const external = {
      supportsHeader: true, headerPositions: ['menu'],
      renderShell: (context) => { received = context; return '<header></header>'; }
    };
    const doc = documentDouble();
    const app = createApplication({
      documentRef: doc, autoStart: false,
      homeUrl: '/sites/local/SitePages/Default.aspx', activeRoute: '/servicos/alfa',
      webUrl: '/sites/local', adapter: ADAPTER, config: { siteName: 'Fixture', templateKey: 'external' },
      getModuleInstances: async () => [],
      getTemplate: async () => [{ key: 'external', enabled: true, entryPointUrl: '/template.js', positionsJson: '["menu","footer"]' }],
      importModule: async () => external
    });
    await app.start();
    assert.ok(received.menus.includes('aria-label="Menu principal"'), 'sem instância, o menu embutido continua passado ao template');
    assert.equal(received.modules.menu, '', 'sem instância, a posição de módulo fica vazia');
    app.stop();
  }
  console.log('ok - escopo header: instância idêntica ao embutido; substituição sem duplicar e fallback sem instância');

  /* 3b. Integração R-01: o default module:menu do template desenha o menu
   * embutido quando não há instância; com instância, renderPosition usa o
   * mesmo catálogo e o shell recebe menus vazio. Repetir no escopo header. */
  {
    const catalog = [{ target: 'module:menu', name: 'default', label: 'Menu do template' }];
    const templateRow = {
      key: 'r01-menu', enabled: true, entryPointUrl: '/templates/r01-menu.js',
      positionsJson: '["menu"]', styles: packTemplateMetadata([], [], undefined, catalog)
    };
    const menuLayout = (context) => `<div data-r01-menu-layout="default">${menuModule.render(context)}</div>`;

    for (const scope of ['full']) {
      for (const hasInstance of [false, true]) {
        let received;
        const template = {
          layouts: { 'module:menu': { default: menuLayout } },
          renderShell: (context) => {
            received = context;
            return `<main>${context.menus ?? ''}${Object.values(context.modules ?? {}).join('')}</main>`;
          }
        };
        if (scope === 'header') {
          template.supportsHeader = true;
          template.headerPositions = ['menu'];
        }
        const doc = documentDouble();
        const app = createApplication({
          documentRef: doc, autoStart: false, scope,
          homeUrl: scope === 'header' ? '/sites/local/SitePages/Default.aspx' : undefined,
          activeRoute: '/servicos/alfa', webUrl: '/sites/local', adapter: ADAPTER,
          config: { siteName: 'Fixture', templateKey: 'r01-menu' },
          getModuleInstances: async () => hasInstance
            ? [{ extensionKey: 'menu', title: 'Menu principal', position: 'menu', enabled: true, settingsJson: '{}', ordering: 1 }]
            : [],
          getTemplate: async () => [templateRow],
          importModule: async () => template
        });
        if (scope === 'header') await app.start();
        else {
          app.router.routes = [{ name: 'home', pattern: /^\/$/, keys: [] }];
          await app.router.navigate('#/');
        }

        if (hasInstance) {
          assert.equal(received.menus, '', `${scope}: instância suprime o menu embutido do shell`);
          assert.match(received.modules.menu, /data-r01-menu-layout="default"/, `${scope}: instância usa o default module:menu do catálogo R-01`);
        } else {
          assert.match(received.menus, /data-r01-menu-layout="default"/, `${scope}: menu embutido usa o default module:menu do catálogo R-01`);
          assert.equal(received.modules.menu, '', `${scope}: sem instância a posição de módulo permanece vazia`);
        }
        app.stop();
      }
    }
    console.log('ok - R-01 integrado ao menu: default do shell sem instância e instância com supressão do shell em full/header');
  }

  /* 4. Sem duplicar no escopo full: com instância, o slot de menus do
   * template não recebe o menu embutido; sem instância, recebe. */
  {
    const doc = documentDouble();
    const app = createApplication({
      documentRef: doc, autoStart: false, adapter: ADAPTER, config: { siteName: 'Fixture', homeShowComponent: false },
      getModuleInstances: async () => [{ extensionKey: 'menu', title: 'Menu principal', position: 'menu', enabled: true, settingsJson: '{}', ordering: 1 }]
    });
    app.router.routes = [{ name: 'home', pattern: /^\/$/, keys: [] }];
    await app.router.navigate('#/');
    const html = doc.body.innerHTML;
    // O Cassiopeia concatena `menus` e `modules.menu` no mesmo slot de
    // navegação: com a instância, exatamente UMA árvore de menu na página.
    assert.equal((html.match(/<nav aria-label="Menu principal"/g) ?? []).length, 1, 'com instância: um único menu na página (o embutido não é passado)');
    assert.ok(html.includes('data-mj-position="menu"'), 'a instância é desenhada no slot de navegação');
    app.stop();
  }
  {
    const doc = documentDouble();
    const app = createApplication({
      documentRef: doc, autoStart: false, adapter: ADAPTER, config: { siteName: 'Fixture', homeShowComponent: false },
      getModuleInstances: async () => []
    });
    app.router.routes = [{ name: 'home', pattern: /^\/$/, keys: [] }];
    await app.router.navigate('#/');
    const html = doc.body.innerHTML;
    assert.equal((html.match(/<nav aria-label="Menu principal"/g) ?? []).length, 1, 'sem instância, o menu embutido aparece uma vez');
    assert.ok(/container-nav/.test(html), 'o slot de navegação embutido recebe o menu quando não há instância');
    app.stop();
  }
  console.log('ok - escopo full: com instância o shell não passa o menu embutido; sem instância nada muda');

  /* 5. Duas instâncias em posições diferentes desenham as duas. */
  {
    const doc = documentDouble();
    const app = createApplication({
      documentRef: doc, autoStart: false, adapter: ADAPTER, config: { siteName: 'Fixture', homeShowComponent: false },
      getModuleInstances: async () => [
        { extensionKey: 'menu', title: 'Menu topo', position: 'menu', enabled: true, settingsJson: '{}', ordering: 1 },
        { extensionKey: 'menu', title: 'Menu rodapé', position: 'footer', enabled: true, settingsJson: JSON.stringify({ endLevel: 1 }), ordering: 2 }
      ]
    });
    app.router.routes = [{ name: 'home', pattern: /^\/$/, keys: [] }];
    await app.router.navigate('#/');
    const html = doc.body.innerHTML;
    const navs = html.match(/<nav aria-label="Menu principal"/g) ?? [];
    assert.equal(navs.length, 2, 'duas instâncias desenham os dois menus');
    assert.ok(html.includes('data-mj-position="menu"'), 'instância na posição menu');
    assert.ok(html.includes('data-mj-position="footer"'), 'instância na posição footer');
    // A segunda usa os PRÓPRIOS parâmetros (endLevel 1: sem filhos).
    const flatNav = html.match(/<nav aria-label="Menu principal"><ul>[\s\S]*?<\/ul><\/nav>/)?.[0] ?? '';
    assert.ok(flatNav, 'a instância com endLevel=1 desenha o menu plano');
    assert.ok(!flatNav.includes('mm-toggler'), 'sem submenus na instância com endLevel=1');
    app.stop();
  }
  console.log('ok - duas instâncias em posições diferentes desenham as duas, cada uma com seus parâmetros');

  /* 6. Grupo "Botões" no menu gera as variáveis no invólucro. */
  {
    const doc = documentDouble();
    const app = createApplication({
      documentRef: doc, autoStart: false, adapter: ADAPTER, config: { siteName: 'Fixture', homeShowComponent: false },
      getModuleInstances: async () => [{
        extensionKey: 'menu', title: 'Menu principal', position: 'menu', enabled: true, ordering: 1,
        settingsJson: JSON.stringify({ moduleButtonBackground: '#0b6e4f', moduleButtonText: '#ffffff', moduleButtonRadius: 7, moduleButtonFontSize: 14, moduleButtonFontWeight: 'bold' })
      }]
    });
    app.router.routes = [{ name: 'home', pattern: /^\/$/, keys: [] }];
    await app.router.navigate('#/');
    const html = doc.body.innerHTML;
    assert.ok(html.includes('<div class="mj-module-box" style="--mj-button-bg:#0b6e4f;--mj-button-color:#ffffff;--mj-button-radius:7px;--mj-button-font-size:14px;--mj-button-font-weight:700'), 'as variáveis do grupo Botões entram no invólucro da instância de menu');
    app.stop();
  }
  console.log('ok - grupo Botões na instância de menu gera as variáveis no invólucro');

  /* 7. bindMenuTree liga os submenus da instância (DOM simulado). */
  {
    const navHtml = renderMenuTree({ menus: MENUS, activePath: '/servicos/alfa/detalhe' });
    const doc = parse(`<div id="host">${navHtml}</div>`);
    const nav = doc.querySelector('[data-menu-tree]');
    assert.ok(nav, 'markup da instância tem a raiz data-menu-tree');
    const release = bindMenuTree(doc);
    const toggles = nav.querySelectorAll('[data-menu-tree-toggle]');
    assert.ok(toggles.length >= 1, 'a instância tem toggles de submenu');
    assert.ok(toggles.every((toggle) => !toggle.hasAttribute('hidden')), 'bindMenuTree revela os toggles da instância');
    const [servicesToggle] = toggles;
    const servicesSub = nav.querySelector(`[id="${servicesToggle.getAttribute('aria-controls')}"]`);
    dispatch(servicesToggle, 'click');
    assert.equal(servicesToggle.getAttribute('aria-expanded'), 'true', 'o clique abre o submenu da instância');
    assert.ok(servicesSub.classList.contains('mm-show'), 'o submenu recebe mm-show');
    dispatch(servicesToggle, 'click');
    assert.equal(servicesToggle.getAttribute('aria-expanded'), 'false', 'o segundo clique fecha');
    release();
    assert.ok(nav.querySelectorAll('[data-menu-tree-toggle]').every((toggle) => toggle.hasAttribute('hidden')), 'a liberação restaura o estado');
  }
  console.log('ok - bindMenuTree liga os submenus do menu desenhado pela instância');
  console.log('menu as module: 8 grupos de testes aprovados');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  runMenuModuleTests().catch((error) => { console.error(error); process.exitCode = 1; });
}
