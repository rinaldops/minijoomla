import { fileURLToPath } from 'node:url';
import { existsSync, statSync } from 'node:fs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { renderShell, bindShell, resolveTemplateParams, TEMPLATE_POSITIONS, TEMPLATE_METADATA, TEMPLATE_PARAM_DEFINITIONS, COMPONENT_POSITION } from '../src/templates/criativo/index.js';
import { normalizeParamDefinitions } from '../src/libraries/minijoomla/application/declared-params.js';
import { menuModule } from '../src/libraries/minijoomla/modules/registry.js';
import { breadcrumbsModule } from '../src/modules/mod_breadcrumbs/mod_breadcrumbs.js';
import { checkModuleStandard } from '../scripts/padrao-modulos-check.mjs';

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

function bindingFixture({ scrollY = 0, mobile = true } = {}) {
  const listeners = new Map();
  const windowListeners = new Map();
  const mediaListeners = new Map();
  const viewport = {
    matches: mobile,
    addEventListener: (type, listener) => mediaListeners.set(type, listener),
    removeEventListener: (type, listener) => { if (mediaListeners.get(type) === listener) mediaListeners.delete(type); }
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
    matches: (selector) => selector === '[data-template="criativo"]',
    contains: () => true,
    querySelector: (selector) => ({ '[data-criativo-toggler]': toggler, '#criativo-navbar-collapse': collapse, '#back-top': backTop })[selector],
    addEventListener: (type, listener) => listeners.set(type, listener),
    removeEventListener: (type, listener) => { if (listeners.get(type) === listener) listeners.delete(type); }
  });
  return { shell, toggler, collapse, backTop, firstLink, view, viewport, listeners, windowListeners, mediaListeners };
}

function occurrences(html, value) {
  return html.split(value).length - 1;
}

