import { existsSync, statSync } from 'node:fs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { renderShell, bindShell, resolveTemplateParams, TEMPLATE_POSITIONS, TEMPLATE_METADATA, TEMPLATE_PARAM_DEFINITIONS, COMPONENT_POSITION } from '../src/templates/corporativo/index.js';
import { normalizeParamDefinitions } from '../src/libraries/minijoomla/application/declared-params.js';
import { checkModuleStandard } from '../scripts/padrao-modulos-check.mjs';
import { menuModule } from '../src/libraries/minijoomla/modules/registry.js';

const HERO_DEFAULT_IMAGE = new URL('../src/media/templates/site/corporativo/images/hero.jpg', import.meta.url).href;

const NATIVE_BUTTON_PROBE_MANIFEST = `<?xml version="1.0" encoding="utf-8"?>
<extension type="module" client="site" method="upgrade">
  <name>Sonda corporativo</name><version>1.0.0</version>
  <files><filename module="mod_corporativo_template">module.js</filename></files>
</extension>`;

function occurrences(html, value) {
  return html.split(value).length - 1;
}

function fakeElement(attributes = {}) {
  const classes = new Set();
  return {
    attributes: { ...attributes },
    focused: 0,
    classList: { toggle: (name, force) => { if (force ?? !classes.has(name)) classes.add(name); else classes.delete(name); }, contains: (name) => classes.has(name) },
    getAttribute(name) { return this.attributes[name] ?? null; },
    setAttribute(name, value) { this.attributes[name] = String(value); },
    removeAttribute(name) { delete this.attributes[name]; },
    focus() { this.focused += 1; },
    contains(node) { return node === this || node?.parent === this; }
  };
}

/* Objeto falso de DOM reaproveitado do teste do Cassiopeia (bindingFixture de
 * tests/cassiopeia-template.test.js), com os seletores trocados para o corporativo. */
function bindingFixture({ scrollY = 0, mobile = true } = {}) {
  const listeners = new Map();
  const windowListeners = new Map();
  const mediaListeners = new Map();
  const viewport = {
    matches: mobile,
    addEventListener: (type, listener) => mediaListeners.set(type, listener),
    removeEventListener: (type, listener) => { if (mediaListeners.get(type) === listener) mediaListeners.delete(type, listener); }
  };
  const toggler = fakeElement({ 'aria-expanded': 'false' });
  const collapse = fakeElement();
  const backTop = fakeElement();
  const firstLink = fakeElement();
  collapse.querySelector = () => firstLink;
  const view = {
    scrollY,
    matchMedia: (query) => { assert.equal(query, '(max-width: 767.98px)'); return viewport; },
    addEventListener: (type, listener) => windowListeners.set(type, listener),
    removeEventListener: (type, listener) => { if (windowListeners.get(type) === listener) windowListeners.delete(type); }
  };
  const shell = fakeElement();
  Object.assign(shell, {
    ownerDocument: { defaultView: view },
    matches: (selector) => selector === '[data-template="corporativo"]',
    contains: () => true,
    querySelector: (selector) => ({ '[data-corporativo-toggler]': toggler, '#corporativo-navbar-collapse': collapse, '#back-top': backTop })[selector],
    addEventListener: (type, listener) => listeners.set(type, listener),
    removeEventListener: (type, listener) => { if (listeners.get(type) === listener) listeners.delete(type, listener); }
  });
  return { shell, toggler, collapse, backTop, firstLink, view, viewport, listeners, windowListeners, mediaListeners };
}

