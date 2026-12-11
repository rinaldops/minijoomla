import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { parseJoomlaManifest } from '../../src/libraries/minijoomla/application/joomla-manifest.js';
import modMjQuickLinksHierarchy, { buildTree, articleHref, bindQuickLinksHierarchy, resolveButtonTokens } from '../../extensions/exemplos-spfx/modules/mod_mj_quick_links_hierarchy/module.js';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../..');

const CATEGORIES = [
  { id: 1, title: 'Links institucionais', alias: 'institucional', parentId: null, description: '', count: 0 },
  { id: 2, title: 'Sistemas', alias: 'sistemas', parentId: 1, description: '', count: 0 },
  { id: 3, title: 'RH', alias: 'rh', parentId: 1, description: '', count: 0 },
  { id: 4, title: 'Folha', alias: 'folha', parentId: 3, description: '', count: 0 }
];

function article(overrides = {}) {
  return {
    id: 1, title: 'Portal exemplo', alias: 'portal-exemplo', introtext: '',
    fulltext: '', categoryId: 2, categoryAlias: 'sistemas', featured: false,
    publishUp: '2026-01-01T00:00:00Z', publishDown: null, created: '2026-01-01T00:00:00Z',
    modified: '2026-01-01T00:00:00Z', author: 'Pessoa Exemplo', authorAlias: '', language: '',
    attribsJson: {}, tags: [], ...overrides
  };
}

function settings(overrides = {}) {
  return { ...modMjQuickLinksHierarchy.settings, categoryAlias: 'institucional', ...overrides };
}