export async function runTemplateCriativoTests() {
  const expected = ['topbar', 'below-top', 'menu', 'search', 'banner', 'breadcrumbs', 'top-a', 'top-b', 'main-top', 'sidebar-left', 'sidebar-right', 'main-bottom', 'bottom-a', 'bottom-b', 'footer'];
  const heroImage = '/media/templates/site/criativo/images/hero.jpg';

  /* 1. Escopo full com as 15 posições. */
  assert.deepEqual(TEMPLATE_POSITIONS, expected);
  assert.equal(COMPONENT_POSITION, 'component');
  assert.equal(TEMPLATE_METADATA.key, 'criativo');
  assert.equal(TEMPLATE_METADATA.name, 'Criativo');
  assert.equal(TEMPLATE_METADATA.positions, TEMPLATE_POSITIONS);
  assert.deepEqual(TEMPLATE_METADATA.aliases, { content: 'main-top', sidebar: 'sidebar-right' });
  assert.ok(Object.isFrozen(TEMPLATE_POSITIONS));
  assert.ok(Object.isFrozen(TEMPLATE_METADATA));
  const menus = menuModule.render({ menus: [{ title: 'Início', path: '/' }], activePath: '/' });
  const breadcrumbs = breadcrumbsModule.render({ items: ['Início', 'Artigo'] });
  const modules = Object.fromEntries(expected.map((position) => [position, `<p>slot:${position}</p>`]));
  const html = renderShell({
    config: { siteName: '<Portal & equipe>', siteDescription: '<Descrição>' },
    menus, breadcrumbs, content: '<article><h1>Artigo</h1></article>', modules
  });
  assert.match(html, /class="criativo-template site wrapper-static has-sidebar-left has-sidebar-right"/);
  assert.match(html, /data-template="criativo"/);
  assert.match(html, /data-hero-height="large"/);
  assert.doesNotMatch(html, /colors-|data-color-name|font-roboto/);
  for (const position of expected) {
    assert.equal(occurrences(html, `data-template-region="${position}"`), 1, position);
    assert.equal(occurrences(html, `data-mj-position="${position}"`), 1, position);
    assert.equal(occurrences(html, `slot:${position}</p>`), 1, position);
  }
  // Com módulo na posição banner, o banner do tema não aparece (ver item 3).
  assert.doesNotMatch(html, /data-template-hero/);
  assert.match(html, /&lt;Portal &amp; equipe&gt;/);
  assert.match(html, /&lt;Descrição&gt;/);
  assert.equal(occurrences(html, '<main '), 1);
  assert.match(html, /<main[^>]*data-template-region="component"[^>]*id="main-content"[^>]*tabindex="-1"/);
  assert.match(html, /Pular para o conteúdo/);

  /* 2. componentVisible:false → módulos apenas. */
  const modulesOnly = renderShell({
    menus, breadcrumbs,
    modules: { ...modules, content: '<p>legacy-main</p>', sidebar: '<p>legacy-sidebar</p>' },
    componentVisible: false
  });
  assert.equal(occurrences(modulesOnly, '<main '), 1);
  assert.match(modulesOnly, /<main class="site-grid"[^>]*data-template-modules-only/);
  assert.doesNotMatch(modulesOnly, /data-template-region="component"|data-mj-component/);
  assert.equal(occurrences(modulesOnly, 'data-template-main-column'), 1);

  /* 3. Banner. */
  const plain = renderShell({ content: '<p>c</p>' });
  assert.match(plain, /<section class="cri-hero container-banner full-width" data-template-hero aria-label="Destaque" style="--criativo-hero-image: url\(&quot;[^"]*\/media\/templates\/site\/criativo\/images\/hero\.jpg&quot;\)">/);
  assert.match(plain, /cri-hero__light">Nosso objetivo é/);
  assert.match(plain, /cri-hero__strong">o seu sucesso/);
  const noHero = renderShell({ content: '<p>c</p>', config: { templateParams: { heroShow: 'none' } } });
  assert.doesNotMatch(noHero, /data-template-hero/);
  const moduleBanner = renderShell({ content: '<p>c</p>', modules: { banner: '<p>slot:banner</p>' } });
  assert.match(moduleBanner, /data-template-region="banner"/);
  assert.doesNotMatch(moduleBanner, /data-template-hero/);
  const noButton = renderShell({ content: '<p>c</p>' });
  assert.doesNotMatch(noButton, /cri-hero__button/);
  const withButton = renderShell({
    content: '<p>c</p>',
    config: { templateParams: { heroTitle: 'A', heroHighlight: 'B', heroButtonLink: '/contato', heroButtonText: 'Fale conosco' } }
  });
  assert.match(withButton, /<a class="cri-hero__button btn btn-primary" href="\/contato">Fale conosco<\/a>/);
  const escapedTitle = renderShell({
    content: '<p>c</p>',
    config: { templateParams: { heroTitle: '<img src=x onerror=alert(1)>' } }
  });
  assert.match(escapedTitle, /cri-hero__light">&lt;img src=x onerror=alert\(1\)&gt;<\/span>/);
  assert.doesNotMatch(escapedTitle, /<img src=x/);
  const warnings = [];
  const capture = { warn: (...args) => warnings.push(args) };
  const unsafeHero = resolveTemplateParams({ templateParams: { heroImage: 'javascript:alert(1)' } }, capture);
  assert.equal(unsafeHero.heroImage, '');
  assert.equal(warnings.length, 1);
  assert.match(warnings[0][0], /Criativo/);
  assert.deepEqual(warnings[0][1], [{ field: 'heroImage', reason: 'unsafe-url' }]);
  assert.doesNotMatch(JSON.stringify(warnings), /alert|javascript/);
  const originalWarn = console.warn;
  const renderWarnings = [];
  console.warn = (...args) => renderWarnings.push(args);
  let unsafeHeroRender;
  try {
    unsafeHeroRender = renderShell({ content: '<p>c</p>', config: { templateParams: { heroImage: 'javascript:alert(1)' } } });
  } finally { console.warn = originalWarn; }
  assert.doesNotMatch(unsafeHeroRender, /javascript:/);
  assert.match(unsafeHeroRender, /\/media\/templates\/site\/criativo\/images\/hero\.jpg/);
  assert.equal(renderWarnings.length, 1);
  assert.doesNotMatch(JSON.stringify(renderWarnings), /alert|javascript/);
  const heroUrlInHtml = renderShell({
    content: '<p>c</p>',
    config: { templateParams: { heroImage: '/img(a)"b.jpg' } }
  });
  assert.match(heroUrlInHtml, /--criativo-hero-image: url\(&quot;\/img%28a%29%22b\.jpg&quot;\)/);

  /* 4. Escopo header. */
  const headerScope = renderShell({ scope: 'header', menus, modules });
  assert.match(headerScope, /id="site-top"/);
  assert.match(headerScope, /data-template-scope="header"/);
  assert.doesNotMatch(headerScope, /data-template-hero|<main |<footer/);

  /* 5. Escopo footer. */
  const footerScope = renderShell({ scope: 'footer', modules });
  assert.match(footerScope, /data-template-credit/);
  assert.doesNotMatch(footerScope, /site-top/);

  /* 6. Crédito. */
  assert.equal(occurrences(html, 'data-template-credit'), 1);
  assert.match(html, /<p class="criativo-credit" data-template-credit>Designed With <a href="https:\/\/templatetoaster.com" target="_blank" rel="noopener noreferrer">TemplateToaster<\/a><\/p>/);

  /* Rodapé: widgets só com módulo, texto do rodapé ou nome do site. */
  assert.match(html, /<div class="cri-footer__widgets"><div class="grid-child"><p>slot:footer<\/p><\/div><\/div>/);
  const noFooterModules = renderShell({ content: '<p>c</p>' });
  assert.doesNotMatch(noFooterModules, /cri-footer__widgets/);
  assert.match(noFooterModules, /<p class="cri-footer__copy">© MINIJOOMLA<\/p>/);
  const customFooter = renderShell({ content: '<p>c</p>', config: { templateParams: { footerText: '<Marca> & Cia' } } });
  assert.match(customFooter, /<p class="cri-footer__copy">© &lt;Marca&gt; &amp; Cia<\/p>/);

  /* Parâmetros (item 7). */
  assert.doesNotThrow(() => normalizeParamDefinitions(TEMPLATE_PARAM_DEFINITIONS));
  assert.deepEqual(TEMPLATE_PARAM_DEFINITIONS.map((definition) => definition.name), [
    'brand', 'logoFile', 'siteTitle', 'siteDescription', 'heroShow', 'heroImage', 'heroHeight',
    'heroTitle', 'heroHighlight', 'heroText', 'heroButtonText', 'heroButtonLink', 'footerText',
    'fluidContainer', 'stickyHeader', 'backTop'
  ]);
  assert.ok(TEMPLATE_METADATA.params === TEMPLATE_PARAM_DEFINITIONS);
  const defaults = resolveTemplateParams({});
  assert.deepEqual({ ...defaults }, {
    brand: 'title', logoFile: '', siteTitle: '', siteDescription: '',
    heroShow: 'all', heroImage: '', heroHeight: 'large',
    heroTitle: 'Nosso objetivo é', heroHighlight: 'o seu sucesso', heroText: '',
    heroButtonText: 'Vamos trabalhar juntos', heroButtonLink: '', footerText: '',
    fluidContainer: false, stickyHeader: false, backTop: true
  });
  const rawWarnings = [];
  const rawWarn = { warn: (...args) => rawWarnings.push(args) };
  const malformed = resolveTemplateParams({ templateParams: '{' }, rawWarn);
  assert.deepEqual({ ...malformed }, { ...defaults });
  assert.equal(rawWarnings.length, 1);
  assert.match(rawWarnings[0][0], /Criativo/);
  const invalidOption = resolveTemplateParams({ templateParams: { heroHeight: 'gigante' } }, { warn: () => {} });
  assert.equal(invalidOption.heroHeight, 'large');

  /* 8. bindShell: alterna aria-expanded e remove os ouvintes. */
  const fixture = bindingFixture();
  const release = bindShell(fixture.shell);
  assert.equal(fixture.shell.getAttribute('data-criativo-js'), '');
  assert.equal(fixture.toggler.getAttribute('aria-expanded'), 'false');
  const clickToggler = () => fixture.listeners.get('click')({ target: { closest: (selector) => selector === '[data-criativo-toggler]' ? fixture.toggler : null }, button: 0, preventDefault() {} });
  clickToggler();
  assert.equal(fixture.toggler.getAttribute('aria-expanded'), 'true');
  assert.equal(fixture.collapse.classList.contains('show'), true);
  clickToggler();
  assert.equal(fixture.toggler.getAttribute('aria-expanded'), 'false');
  assert.equal(fixture.collapse.classList.contains('show'), false);
  release();
  assert.equal(fixture.listeners.size, 0);
  assert.equal(fixture.windowListeners.size, 0);
  assert.equal(fixture.mediaListeners.size, 0);
  assert.equal(fixture.shell.getAttribute('data-criativo-js'), null);

  /* 9. CSS. */
  const css = await readFile(new URL('../src/media/templates/site/criativo/css/template.css', import.meta.url), 'utf8');
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const block of rules.split('}')) {
    const selectors = block.split('{')[0].trim();
    if (!selectors || selectors.startsWith('@') || /^(from|to|\d+%)$/.test(selectors)) continue;
    const last = selectors.split('\n').pop().trim();
    if (last.startsWith('@')) continue;
    for (const selector of selectors.replace(/^@media[^{]*/, '').split(/,(?![^(]*\))/)) {
      if (!selector.trim() || selector.trim().startsWith('@')) continue;
      assert.match(selector.trim(), /^\.criativo-template\b/, `seletor fora do escopo: ${selector.trim()}`);
    }
  }
  /* O único http permitido é o identificador de namespace dos ícones SVG embutidos (não é acesso à rede). */
  assert.doesNotMatch(rules.replaceAll('http://www.w3.org/2000/svg', ''), /@import|https?:\/\//);
  assert.match(css, /TemplateToaster/);
  const CriativoButtonProbeManifest = `<?xml version="1.0" encoding="utf-8"?>
<extension type="module" client="site" method="upgrade">
  <name>Sonda nativa</name><version>1.0.0</version>
  <files><filename module="mod_criativo_template">module.js</filename></files>
</extension>`;
  /* Sem a closure de parsers (filho standalone do runner) a auditoria de botões não roda
   * e a suíte NÃO aprova essa parte — mesmo critério de tests/padrao-modulos-nativos.test.js. */
  const parserDir = fileURLToPath(new URL('../tmp/step2/camap-source', import.meta.url));
  if (!(existsSync(parserDir) && statSync(parserDir).isDirectory())) {
    console.log('INCOMPLETO - auditoria de botões do template criativo não executada (checkout sem a closure de parsers)');
  } else {
    const audit = await checkModuleStandard({ manifestXml: CriativoButtonProbeManifest, cssFiles: [{ name: 'criativo-template.css', text: css }], kind: 'template' });
    assert.deepEqual(audit.violations, []);
  }

  /* 10. Linhas do banner. */
  const onlyStrong = renderShell({ content: '<p>c</p>', config: { templateParams: { heroTitle: '', heroHighlight: 'X' } } });
  assert.match(onlyStrong, /cri-hero__title"><span class="cri-hero__strong">X<\/span><\/p>/);
  assert.doesNotMatch(onlyStrong, /cri-hero__light/);
  const noLines = renderShell({ content: '<p>c</p>', config: { templateParams: { heroTitle: '', heroHighlight: '' } } });
  assert.doesNotMatch(noLines, /cri-hero__title/);
  assert.match(noLines, /data-template-hero/);

  console.log('ok - template criativo: posições, banner, escopos, parâmetros, bind, CSS e crédito (offline checks)');
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  runTemplateCriativoTests().catch((error) => { console.error(error); process.exitCode = 1; });
}