export async function runTemplateCorporativoTests() {
  const expected = ['topbar', 'below-top', 'menu', 'search', 'banner', 'breadcrumbs', 'top-a', 'top-b', 'main-top', 'sidebar-left', 'sidebar-right', 'main-bottom', 'bottom-a', 'bottom-b', 'footer'];
  const menus = menuModule.render({ menus: [{ title: 'Início', path: '/' }], activePath: '/' });

  // Metadados: mesmas posições, aliases e componente da base.
  assert.deepEqual(TEMPLATE_POSITIONS, expected, 'corporativo: as 15 posições da base');
  assert.equal(COMPONENT_POSITION, 'component', 'corporativo: posição do componente');
  assert.equal(TEMPLATE_METADATA.key, 'corporativo', 'corporativo: chave do template');
  assert.equal(TEMPLATE_METADATA.name, 'Corporativo', 'corporativo: nome do template');
  assert.equal(TEMPLATE_METADATA.positions, TEMPLATE_POSITIONS, 'corporativo: posições no metadado');
  assert.deepEqual(TEMPLATE_METADATA.aliases, { content: 'main-top', sidebar: 'sidebar-right' }, 'corporativo: aliases da base');
  assert.equal(TEMPLATE_METADATA.params, TEMPLATE_PARAM_DEFINITIONS, 'corporativo: parâmetros no metadado');
  assert.deepEqual(TEMPLATE_PARAM_DEFINITIONS.map((definition) => definition.name),
    ['brand', 'logoFile', 'siteTitle', 'siteDescription', 'heroShow', 'heroImage', 'heroHeight', 'heroTitle', 'heroText', 'heroButtonText', 'heroButtonLink', 'footerText', 'fluidContainer', 'stickyHeader', 'backTop'],
    'corporativo: ordem dos parâmetros, sem colorName e sem useFontScheme');

  /* 7. Parâmetros declarativos normalizáveis e tolerância a JSON quebrado. */
  assert.doesNotThrow(() => normalizeParamDefinitions(TEMPLATE_PARAM_DEFINITIONS), 'corporativo: normalizeParamDefinitions aceita as definições');
  const defaults = resolveTemplateParams();
  assert.deepEqual({ ...defaults }, {
    brand: 'title', logoFile: '', siteTitle: '', siteDescription: '',
    heroShow: 'all', heroImage: '', heroHeight: 'large',
    heroTitle: 'Transformando desafios em resultados', heroText: '',
    heroButtonText: 'Saiba mais', heroButtonLink: '',
    footerText: '', fluidContainer: false, stickyHeader: false, backTop: true
  }, 'corporativo: valores padrão');
  const warnCalls = [];
  const badJsonParams = resolveTemplateParams({ templateParams: '{' }, { warn: (...args) => warnCalls.push(args) });
  assert.deepEqual({ ...badJsonParams }, { ...defaults }, 'corporativo: JSON quebrado devolve os padrões');
  assert.equal(warnCalls.length, 1, 'corporativo: JSON quebrado chama warn uma vez');
  assert.equal(warnCalls[0][0], 'MINIJOOMLA: parâmetros de estilo do template Corporativo inválidos; padrões aplicados.');
  assert.deepEqual(warnCalls[0][1], [{ field: 'templateParams', reason: 'malformed-json' }], 'corporativo: aviso sanitizado (campo e motivo, nunca o valor)');
  const invalidWarnCalls = [];
  resolveTemplateParams({ templateParams: { heroShow: 'talvez', heroHeight: 'gigante' } }, { warn: (...args) => invalidWarnCalls.push(args) });
  assert.equal(invalidWarnCalls.length, 1, 'corporativo: opção inválida gera aviso');
  assert.deepEqual(invalidWarnCalls[0][1].map(({ field, reason }) => `${field}:${reason}`).sort(),
    ['heroHeight:invalid-option', 'heroShow:invalid-option'], 'corporativo: opções inválidas caem no padrão com aviso');
  assert.doesNotMatch(JSON.stringify(invalidWarnCalls), /talvez|gigante/, 'corporativo: o aviso não expõe o valor recebido');

  /* 1. Escopo full com as 15 posições preenchidas. */
  const modules = Object.fromEntries(expected.map((position) => [position, `<p>slot:${position}</p>`]));
  const html = renderShell({
    config: { siteName: '<Portal & equipe>', siteDescription: '<Descrição>' },
    menus, breadcrumbs: '<nav>x</nav>', content: '<article><h1>Artigo</h1></article>', modules
  });
  assert.match(html, /data-template="corporativo"/, 'corporativo: data-template na raiz');
  assert.match(html, /data-hero-height="large"/, 'corporativo: data-hero-height com o padrão');
  for (const position of expected) {
    assert.equal(occurrences(html, `data-mj-position="${position}"`), 1, `corporativo: posição ${position} presente com data-mj-position`);
  }
  assert.equal(occurrences(html, 'id="main-content"'), 1, 'corporativo: #main-content presente');
  assert.match(html, /class="skip-link" href="#main-content" data-shell-anchor="main-content">Pular para o conteúdo/, 'corporativo: link "Pular para o conteúdo"');

  /* 2. componentVisible:false → <main ... data-template-modules-only>. */
  const modulesOnly = renderShell({ content: '<p>componente-oculto</p>', modules, componentVisible: false });
  assert.match(modulesOnly, /<main class="site-grid" id="main-content"[^>]*data-template-modules-only/, 'corporativo: página só com módulos marca data-template-modules-only');
  assert.doesNotMatch(modulesOnly, /componente-oculto/, 'corporativo: o componente não vaza na página de módulos');

  /* 3. Banner de destaque. */
  const heroDefault = renderShell({ content: '<p>c</p>' });
  assert.match(heroDefault, /<section class="corp-hero container-banner full-width" data-template-hero aria-label="Destaque"/, 'corporativo: seção hero com data-template-hero');
  assert.ok(heroDefault.includes(`url(&quot;${HERO_DEFAULT_IMAGE}&quot;)`), 'corporativo: imagem padrão do hero');
  assert.ok(heroDefault.includes('<p class="corp-hero__title">Transformando desafios em resultados</p>'), 'corporativo: título padrão do hero');
  const heroNone = renderShell({ config: { templateParams: { heroShow: 'none' } }, content: '<p>c</p>' });
  assert.doesNotMatch(heroNone, /data-template-hero/, 'corporativo: heroShow none oculta o banner próprio');
  const heroModule = renderShell({ modules: { banner: '<p>slot:banner</p>' }, content: '<p>c</p>' });
  assert.equal(occurrences(heroModule, 'data-mj-position="banner"'), 1, 'corporativo: módulo em banner renderiza a região banner');
  assert.doesNotMatch(heroModule, /data-template-hero/, 'corporativo: com módulo em banner não há hero próprio');
  const heroNoButton = renderShell({ content: '<p>c</p>' });
  assert.doesNotMatch(heroNoButton, /corp-hero__button/, 'corporativo: sem heroButtonLink não há botão do hero');
  const heroEscaped = renderShell({ config: { templateParams: { heroTitle: '<img src=x onerror=alert(1)>' } }, content: '<p>c</p>' });
  assert.doesNotMatch(heroEscaped, /<img src=x/, 'corporativo: heroTitle malicioso sai escapado');
  assert.ok(heroEscaped.includes('&lt;img src=x onerror=alert(1)&gt;'), 'corporativo: heroTitle escapado visível no HTML');
  const heroUnsafeWarns = [];
  const heroUnsafeParams = resolveTemplateParams({ templateParams: { heroImage: 'javascript:alert(1)' } }, { warn: (...args) => heroUnsafeWarns.push(args) });
  const originalWarn = console.warn;
  console.warn = () => {};
  let heroUnsafe;
  try {
    heroUnsafe = renderShell({ config: { siteName: 'X', templateParams: { heroImage: 'javascript:alert(1)' } }, content: '<p>c</p>' });
  } finally { console.warn = originalWarn; }
  assert.match(heroUnsafe, /data-template-hero/, 'corporativo: hero com URL insegura cai na imagem padrão');
  assert.ok(heroUnsafe.includes(`url(&quot;${HERO_DEFAULT_IMAGE}&quot;)`), 'corporativo: heroImage insegura usa a imagem padrão do tema');
  assert.equal(heroUnsafeParams.heroImage, '', 'corporativo: heroImage insegura cai no vazio (imagem padrão)');
  assert.equal(heroUnsafeWarns.length, 1, 'corporativo: heroImage insegura gera um aviso');
  assert.doesNotMatch(JSON.stringify(heroUnsafeWarns), /javascript|alert/, 'corporativo: aviso da heroImage não expõe o valor');
  assert.deepEqual(heroUnsafeWarns[0][1], [{ field: 'heroImage', reason: 'unsafe-url' }], 'corporativo: aviso sanitizado com campo e motivo');
  const heroEncoded = renderShell({ config: { templateParams: { heroImage: '/img(1).jpg' } }, content: '<p>c</p>' });
  assert.ok(heroEncoded.includes('%281%29'), 'corporativo: parêntese do heroImage sai codificado');
  const heroEncodedQuote = renderShell({ config: { templateParams: { heroImage: '/img"1.jpg' } }, content: '<p>c</p>' });
  assert.ok(heroEncodedQuote.includes('/img%221.jpg'), 'corporativo: aspa do heroImage sai codificada em %22');

  /* 4. Escopo header: só o cabeçalho. */
  const headerScope = renderShell({ scope: 'header', config: { siteName: 'Portal' }, menus, modules: { search: '<p>s</p>' } });
  assert.match(headerScope, /id="site-top"/, 'corporativo: escopo header contém o cabeçalho');
  assert.doesNotMatch(headerScope, /data-template-hero|<main|<footer/, 'corporativo: escopo header sem banner, main e rodapé');

  /* 5. Escopo footer: contém o crédito e não contém site-top. */
  const footerScope = renderShell({ scope: 'footer',modules: { footer: '<p>slot:footer</p>' } });
  assert.match(footerScope, /data-template-credit/, 'corporativo: escopo footer contém o crédito');
  assert.doesNotMatch(footerScope, /site-top/, 'corporativo: escopo footer sem o cabeçalho');
  assert.match(footerScope, /corp-footer__widgets/, 'corporativo: escopo footer com módulo renderiza os widgets');

  /* 6. Crédito: exatamente 1 no escopo full, com link e rel. */
  assert.equal(occurrences(html, 'data-template-credit'), 1, 'corporativo: exatamente um crédito no escopo full');
  assert.match(html, /<p class="corporativo-credit" data-template-credit>Designed With <a href="https:\/\/templatetoaster.com" target="_blank" rel="noopener noreferrer">TemplateToaster<\/a><\/p>/, 'corporativo: crédito com link templatetoaster e rel noopener noreferrer');
  assert.equal(occurrences(footerScope, 'data-template-credit'), 1, 'corporativo: exatamente um crédito no escopo footer');

  /* Rodapé: cópia com footerText ou nome do site, widgets só com módulo. */
  assert.match(html, /<p class="corp-footer__copy">© &lt;Portal &amp; equipe&gt;<\/p>/, 'corporativo: cópia usa o nome do site escapado');
  assert.match(html, /<div class="corp-footer__widgets"><div class="grid-child"><p>slot:footer<\/p><\/div><\/div>/, 'corporativo: widgets do rodapé com os módulos do footer');
  const footerEmpty = renderShell({ content: '<p>c</p>' });
  assert.doesNotMatch(footerEmpty, /corp-footer__widgets/, 'corporativo: sem módulo em footer não há widgets');
  assert.match(footerEmpty, /corp-footer__bottom/, 'corporativo: barra inferior sempre presente');
  const footerCustom = renderShell({ config: { siteName: 'Portal', templateParams: { footerText: '<b>Feito por</b> Núcleo é < Portal >' } }, content: '<p>c</p>' });
  assert.match(footerCustom, /<p class="corp-footer__copy">© &lt;b&gt;Feito por&lt;\/b&gt; Núcleo é &lt; Portal &gt;<\/p>/, 'corporativo: footerText escapado no rodapé');

  /* 8. bindShell com o objeto falso de DOM do teste do Cassiopeia. */
  const fixture = bindingFixture();
  bindShell(fixture.shell);
  assert.equal(fixture.shell.getAttribute('data-corporativo-js'), '', 'corporativo: bindShell marca o shell como scriptado');
  assert.equal(fixture.toggler.getAttribute('aria-expanded'), 'false', 'corporativo: menu começa fechado no celular');
  const clickToggler = () => fixture.listeners.get('click')({ target: { closest: (selector) => selector === '[data-corporativo-toggler]' ? fixture.toggler : null }, button: 0, preventDefault() {} });
  clickToggler();
  assert.equal(fixture.toggler.getAttribute('aria-expanded'), 'true', 'corporativo: clique no botão do menu expande');
  clickToggler();
  assert.equal(fixture.toggler.getAttribute('aria-expanded'), 'false', 'corporativo: segundo clique recolhe');
  const release = bindShell(fixture.shell);
  release();
  assert.equal(fixture.listeners.size, 0, 'corporativo: a limpeza remove os ouvintes do shell');
  assert.equal(fixture.windowListeners.size, 0, 'corporativo: a limpeza remove os ouvintes da janela');
  assert.equal(fixture.mediaListeners.size, 0, 'corporativo: a limpeza remove os ouvintes da media query');
  assert.equal(fixture.shell.getAttribute('data-corporativo-js'), null, 'corporativo: a limpeza remove a marca data-corporativo-js');

  /* 9. CSS: escopo, sem rede e verificador do padrão de módulos. */
  const css = await readFile(new URL('../src/media/templates/site/corporativo/css/template.css', import.meta.url), 'utf8');
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, '');
  let unscoped = 0;
  for (const block of rules.split('}')) {
    const selectors = block.split('{')[0].trim();
    if (!selectors || selectors.startsWith('@') || /^(from|to|\d+%)$/.test(selectors)) continue;
    const last = selectors.split('\n').pop().trim();
    if (last.startsWith('@')) continue;
    for (const selector of selectors.replace(/^@media[^{]*/, '').split(/,(?![^(]*\))/)) {
      const trimmed = selector.trim();
      if (!trimmed || trimmed.startsWith('@')) continue;
      if (!/^\.corporativo-template\b/.test(trimmed)) { unscoped += 1; }
    }
  }
  assert.equal(unscoped, 0, 'corporativo: todo seletor de regra começa por .corporativo-template, inclusive dentro de @media');
  assert.doesNotMatch(css, /@import/, 'corporativo: CSS sem @import');
  /* O único http permitido é o identificador de namespace dos ícones SVG embutidos (não é acesso à rede). */
  assert.doesNotMatch(css.replaceAll('http://www.w3.org/2000/svg', ''), /http:|https:/, 'corporativo: CSS sem http: e https: (fora o namespace SVG)');
  /* Texto apagado no painel omite o título do banner. */
  assert.doesNotMatch(renderShell({ config: { siteName: 'S', templateParams: { heroTitle: '' } } }), /corp-hero__title/, 'corporativo: heroTitle vazio omite o título');
  /* Sem a closure de parsers (filho standalone do runner) a auditoria de botões não roda
   * e a suíte NÃO aprova essa parte — mesmo critério de tests/padrao-modulos-nativos.test.js. */
  const parserDir = fileURLToPath(new URL('../tmp/step2/camap-source', import.meta.url));
  if (!(existsSync(parserDir) && statSync(parserDir).isDirectory())) {
    console.log('INCOMPLETO - auditoria de botões do template corporativo não executada (checkout sem a closure de parsers)');
  } else {
    const audit = await checkModuleStandard({ manifestXml: NATIVE_BUTTON_PROBE_MANIFEST, cssFiles: [{ name: 'corporativo-template.css', text: css }], kind: 'template' });
    assert.deepEqual(audit.violations, [], 'corporativo: checkModuleStandard kind template devolve []');
  }

  console.log('ok - corporativo: posições, hero, escopos, crédito, parâmetros, bindShell e CSS do template Corporativo aprovados');
}

if (process.argv[1] && pathToFileURL(process.argv[1] ?? '').href === import.meta.url) {
  runTemplateCorporativoTests().catch((error) => { console.error(error); process.exitCode = 1; });
}
