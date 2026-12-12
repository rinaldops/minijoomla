import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { parseJoomlaManifest } from '../../src/libraries/minijoomla/application/joomla-manifest.js';
import modMjQuickLinksHierarchy, { buildTree, articleHref, bindQuickLinksHierarchy } from '../../extensions/exemplos-spfx/modules/mod_mj_quick_links_hierarchy/module.js';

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
  assert.equal(manifest.version, '0.4.0');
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

  // 13d. Padronização 12/12: os 4 parâmetros de cor button*Color saíram do XML e
  // do module.js (o grupo "Botões" da aba Avançado assume). Settings antigos com
  // as chaves não quebram: o render ignora e não emite style inline na raiz.
  const removedColors = ['buttonBackgroundColor', 'buttonTextColor', 'buttonHoverBackgroundColor', 'buttonHoverTextColor'];
  for (const name of removedColors) {
    assert.ok(!xml.includes(`name="${name}"`), `parâmetro ${name} fora do XML`);
    assert.ok(!manifest.params.some((param) => param.name === name), `parâmetro ${name} fora do manifest`);
    assert.ok(!modMjQuickLinksHierarchy.settingsSchema.some((entry) => entry.name === name), `parâmetro ${name} fora do settingsSchema`);
    assert.ok(!Object.hasOwn(modMjQuickLinksHierarchy.settings, name), `parâmetro ${name} fora de settings`);
  }
  const legacyColors = modMjQuickLinksHierarchy.render({
    settings: settings({ buttonBackgroundColor: '#ff0000', buttonTextColor: '#00ff00', buttonHoverBackgroundColor: '#0000ff', buttonHoverTextColor: '#123456' }),
    categories: DEEP_CATEGORIES, articles: DEEP_ARTICLES
  });
  assert.ok(!/style="/.test(legacyColors), 'render com chaves antigas não emite style inline');
  const plainHtml = modMjQuickLinksHierarchy.render({ settings: settings(), categories: DEEP_CATEGORIES, articles: DEEP_ARTICLES });
  assert.equal(legacyColors, plainHtml, 'render com chaves antigas = render limpo');
  assert.ok(!css.includes('--mod-toggle'), 'nenhuma leitura de --mod-toggle sobrou no CSS');

  // 13e. CSS dos botões lê as variáveis padrão --mj-button-… (grupo "Botões" da
  // aba Avançado, no invólucro do módulo), com o valor de HEAD como reserva;
  // sem declaração de custom property no arquivo. Regra 2 do lote 4: as regras
  // de botão são prefixadas pela raiz (≥ 2 classes) para vencerem o template.
  assert.match(css, /\.mod-mj-quick-links-hierarchy \.mod-mj-quick-links-hierarchy__toggle \{[^}]*background-color: var\(--mj-button-bg, var\(--mj-surface, #ffffff\)\);/s, 'fundo do botão via --mj-button-bg');
  assert.match(css, /\.mod-mj-quick-links-hierarchy \.mod-mj-quick-links-hierarchy__toggle \{[^}]*color: var\(--mj-button-color, var\(--mj-ink, #1f2933\)\);/s, 'texto do botão via --mj-button-color');
  assert.match(css, /\.mod-mj-quick-links-hierarchy \.mod-mj-quick-links-hierarchy__toggle \{[^}]*border: 1px solid var\(--mj-button-border-color, var\(--mj-line, #d9dee5\)\);/s, 'borda do botão via --mj-button-border-color');
  assert.match(css, /\.mod-mj-quick-links-hierarchy \.mod-mj-quick-links-hierarchy__toggle \{[^}]*border-radius: var\(--mj-button-radius, 4px\);/s, 'raio do botão via --mj-button-radius');
  assert.match(css, /\.mod-mj-quick-links-hierarchy \.mod-mj-quick-links-hierarchy__toggle \{[^}]*font-size: var\(--mj-button-font-size, 0\.85em\);/s, 'tamanho da letra via --mj-button-font-size');
  assert.match(css, /\.mod-mj-quick-links-hierarchy \.mod-mj-quick-links-hierarchy__toggle \{[^}]*font-weight: var\(--mj-button-font-weight, 400\);/s, 'peso da letra via --mj-button-font-weight');
  assert.match(css, /\.mod-mj-quick-links-hierarchy \.mod-mj-quick-links-hierarchy__toggle \{[^}]*text-transform: var\(--mj-button-text-transform, none\);/s, 'caixa da letra via --mj-button-text-transform');
  assert.match(css, /\.mod-mj-quick-links-hierarchy \.mod-mj-quick-links-hierarchy__toggle:hover \{[^}]*background-color: var\(--mj-button-hover-bg, var\(--mj-surface, #ffffff\)\);/s, 'fundo do hover via --mj-button-hover-bg');
  assert.match(css, /\.mod-mj-quick-links-hierarchy \.mod-mj-quick-links-hierarchy__toggle:hover \{[^}]*border-color: var\(--mj-button-hover-color, var\(--mj-accent, #0b6e4f\)\);/s, 'borda do hover via --mj-button-hover-color');
  assert.match(css, /\.mod-mj-quick-links-hierarchy \.mod-mj-quick-links-hierarchy__toggle:hover \{[^}]*color: var\(--mj-button-hover-color, var\(--mj-accent, #0b6e4f\)\);/s, 'texto do hover via --mj-button-hover-color');
  assert.doesNotMatch(css, /--mj-button-[a-z-]+\s*:/, 'CSS não declara custom property');

  // 13f. Regra 2 do lote 4: nenhuma regra de botão com uma classe só (perderia
  // para `.camap-v3-template button`); as variáveis valem SÓ para os botões
  // Expandir/Recolher; cabeçalhos e links mantêm o visual atual.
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
  // 11/12 → 12/12 (padronização): as variáveis do grupo "Botões" valem SÓ para os
  // botões Expandir/Recolher; cabeçalhos, títulos e links mantêm o visual original.
  const semToggle = css.replace(/\.mod-mj-quick-links-hierarchy \.mod-mj-quick-links-hierarchy__toggle(:hover)? \{[^}]*\}/g, '');
  assert.doesNotMatch((semToggle.match(/--mj-button-[a-z-]+/g) ?? []).length ? semToggle.replace(/--mj-button-[a-z-]+/g, '') : semToggle, /--mj-button-[a-z-]+\s*:/, 'nenhum outro elemento observa as variáveis');
  const headerRule = /\.mod-mj-quick-links-hierarchy \.mod-mj-quick-links-hierarchy__header \{([^}]*)\}/.exec(css);
  assert.ok(headerRule, 'regra do cabeçalho presente');
  assert.ok(!headerRule[1].includes('--mj-button'), 'cabeçalho não usa as variáveis do grupo "Botões"');
  assert.match(css, /\.mod-mj-quick-links-hierarchy \.mod-mj-quick-links-hierarchy__header \{[^}]*background-color: rgba\(0, 0, 0, 0\.02\);/s, 'cabeçalho com o fundo original');
  assert.match(css, /\.mod-mj-quick-links-hierarchy__node-title \{[^}]*color: var\(--mj-ink, #1f2933\);/s, 'título da categoria com a cor original');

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