export function runModMjQuickLinksHierarchyTests() {
  // 1. XML válido no parser real.
  const xml = readFileSync(resolve(repoRoot, 'extensions/exemplos-spfx/modules/mod_mj_quick_links_hierarchy/mod_mj_quick_links_hierarchy.xml'), 'utf8');
  const manifest = parseJoomlaManifest(xml, { baseUrl: '/x/', manifestPath: 'modules/mod_mj_quick_links_hierarchy/mod_mj_quick_links_hierarchy.xml' });
  assert.equal(manifest.key, 'mod_mj_quick_links_hierarchy');
  assert.equal(manifest.version, '0.3.1');
  assert.ok(manifest.styles.some((style) => style.includes('quick-links-hierarchy.css')));

  // 2. Defaults do XML = settings; radio 0/1 → checkbox.
  const byName = Object.fromEntries(manifest.params.map((param) => [param.name, param.default]));
  assert.deepEqual(byName, modMjQuickLinksHierarchy.settings);
  const showCount = manifest.params.find((param) => param.name === 'showCount');
  assert.equal(showCount.type, 'checkbox', 'radio 0/1 vira checkbox');
  assert.equal(manifest.params.length, modMjQuickLinksHierarchy.settingsSchema.length);
  for (const definition of modMjQuickLinksHierarchy.settingsSchema) {
    assert.ok(manifest.params.find((param) => param.name === definition.name), `parâmetro ${definition.name} no XML`);
  }

  // 3. buildTree: raiz = categoria; subcategorias = nós; artigos = links.
  const tree = buildTree({ settings: settings(), categories: CATEGORIES, articles: [
    article({ id: 10, alias: 'portal', title: 'Portal', categoryId: 2, ordering: 1 }),
    article({ id: 11, alias: 'sig', title: 'SIG', categoryId: 2, ordering: 2 }),
    article({ id: 12, alias: 'folha-pagamento', title: 'Folha de pagamento', categoryId: 4 })
  ] });
  assert.equal(tree.root.title, 'Links institucionais');
  assert.equal(tree.nodes.length, 2, 'Sistemas e RH');
  const sistemas = tree.nodes.find((node) => node.title === 'Sistemas');
  const rh = tree.nodes.find((node) => node.title === 'RH');
  assert.equal(sistemas.links.length, 2);
  assert.equal(rh.nodes.length, 1, 'RH tem subcategoria Folha');
  assert.equal(rh.nodes[0].links[0].title, 'Folha de pagamento');
  assert.equal(tree.root.count, 3, 'contagem total inclui descendentes');

  // 4. Render: details/summary recolhido por padrão; botões expandir/recolher; raiz com link direto.
  const html = modMjQuickLinksHierarchy.render({
    settings: settings(),
    categories: CATEGORIES,
    articles: [article({ id: 10, alias: 'direto', title: 'Link direto da raiz', categoryId: 1 }), article({ id: 11, alias: 'portal', title: 'Portal', categoryId: 2 })]
  });
  assert.match(html, /class="mod-mj-quick-links-hierarchy"/);
  assert.match(html, /data-mj-module="mod_mj_quick_links_hierarchy"/);
  assert.ok(!html.includes('<details class="mod-mj-quick-links-hierarchy__section" open'), 'estado inicial recolhido como o original');
  assert.match(html, /data-mj-hierarchy-action="expand">Expandir tudo/);
  assert.match(html, /data-mj-hierarchy-action="collapse">Recolher tudo/);
  assert.match(html, /href="#\/article\/direto"/, 'artigo da própria categoria raiz vira link direto');
  assert.match(html, /📁.*/, 'glifo de pasta no summary');

  // 5. startExpanded=1 abre; showCount=1 mostra contador.
  const expanded = modMjQuickLinksHierarchy.render({
    settings: settings({ startExpanded: '1', showCount: '1' }),
    categories: CATEGORIES,
    articles: [article({ id: 10, alias: 'portal', title: 'Portal', categoryId: 2 })]
  });
  assert.match(expanded, /<details class="mod-mj-quick-links-hierarchy__section" open/, 'startExpanded abre os nós');
  assert.match(expanded, /mod-mj-quick-links-hierarchy__count">1</);

  // 6. Link A externo/targeta; javascript: bloqueado cai na rota.
  const resolved = articleHref(article({ attribsJson: { urls: { urla: 'https://exemplo.invalid/x', targeta: '_blank' } } }), undefined);
  assert.equal(resolved.href, 'https://exemplo.invalid/x');
  assert.equal(resolved.newTab, true);
  const blocked = articleHref(article({ attribsJson: { urls: { urla: 'javascript:alert(1)', targeta: '_blank' } } }), undefined);
  assert.equal(blocked.href, '#/article/portal-exemplo');
  assert.equal(blocked.newTab, false);
  const rendered = modMjQuickLinksHierarchy.render({
    settings: settings(), categories: CATEGORIES,
    articles: [article({ id: 10, alias: 'x', title: 'X', attribsJson: { urls: { urla: 'javascript:alert(1)' } } })]
  });
  assert.ok(!rendered.includes('javascript:'));

  // 7. newTab rendering: target=_blank + noopener.
  const external = modMjQuickLinksHierarchy.render({
    settings: settings(), categories: CATEGORIES,
    articles: [article({ id: 10, alias: 'x', title: 'X', attribsJson: { urls: { urla: 'https://exemplo.invalid/x', targeta: '_blank' } } })]
  });
  assert.match(external, /target="_blank" rel="noopener noreferrer"/);

  // 8. Título com <script> escapa (nó e link).
  const escaped = modMjQuickLinksHierarchy.render({
    settings: settings(), categories: [{ id: 1, title: 'Cat <script>x</script>', alias: 'institucional', parentId: null, count: 0 }],
    articles: [article({ id: 10, alias: 'x', title: '<script>alert(1)</script>', categoryId: 1 })]
  });
  assert.ok(!escaped.includes('<script>'));
  assert.match(escaped, /&lt;script&gt;/);

  // 9. Estado vazio ⇒ '': sem categoria, sem artigos, artigos não publicados, nó sem links.
  assert.equal(modMjQuickLinksHierarchy.render({ settings: settings({ categoryAlias: '' }), categories: CATEGORIES, articles: [article()] }), '');
  assert.equal(modMjQuickLinksHierarchy.render({ settings: settings(), categories: CATEGORIES, articles: [] }), '');
  assert.equal(modMjQuickLinksHierarchy.render({ settings: settings(), categories: [], articles: [article()] }), '');
  const categoryWithoutArticles = [{ id: 9, title: 'Sem artigos', alias: 'sistemas', parentId: 1, count: 0 }];
  assert.equal(modMjQuickLinksHierarchy.render({ settings: settings(), categories: [{ id: 1, title: 'Raiz', alias: 'institucional', parentId: null, count: 0 }, ...categoryWithoutArticles], articles: [] }), '', 'nó sem artigos nem descendentes é descartado');
  const future = modMjQuickLinksHierarchy.render({
    settings: settings(), categories: CATEGORIES,
    articles: [article({ id: 10, alias: 'f', title: 'F', publishUp: '2999-01-01T00:00:00Z' })]
  });
  assert.equal(future, '', 'não publicado sai da árvore');

  // 10. Ordenação de artigos: ordering vence; senão título/publishUp.
  const ordered = buildTree({ settings: settings(), categories: CATEGORIES, articles: [
    article({ id: 10, alias: 'b', title: 'B', categoryId: 2, ordering: 1 }),
    article({ id: 11, alias: 'a', title: 'A', categoryId: 2, ordering: 2 })
  ] });
  const nodeLinks = ordered.nodes.find((node) => node.title === 'Sistemas').links.map((link) => link.title);
  assert.deepEqual(nodeLinks, ['B', 'A'], 'ordering asc vence');

  // 10b. Nós ordenados por título pt-BR (inventário; desempate do original por Title).
  const shuffledCategories = [
    { id: 2, title: 'Sistemas', alias: 'sistemas', parentId: 1, count: 0 },
    { id: 3, title: 'RH', alias: 'rh', parentId: 1, count: 0 },
    { id: 5, title: 'Zelar', alias: 'zelar', parentId: 1, count: 0 },
    { id: 4, title: 'Folha', alias: 'folha', parentId: 3, count: 0 },
    { id: 6, title: 'Acesso', alias: 'acesso', parentId: 1, count: 0 }
  ];
  const sortedTree = buildTree({
    settings: settings(),
    categories: [{ id: 1, title: 'Links institucionais', alias: 'institucional', parentId: null, count: 0 }, ...shuffledCategories],
    articles: [
      article({ id: 40, alias: 'l-sis', title: 'LS', categoryId: 2 }),
      article({ id: 41, alias: 'l-rh', title: 'LR', categoryId: 3 }),
      article({ id: 42, alias: 'l-zel', title: 'LZ', categoryId: 5 }),
      article({ id: 43, alias: 'l-fol', title: 'LF', categoryId: 4 }),
      article({ id: 44, alias: 'l-ace', title: 'LA', categoryId: 6 })
    ]
  });
  assert.deepEqual(sortedTree.nodes.map((node) => node.title), ['Acesso', 'RH', 'Sistemas', 'Zelar'], 'nós raiz por título pt-BR');
  assert.deepEqual(sortedTree.nodes.find((node) => node.title === 'RH').nodes.map((child) => child.title), ['Folha'], 'subnós também ordenados');
  const byTitle = buildTree({ settings: settings(), categories: CATEGORIES, articles: [article({ id: 12, alias: 'z', title: 'Z', categoryId: 2 }), article({ id: 13, alias: 'a', title: 'A', categoryId: 2 })] });
  assert.deepEqual(byTitle.nodes.find((node) => node.title === 'Sistemas').links.map((link) => link.title), ['A', 'Z']);
  const byDate = buildTree({ settings: settings({ orderBy: 'publishUp' }), categories: CATEGORIES, articles: [article({ id: 14, alias: 'novo', title: 'Novo', categoryId: 2, publishUp: '2026-06-01T00:00:00Z' }), article({ id: 15, alias: 'velho', title: 'Velho', categoryId: 2, publishUp: '2026-01-01T00:00:00Z' })] });
  assert.deepEqual(byDate.nodes.find((node) => node.title === 'Sistemas').links.map((link) => link.title), ['Novo', 'Velho'], 'publishUp decrescente');

  // 11. bind: botões abrem/fecham <details>; limpeza remove listeners.
  const details = [];
  for (let index = 0; index < 3; index += 1) details.push({ open: false });
  const button = {
    _listeners: {}, _action: 'expand',
    getAttribute() { return this._action; },
    addEventListener(type, handler) { this._listeners[type] = handler; },
    removeEventListener(type) { delete this._listeners[type]; }
  };
  const root = {
    querySelectorAll(selector) {
      if (selector.includes('[data-mj-module')) return [root];
      if (selector.includes('[data-mj-hierarchy-action')) return [button];
      if (selector === 'details') return details;
      return [];
    }
  };
  const cleanup = bindQuickLinksHierarchy(root, {});
  assert.equal(typeof cleanup, 'function');
  button._listeners.click({ target: button });
  assert.ok(details.every((detail) => detail.open === true), 'Expandir tudo abre todos');
  button._action = 'collapse';
  button._listeners.click({ target: button });
  assert.ok(details.every((detail) => detail.open === false), 'Recolher tudo fecha todos');
  cleanup();
  assert.equal(button._listeners.click, undefined, 'limpeza remove listeners');

  // 12. bind sem DOM devolve noop.
  assert.equal(typeof bindQuickLinksHierarchy(null, {}), 'function');

  // 13. CSS: sem url(/@import/!important; seletores começam pela raiz.
  const css = readFileSync(resolve(repoRoot, 'extensions/exemplos-spfx/media/mod_mj_quick_links_hierarchy/css/quick-links-hierarchy.css'), 'utf8');
  assert.ok(!css.includes('url(') && !css.includes('@import') && !css.includes('!important'));
  for (const line of css.split('\n')) {
    const match = /^([^@}]+)\{\s*$/.exec(line.trim());
    if (match) assert.ok(match[1].startsWith('.mod-mj-quick-links-hierarchy'), `seletor fora da raiz: ${match[1]}`);
  }

  // 13b. "Somente último nível" (radio 1/0, padrão 0) numa árvore de 3 níveis:
  // raiz (1) > Sistemas (2, intermediária) > SIG via nó próprio; RH folha.
  const DEEP_CATEGORIES = [
    { id: 1, title: 'Links institucionais', alias: 'institucional', parentId: null, count: 0 },
    { id: 2, title: 'Sistemas', alias: 'sistemas', parentId: 1, count: 0 },
    { id: 3, title: 'SIG', alias: 'sig', parentId: 2, count: 0 },
    { id: 4, title: 'RH', alias: 'rh', parentId: 1, count: 0 }
  ];
  const DEEP_ARTICLES = [
    article({ id: 20, alias: 'portal-intermediaria', title: 'Portal da intermediária', categoryId: 2 }),
    article({ id: 21, alias: 'sig-web', title: 'SIG Web', categoryId: 3 }),
    article({ id: 22, alias: 'folha', title: 'Folha', categoryId: 4 }),
    article({ id: 23, alias: 'artigo-raiz', title: 'Artigo da raiz', categoryId: 1 })
  ];
  assert.equal(modMjQuickLinksHierarchy.settings.leavesOnly, false, 'somente último nível desligado por padrão');
  const deep = buildTree({ settings: settings({ showCount: '1' }), categories: DEEP_CATEGORIES, articles: DEEP_ARTICLES });
  assert.deepEqual(deep.nodes.find((node) => node.title === 'Sistemas').links.map((link) => link.title), ['Portal da intermediária'], 'sem leavesOnly mostra artigos da intermediária');
  assert.match(modMjQuickLinksHierarchy.render({ settings: settings(), categories: DEEP_CATEGORIES, articles: DEEP_ARTICLES }), /Portal da intermediária/);

  const leaves = buildTree({ settings: settings({ showCount: '1', leavesOnly: '1' }), categories: DEEP_CATEGORIES, articles: DEEP_ARTICLES });
  const sistemasNode = leaves.nodes.find((node) => node.title === 'Sistemas');
  assert.equal(sistemasNode.links.length, 0, 'artigos da intermediária não aparecem');
  assert.equal(sistemasNode.nodes.length, 1, 'estrutura de navegação até a folha continua');
  assert.equal(sistemasNode.nodes[0].leaf, true, 'SIG é folha');
  assert.deepEqual(sistemasNode.nodes[0].links.map((link) => link.title), ['SIG Web'], 'artigos da folha aparecem');
  assert.equal(leaves.rootLinks.length, 0, 'artigos da categoria raiz (não folha) também não aparecem');
  assert.equal(leaves.root.count, 2, 'contagem considera apenas as folhas (SIG Web + Folha)');
  const leavesHtml = modMjQuickLinksHierarchy.render({ settings: settings({ leavesOnly: '1', showCount: '1' }), categories: DEEP_CATEGORIES, articles: DEEP_ARTICLES });
  assert.ok(!leavesHtml.includes('Portal da intermediária'), 'render esconde artigos da intermediária');
  assert.ok(!leavesHtml.includes('Artigo da raiz'), 'render esconde artigos da raiz');
  assert.match(leavesHtml, /SIG Web/, 'render mostra os artigos das folhas');
  assert.match(leavesHtml, /Sistemas/, 'render mantém a categoria intermediária resumida');
  assert.match(leavesHtml, /mod-mj-quick-links-hierarchy__count">2</, 'contagem da raiz conta só as folhas');
  const leavesBoolean = buildTree({ settings: settings({ leavesOnly: true }), categories: DEEP_CATEGORIES, articles: DEEP_ARTICLES });
  assert.equal(leavesBoolean.nodes.find((node) => node.title === 'Sistemas').links.length, 0, 'leavesOnly aceita booleano do host');

  // 13c. Raiz sem subcategorias é folha: com leavesOnly, os artigos dela aparecem.
  const rootIsLeaf = buildTree({ settings: settings({ leavesOnly: '1' }), categories: [CATEGORIES[0]], articles: [article({ id: 30, alias: 'unico', title: 'Único', categoryId: 1 })] });
  assert.deepEqual(rootIsLeaf.rootLinks.map((link) => link.title), ['Único'], 'raiz sem filhos conta como folha');

  // 13d. Cores dos botões: inline só quando preenchidas; inválidas caem no padrão.
  assert.deepEqual(resolveButtonTokens({}), [], 'sem cores ⇒ nenhum token inline');
  assert.deepEqual(resolveButtonTokens({
    buttonBackgroundColor: '#ff0000', buttonTextColor: '#00ff00',
    buttonHoverBackgroundColor: '#0000ff', buttonHoverTextColor: '#123456'
  }), [
    '--mod-toggle-bg: #ff0000', '--mod-toggle-fg: #00ff00',
    '--mod-toggle-hover-bg: #0000ff', '--mod-toggle-hover-fg: #123456'
  ], 'as 4 cores viram custom properties inline');
  const invalidTokens = resolveButtonTokens({
    buttonTextColor: '#abc', buttonHoverTextColor: '#abcd'
  });
  assert.deepEqual(invalidTokens, ['--mod-toggle-fg: #abc'], 'nenhum token em branco/inválido passa');
  assert.deepEqual(resolveButtonTokens({
    buttonBackgroundColor: '#ff0000', buttonTextColor: 'red',
    buttonHoverBackgroundColor: 'url(x)', buttonHoverTextColor: '#abcd'
  }), ['--mod-toggle-bg: #ff0000'], 'cor inválida não vira token');
  const colored = modMjQuickLinksHierarchy.render({
    settings: settings({ buttonBackgroundColor: '#ff0000', buttonHoverTextColor: '#123456' }),
    categories: DEEP_CATEGORIES, articles: DEEP_ARTICLES
  });
  const coloredStyle = (colored.match(/style="([^"]*)"/) ?? [])[1] ?? '';
  assert.equal(coloredStyle, '--mod-toggle-bg: #ff0000; --mod-toggle-hover-fg: #123456', 'tokens inline na raiz, só os preenchidos');
  const plainHtml = modMjQuickLinksHierarchy.render({ settings: settings(), categories: DEEP_CATEGORIES, articles: DEEP_ARTICLES });
  assert.ok(!/style="/.test(plainHtml), 'sem cores não emite style inline');

  // 13e. CSS dos botões lê as custom properties com padrão; sem declaração de
  // custom property no arquivo. Regra 2 do lote 4: as regras de botão são
  // prefixadas pela raiz (≥ 2 classes) para vencerem o template.
  assert.match(css, /\.mod-mj-quick-links-hierarchy \.mod-mj-quick-links-hierarchy__toggle \{[^}]*background-color: var\(--mod-toggle-bg, var\(--mj-surface, #ffffff\)\);/s, 'fundo do botão via --mod-toggle-bg');
  assert.match(css, /\.mod-mj-quick-links-hierarchy \.mod-mj-quick-links-hierarchy__toggle \{[^}]*color: var\(--mod-toggle-fg, var\(--mj-ink, #1f2933\)\);/s, 'texto do botão via --mod-toggle-fg');
  assert.match(css, /\.mod-mj-quick-links-hierarchy \.mod-mj-quick-links-hierarchy__toggle:hover \{[^}]*background-color: var\(--mod-toggle-hover-bg, var\(--mj-surface, #ffffff\)\);/s, 'fundo do hover via --mod-toggle-hover-bg');
  assert.match(css, /\.mod-mj-quick-links-hierarchy \.mod-mj-quick-links-hierarchy__toggle:hover \{[^}]*color: var\(--mod-toggle-hover-fg, var\(--mj-accent, #0b6e4f\)\);/s, 'texto do hover via --mod-toggle-hover-fg');
  assert.ok(!/^\s*--mod-|\{\s*--mod-|:\s*--mod-[\w-]+\s*;/m.test(css.replace(/var\([^)]*\)/g, '')), 'sem declaração de custom property no CSS');

  // 13f. Regra 2 do lote 4: nenhuma regra de botão com uma classe só (perderia
  // para `.camap-v3-template button`); as cores pintam toggles, cabeçalhos e
  // links dos artigos; hover e visual atual como padrão.
  const buttonRules = [
    '.mod-mj-quick-links-hierarchy__toggle',
    '.mod-mj-quick-links-hierarchy__toggle:hover',
    '.mod-mj-quick-links-hierarchy__header',
    '.mod-mj-quick-links-hierarchy__header:hover',
    '.mod-mj-quick-links-hierarchy__child-link',
    '.mod-mj-quick-links-hierarchy__child-link:hover'
  ];
  for (const selectorText of buttonRules) {
    assert.ok(css.includes(`.mod-mj-quick-links-hierarchy ${selectorText}`), `regra de botão ${selectorText} prefixada pela raiz (≥ 2 classes)`);
  }
  assert.match(css, /\.mod-mj-quick-links-hierarchy \.mod-mj-quick-links-hierarchy__header \{[^}]*background-color: var\(--mod-toggle-bg, rgba\(0, 0, 0, 0\.02\)\);/s, 'cabeçalho pinta o fundo com o padrão atual');
  assert.match(css, /\.mod-mj-quick-links-hierarchy \.mod-mj-quick-links-hierarchy__header \{[^}]*color: var\(--mod-toggle-fg, var\(--mj-ink, #1f2933\)\);/s, 'cabeçalho pinta o texto');
  assert.match(css, /\.mod-mj-quick-links-hierarchy__node-title \{[^}]*color: inherit;/s, 'título da categoria herda a cor de texto escolhida');
  assert.match(css, /\.mod-mj-quick-links-hierarchy \.mod-mj-quick-links-hierarchy__header:hover \{[^}]*background-color: var\(--mod-toggle-hover-bg, rgba\(0, 0, 0, 0\.05\)\);/s, 'hover do cabeçalho');
  assert.match(css, /\.mod-mj-quick-links-hierarchy \.mod-mj-quick-links-hierarchy__header:hover \{[^}]*color: var\(--mod-toggle-hover-fg, var\(--mj-ink, #1f2933\)\);/s, 'texto do hover do cabeçalho');
  assert.match(css, /\.mod-mj-quick-links-hierarchy \.mod-mj-quick-links-hierarchy__child-link \{[^}]*background-color: var\(--mod-toggle-bg, transparent\);/s, 'link do artigo pinta o fundo');
  assert.match(css, /\.mod-mj-quick-links-hierarchy \.mod-mj-quick-links-hierarchy__child-link \{[^}]*color: var\(--mod-toggle-fg, var\(--mj-ink, #1f2933\)\);/s, 'link do artigo pinta o texto');
  assert.match(css, /\.mod-mj-quick-links-hierarchy \.mod-mj-quick-links-hierarchy__child-link:hover \{[^}]*background-color: var\(--mod-toggle-hover-bg, rgba\(11, 110, 79, 0\.08\)\);/s, 'hover do link do artigo');
  assert.match(css, /\.mod-mj-quick-links-hierarchy \.mod-mj-quick-links-hierarchy__child-link:hover \{[^}]*color: var\(--mod-toggle-hover-fg, var\(--mj-accent, #0b6e4f\)\);/s, 'texto do hover do link');

  // 13g. Checkbox "Mostrar botões Expandir tudo/Recolher tudo"
  // (radio 1/0, padrão 1): desligado omite os botões e a toolbar; ligado
  // (padrão) mantém o markup de antes.
  assert.equal(modMjQuickLinksHierarchy.settings.showToggleButtons, true, 'parâmetro novo com padrão visível');
  assert.equal(byName.showToggleButtons, true, 'default do XML = settings');
  const withToggles = modMjQuickLinksHierarchy.render({ settings: settings(), categories: DEEP_CATEGORIES, articles: DEEP_ARTICLES });
  assert.match(withToggles, /data-mj-hierarchy-action="expand">Expandir tudo/, 'padrão mantém os toggles');
  assert.match(withToggles, /data-mj-hierarchy-action="collapse">Recolher tudo/);
  const withoutToggles = modMjQuickLinksHierarchy.render({ settings: settings({ showToggleButtons: '0' }), categories: DEEP_CATEGORIES, articles: DEEP_ARTICLES });
  assert.ok(!withoutToggles.includes('data-mj-hierarchy-action'), 'radio 0 omite os botões expandir/recolher');
  assert.ok(!withoutToggles.includes('mod-mj-quick-links-hierarchy__toolbar'), 'sem toggles nem contagem ⇒ toolbar sai');
  assert.match(withoutToggles, /data-mj-module="mod_mj_quick_links_hierarchy"/, 'resto do módulo permanece');
  assert.match(withoutToggles, /SIG Web/, 'links permanecem');
  const withoutTogglesBoolean = modMjQuickLinksHierarchy.render({ settings: settings({ showToggleButtons: false }), categories: DEEP_CATEGORIES, articles: DEEP_ARTICLES });
  assert.ok(!withoutTogglesBoolean.includes('data-mj-hierarchy-action'), 'booleano do host também omite');
  /* Com contagem ligada e toggles desligados, a toolbar segue com o contador. */
  const countOnly = modMjQuickLinksHierarchy.render({ settings: settings({ showToggleButtons: '0', showCount: '1' }), categories: DEEP_CATEGORIES, articles: DEEP_ARTICLES });
  assert.match(countOnly, /mod-mj-quick-links-hierarchy__toolbar/, 'contagem mantém a toolbar');
  assert.match(countOnly, /mod-mj-quick-links-hierarchy__count">2</, 'contador na toolbar');
  assert.ok(!countOnly.includes('data-mj-hierarchy-action'), 'sem botões de expandir/recolher');

  console.log('ok - mod_mj_quick_links_hierarchy (XML, defaults, árvore categorias/artigos, details recolhido, expandir/recolher no bind, Link A, javascript: bloqueada, escape, vazios, ordenação, somente último nível 3 níveis, cores inline + prioridade do template, checkbox dos toggles, CSS)');
}

if (process.argv[1] && process.argv[1].endsWith('mod_mj_quick_links_hierarchy.test.js')) {
  runModMjQuickLinksHierarchyTests();
}
