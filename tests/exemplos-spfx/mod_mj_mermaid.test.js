import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { parseJoomlaManifest } from '../../src/libraries/minijoomla/application/joomla-manifest.js';

const moduleDirectory = fileURLToPath(new URL('.', import.meta.url));
const extensionRoot = join(moduleDirectory, '..', '..', 'extensions', 'exemplos-spfx');

const { default: module, renderMermaid, mermaidScriptUrl, bindMermaid, drawInstance, normalizeChartWidth, clampZoom, zoomStepScale, zoomWheelScale, clampPanCoordinates, panForZoomAtPoint, resolveZoomButtonTokens, ZOOM_MIN, ZOOM_MAX } = await import(pathToFileURL(join(extensionRoot, 'modules', 'mod_mj_mermaid', 'module.js')).href);
const xml = readFileSync(join(extensionRoot, 'modules', 'mod_mj_mermaid', 'mod_mj_mermaid.xml'), 'utf8');
const css = readFileSync(join(extensionRoot, 'media', 'mod_mj_mermaid', 'css', 'mermaid.css'), 'utf8');

const manifestOptions = { baseUrl: '/x/', manifestPath: 'modules/mod_mj_mermaid/mod_mj_mermaid.xml' };

test('mod_mj_mermaid: XML válido no parser real; mídia js+css declarada', () => {
  const manifest = parseJoomlaManifest(xml, manifestOptions);
  assert.equal(manifest.key, 'mod_mj_mermaid');
  assert.equal(manifest.type, 'Module');
  assert.deepEqual([...manifest.styles], ['/x/media/mod_mj_mermaid/css/mermaid.css']);
  /* Ajuste do coordenador: só .js/.css no <media> (licença vive em docs/, fora do XML). */
  assert.ok(manifest.requiredFiles.includes('media/mod_mj_mermaid/js/mermaid.min.js'));
  assert.ok(manifest.requiredFiles.includes('media/mod_mj_mermaid/css/mermaid.css'));
  assert.ok(!manifest.requiredFiles.some((path) => path.endsWith('.txt')));
  assert.equal(module.settings.title, manifest.params.find((param) => param.name === 'title').default);
  assert.equal(module.settings.mermaidText, manifest.params.find((param) => param.name === 'mermaidText').default);
  assert.equal(module.settings.chartWidth, manifest.params.find((param) => param.name === 'chartWidth').default);
  assert.equal(module.settings.zoomControls, manifest.params.find((param) => param.name === 'zoomControls').default);
  assert.equal(module.settings.buttonBackgroundColor, manifest.params.find((param) => param.name === 'buttonBackgroundColor').default);
  assert.equal(module.settings.buttonTextColor, manifest.params.find((param) => param.name === 'buttonTextColor').default);
  assert.equal(module.settings.buttonHoverBackgroundColor, manifest.params.find((param) => param.name === 'buttonHoverBackgroundColor').default);
  assert.equal(module.settings.buttonHoverTextColor, manifest.params.find((param) => param.name === 'buttonHoverTextColor').default);
  /* Params do XML = schema (nomes e ordem). */
  assert.deepEqual(manifest.params.map((param) => param.name), module.settingsSchema.map((entry) => entry.name));
  const chartWidthParam = manifest.params.find((param) => param.name === 'chartWidth');
  assert.equal(chartWidthParam.type, 'number');
  assert.equal(chartWidthParam.min, 10);
  assert.equal(chartWidthParam.max, 100);
  assert.equal(manifest.params.find((param) => param.name === 'zoomControls').type, 'checkbox');
  for (const name of ['buttonBackgroundColor', 'buttonTextColor', 'buttonHoverBackgroundColor', 'buttonHoverTextColor']) {
    assert.equal(manifest.params.find((param) => param.name === name).type, 'color', `${name} declarado como color`);
  }
});

test('mod_mj_mermaid: render coloca texto escapado em <pre> e contêiner vazio para o SVG', () => {
  const html = renderMermaid({ settings: { mermaidText: 'graph TD\nA --> B' } });
  assert.match(html, /class="mod-mj-mermaid"/);
  assert.match(html, /data-mj-module="mod_mj_mermaid"/);
  assert.match(html, /<pre class="mod-mj-mermaid__source">graph TD\nA --&gt; B<\/pre>/);
  assert.match(html, /<div class="mod-mj-mermaid__target" data-mermaid-target[^>]*><\/div>/);
  assert.ok(!html.includes('<script'), 'sem script inline no render');
  /* Título próprio. */
  const titled = renderMermaid({ settings: { mermaidText: 'graph TD', title: 'Fluxo' } });
  assert.match(titled, /Fluxo<\/h2>/);
});

test('mod_mj_mermaid: texto vazio devolve \'\'', () => {
  assert.equal(renderMermaid({ settings: {} }), '');
  assert.equal(renderMermaid({ settings: { mermaidText: '   ' } }), '');
  assert.equal(renderMermaid(), '');
});

test('mod_mj_mermaid: definição com <script> é escapada', () => {
  const html = renderMermaid({ settings: { mermaidText: 'graph TD\na["<script>alert(1)<\/script>"]' } });
  assert.ok(html.includes('&lt;script&gt;'));
  assert.doesNotMatch(html, /<script>alert/);
});

test('mod_mj_mermaid: URL da mídia aponta para mermaid.min.js do pacote (sem CDN)', () => {
  const url = mermaidScriptUrl('https://site.invalid/x/modules/mod_mj_mermaid/module.js');
  assert.equal(url, 'https://site.invalid/x/media/mod_mj_mermaid/js/mermaid.min.js');
  const relative = mermaidScriptUrl('file:///C:/p/exemplos-spfx/modules/mod_mj_mermaid/module.js');
  assert.ok(relative.endsWith('/media/mod_mj_mermaid/js/mermaid.min.js'));
});

test('mod_mj_mermaid: largura em percentual (10–100, padrão 100) centralizada', () => {
  /* Padrão: 100% da largura. */
  assert.equal(normalizeChartWidth({}), 100);
  assert.equal(normalizeChartWidth({ chartWidth: '' }), 100);
  assert.equal(normalizeChartWidth({ chartWidth: 'abc' }), 100);
  /* Dentro do intervalo. */
  assert.equal(normalizeChartWidth({ chartWidth: '90' }), 90);
  assert.equal(normalizeChartWidth({ chartWidth: 90 }), 90);
  /* Fora do intervalo: limitado a 10–100. */
  assert.equal(normalizeChartWidth({ chartWidth: '5' }), 10);
  assert.equal(normalizeChartWidth({ chartWidth: '150' }), 100);
  assert.equal(normalizeChartWidth({ chartWidth: '-3' }), 10);
  /* Render aplica inline no contêiner do diagrama (90 ⇒ width:90%). */
  const html = renderMermaid({ settings: { mermaidText: 'graph TD', chartWidth: '90' } });
  assert.match(html, /data-mermaid-target[^>]*style="width:90%"/);
  /* Centralização: CSS da raiz usa margin auto (conferido no teste de CSS). */
  const cssRule = css.includes('margin-left: auto');
  assert.ok(cssRule, 'CSS centraliza o contêiner');
});

test('mod_mj_mermaid: barra de zoom no render; desligada por zoomControls=0', () => {
  const withZoom = renderMermaid({ settings: { mermaidText: 'graph TD' } });
  assert.match(withZoom, /data-mermaid-zoom-in[^>]*>.*\+</);
  assert.match(withZoom, /data-mermaid-zoom-out/);
  assert.match(withZoom, /data-mermaid-zoom-fit/);
  assert.match(withZoom, /hidden/);
  /* “−” é o botão de reduzir (U+2212 minus). */
  assert.ok(withZoom.includes('−'), 'botão de reduzir com sinal de menos real');
  /* Desligada: sem barra. */
  const withoutZoom = renderMermaid({ settings: { mermaidText: 'graph TD', zoomControls: '0' } });
  assert.doesNotMatch(withoutZoom, /data-mermaid-zoom/);
  assert.doesNotMatch(withoutZoom, /mod-mj-mermaid__zoom/);
  assert.match(withoutZoom, /data-mermaid-target/);
});

test('mod_mj_mermaid: cores dos botões de zoom — variáveis inline só quando preenchidas (lote 4)', () => {
  /* As 4 cores viram custom properties na raiz (parâmetros type="color"
   * novos; vazio = visual atual). */
  const colored = renderMermaid({ settings: { mermaidText: 'graph TD', buttonBackgroundColor: '#007f38', buttonTextColor: '#ffffff', buttonHoverBackgroundColor: '#005a28', buttonHoverTextColor: '#e8f5ec' } });
  const rootStyle = (colored.match(/<section class="mod-mj-mermaid" data-mj-module="mod_mj_mermaid" style="([^"]*)"/) ?? [])[1] ?? '';
  assert.equal(rootStyle, '--mod-mermaid-btn-bg: #007f38; --mod-mermaid-btn-fg: #ffffff; --mod-mermaid-btn-hover-bg: #005a28; --mod-mermaid-btn-hover-fg: #e8f5ec', 'tokens inline na raiz, na ordem dos parâmetros');
  /* Parcial: só o preenchido; inválido ignorado. */
  const partial = renderMermaid({ settings: { mermaidText: 'graph TD', buttonHoverTextColor: '#123456', buttonBackgroundColor: 'rgb(1,2,3)' } });
  const partialStyle = (partial.match(/ style="([^"]*)"/) ?? [])[1] ?? '';
  assert.equal(partialStyle, '--mod-mermaid-btn-hover-fg: #123456', 'só cores válidas e preenchidas');
  /* Sem cores: nenhum style inline na raiz (visual atual). */
  const plain = renderMermaid({ settings: { mermaidText: 'graph TD' } });
  assert.doesNotMatch(plain, /<section class="mod-mj-mermaid" data-mj-module="mod_mj_mermaid" style=/, 'sem style inline quando nada preenchido');
  /* resolveZoomButtonTokens: pureza e normalização (#ABCDEF ⇒ #abcdef). */
  assert.deepEqual(resolveZoomButtonTokens({}), [], 'sem parâmetros ⇒ sem tokens');
  assert.deepEqual(resolveZoomButtonTokens({ buttonBackgroundColor: '#ABCDEF' }), ['--mod-mermaid-btn-bg: #abcdef']);
  assert.deepEqual(resolveZoomButtonTokens({ buttonTextColor: '#123', buttonHoverBackgroundColor: 'javascript:alert(1)' }), [], 'inválidos recusados');
});

test('mod_mj_mermaid: limites e passos de zoom (funções puras)', () => {
  assert.equal(ZOOM_MIN, 0.25);
  assert.equal(ZOOM_MAX, 8);
  assert.equal(clampZoom(3), 3);
  assert.equal(clampZoom(0.01), ZOOM_MIN);
  assert.equal(clampZoom(99), ZOOM_MAX);
  assert.equal(clampZoom('abc'), 1);
  /* Botão/teclado: passo de 1,25× para cima e para baixo. */
  assert.equal(zoomStepScale(1, 1), 1.25);
  assert.equal(zoomStepScale(1, -1), 0.8);
  assert.equal(zoomStepScale(1.25, -1), 1);
  /* No máximo, o passo não passa do limite; no mínimo, não desce. */
  assert.equal(zoomStepScale(ZOOM_MAX, 1), ZOOM_MAX);
  assert.equal(zoomStepScale(ZOOM_MIN, -1), ZOOM_MIN);
  /* Roda com Ctrl: um passo por evento; deltaY<0 amplia, >0 reduz. */
  assert.equal(zoomWheelScale(1, -100), 1.1);
  assert.equal(zoomWheelScale(1.1, 100), 1);
  /* deltaMode 1 (linhas) e 2 (página) normalizados. */
  assert.equal(zoomWheelScale(1, -3, 1), 1.1);
  assert.equal(zoomWheelScale(1, -1, 2), 1.1);
  /* deltaY 0: sem mudança. */
  assert.equal(zoomWheelScale(2, 0), 2);
});

test('mod_mj_mermaid: clampPanCoordinates — sem zoom devolve 0; com zoom, limita', () => {
  const common = { content: { width: 1000, height: 500 }, viewport: { width: 400, height: 300 }, base: { left: 0, top: 0 } };
  /* Sem zoom: nada de pan. */
  assert.deepEqual(clampPanCoordinates({ scale: 1, pan: { x: 50, y: 20 }, ...common }), { x: 0, y: 0 });
  /* Zoom 2×: conteúdo maior que a viewport ⇒ x limitado a [V−C·s, 0] = [-1600, 0]. */
  const zoomedMax = clampPanCoordinates({ scale: 2, pan: { x: 500, y: 0 }, ...common });
  assert.equal(zoomedMax.x, 0, 'pan além do limite fica na borda 0');
  assert.equal(zoomedMax.y, 0);
  const zoomedMin = clampPanCoordinates({ scale: 2, pan: { x: -5000, y: 0 }, ...common });
  assert.equal(zoomedMin.x, -1600, 'pan além do limite fica na borda V−C·s');
  assert.equal(zoomedMin.y, 0);
  /* Zoom com conteúdo menor que a viewport ⇒ centralizado. */
  const small = { content: { width: 100, height: 50 }, viewport: { width: 400, height: 300 }, base: { left: 0, top: 0 } };
  assert.deepEqual(clampPanCoordinates({ scale: 2, pan: { x: 999, y: 999 }, ...small }), { x: (400 - 200) / 2, y: (300 - 100) / 2 });
  /* Base descentralizada entra no cálculo. */
  const offset = { content: { width: 1000, height: 500 }, viewport: { width: 400, height: 300 }, base: { left: 20, top: 10 } };
  assert.equal(clampPanCoordinates({ scale: 2, pan: { x: -5000, y: -5000 }, ...offset }).x, -1620);
});

test('mod_mj_mermaid: panForZoomAtPoint — com ponto fixa o ponto sob o cursor', () => {
  const base = { scale: 1, pan: { x: 0, y: 0 }, base: { left: 0, top: 0 }, viewport: { width: 400, height: 300 } };
  /* Ponto no canto superior esquerdo (0,0): sem movimento (base 0). */
  const corner = panForZoomAtPoint({ ...base, point: { x: 0, y: 0 }, nextScale: 2 });
  assert.deepEqual(corner, { x: 0, y: 0 });
  /* Ponto no meio à direita (x=300): o pan desloca para manter o ponto fixo. */
  const rightPoint = panForZoomAtPoint({ ...base, point: { x: 300, y: 150 }, nextScale: 2 });
  assert.equal(rightPoint.x, -300);
  assert.equal(rightPoint.y, -150);
  /* Fórmula geral: pan2 = c - base - ratio*(c - base - pan1). */
  assert.deepEqual(
    panForZoomAtPoint({ scale: 2, pan: { x: -100, y: -50 }, base: { left: 10, top: 5 }, viewport: { width: 400, height: 300 }, point: { x: 100, y: 60 }, nextScale: 4 }),
    { x: -290, y: -155 }
  );
});

/* --- mermaid falso + DOM falso mínimo --- */
function fakeMermaidLibrary({ fail = false } = {}) {
  const calls = [];
  const library = {
    initialized: null,
    render(id, text) {
      calls.push({ id, text });
      if (fail) return Promise.reject(new Error('syntax error'));
      return Promise.resolve({ svg: `<svg id="${id}" role="img">ok ${text.length}</svg>` });
    }
  };
  Object.defineProperty(library, 'initialize', { value: (options) => { library.initialized = options; } });
  return { library, calls };
}

function fakeMermaidDom(sourceText) {
  const instance = {
    hiddenFlags: new Map(),
    innerHTML: '',
    getAttribute(name) { return this.hiddenFlags.get(name) ?? null; },
    setAttribute(name, value) { this.hiddenFlags.set(name, value); },
    removeAttribute(name) { this.hiddenFlags.delete(name); },
    querySelector(selector) {
      if (selector === '.mod-mj-mermaid__source') return this.source;
      if (selector === '[data-mermaid-target]') return this.target;
      if (selector === '[data-mermaid-error]') return this.error;
      return null;
    },
    querySelectorAll() { return [this]; }
  };
  instance.source = { textContent: sourceText, hidden: false, setAttribute: (n, v) => { if (n === 'hidden') instance.source.hidden = true; void v; } };
  instance.target = { innerHTML: '' };
  instance.error = { hidden: true, removeAttribute: (n) => { if (n === 'hidden') instance.error.hidden = false; } };
  const root = { querySelectorAll: (selector) => (selector === '[data-mj-module="mod_mj_mermaid"]' ? [instance] : []) };
  return { root, instance };
}

test('mod_mj_mermaid: bind com mermaid falso global desenha o SVG e oculta o <pre>', async () => {
  const { library, calls } = fakeMermaidLibrary();
  const previous = globalThis.mermaid;
  globalThis.mermaid = library;
  try {
    const { root, instance } = fakeMermaidDom('graph TD\nA --> B');
    const cleanup = await bindMermaid(root, {}, { documentRef: fakeHeadlessDocument(), importMetaUrl: 'https://site.invalid/x/modules/mod_mj_mermaid/module.js' });
    assert.equal(calls.length, 1, 'um render por instância');
    assert.match(calls[0].text, /graph TD/);
    assert.match(instance.target.innerHTML, /<svg/);
    assert.equal(instance.source.hidden, true, '<pre> oculto após desenhar');
    assert.equal(instance.error.hidden, true, 'sem mensagem de erro');
    assert.deepEqual(library.initialized, { startOnLoad: false, securityLevel: 'strict' }, 'initialize com securityLevel strict');
    assert.ok(calls[0].id.startsWith('mod-mj-mermaid-'), 'id único');
    assert.equal(typeof cleanup, 'function');
    cleanup();
  } finally {
    if (previous === undefined) delete globalThis.mermaid;
    else globalThis.mermaid = previous;
  }
});

test('mod_mj_mermaid: erro de sintaxe mostra mensagem e mantém o código-fonte', async () => {
  const { library, calls } = fakeMermaidLibrary({ fail: true });
  const previous = globalThis.mermaid;
  globalThis.mermaid = library;
  try {
    const { root, instance } = fakeMermaidDom('graph XX [[[ <=broken');
    await bindMermaid(root, {}, { documentRef: fakeHeadlessDocument(), importMetaUrl: 'https://site.invalid/x/module.js' });
    assert.equal(calls.length, 1);
    assert.equal(instance.target.innerHTML, '', 'nada inserido');
    assert.equal(instance.source.hidden, false, 'código-fonte continua visível');
    assert.equal(instance.error.hidden, false, 'mensagem de erro visível');
  } finally {
    if (previous === undefined) delete globalThis.mermaid;
    else globalThis.mermaid = previous;
  }
});

test('mod_mj_mermaid: drawInstance puro devolve ok/falha', async () => {
  const okLibrary = { render: () => Promise.resolve({ svg: '<svg/>' }) };
  const badLibrary = { render: () => Promise.reject(new Error('boom')) };
  assert.deepEqual(await drawInstance(okLibrary, 'graph TD', 'id1'), { ok: true, svg: '<svg/>' });
  assert.deepEqual(await drawInstance(badLibrary, 'graph TD', 'id2'), { ok: false, svg: '' });
});

test('mod_mj_mermaid: cada instância recebe id distinto na mesma página', async () => {
  const { library, calls } = fakeMermaidLibrary();
  const previous = globalThis.mermaid;
  globalThis.mermaid = library;
  try {
    const domA = fakeMermaidDom('graph TD\nA --> B');
    const domB = fakeMermaidDom('sequenceDiagram');
    const root = { querySelectorAll: (selector) => (selector === '[data-mj-module="mod_mj_mermaid"]' ? [domA.instance, domB.instance] : []) };
    await bindMermaid(root, {}, { documentRef: fakeHeadlessDocument(), importMetaUrl: 'https://site.invalid/x/module.js' });
    assert.equal(calls.length, 2);
    assert.notEqual(calls[0].id, calls[1].id, 'ids únicos por instância');
  } finally {
    if (previous === undefined) delete globalThis.mermaid;
    else globalThis.mermaid = previous;
  }
});

/* --- DOM falso com zoom: elementos reais o bastante p/ addEventListener --- */
function fakeZoomDom({ zoomOff = false } = {}) {
  const style = { transform: '', transformOrigin: '' };
  const makeNode = (tag) => {
    const node = {
      tagName: tag,
      _classList: new Set(),
      style,
      classList: {
        contains: (name) => node._classList.has(name),
        add: (name) => { node._classList.add(name); },
        remove: (name) => { node._classList.delete(name); },
        toggle: (name, force) => {
          if (force === undefined) { if (node._classList.has(name)) node._classList.delete(name); else node._classList.add(name); }
          else if (force) node._classList.add(name);
          else node._classList.delete(name);
        }
      },
      attributes: new Map(),
      hidden: false,
      addEventListener(type, handler, options) {
        node._listeners ??= new Map();
        if (!node._listeners.has(type)) node._listeners.set(type, []);
        node._listeners.get(type).push(handler);
      },
      removeEventListener(type, handler) {
        const entries = node._listeners?.get(type) ?? [];
        const index = entries.indexOf(handler);
        if (index >= 0) entries.splice(index, 1);
      },
      setAttribute(name, value) { this.attributes.set(name, value); },
      removeAttribute(name) { this.attributes.delete(name); },
      getAttribute(name) { return this.attributes.get(name) ?? null; },
      querySelector(selector) { return this._children?.get(selector) ?? null; },
      querySelectorAll() { return []; },
      getBoundingClientRect() { return { left: 10, top: 20, width: 400, height: 300 }; },
      fire(type, event) {
        let ran = false;
        for (const handler of [...(node._listeners?.get(type) ?? [])]) {
          handler(Object.assign({ type, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {} }, event));
          ran = true;
        }
        return ran;
      }
    };
    return node;
  };
  const instance = makeNode('SECTION');
  const source = makeNode('PRE');
  source.textContent = 'graph TD\nA --> B';
  const zoomBar = zoomOff ? null : makeNode('DIV');
  const btnIn = makeNode('BUTTON');
  const btnOut = makeNode('BUTTON');
  const btnFit = makeNode('BUTTON');
  const target = makeNode('DIV');
  const targetStyle = { transform: '', transformOrigin: '' };
  target.style = targetStyle;
  const svg = makeNode('svg');
  svg.style = { transform: '', transformOrigin: '' };
  target.querySelector = (selector) => (selector === 'svg' ? svg : null);
  target._children = new Map([['svg', svg]]);
  if (zoomBar) {
    zoomBar.querySelector = (selector) => (selector.includes('in') ? btnIn : selector.includes('out') ? btnOut : btnFit);
    zoomBar._children = new Map([['[data-mermaid-zoom-in]', btnIn], ['[data-mermaid-zoom-out]', btnOut], ['[data-mermaid-zoom-fit]', btnFit]]);
  }
  instance._children = new Map([
    ['.mod-mj-mermaid__source', source],
    ['[data-mermaid-target]', target],
    ['[data-mermaid-error]', makeNode('P')],
    ['[data-mermaid-zoom]', zoomBar]
  ]);
  instance.querySelectorAll = () => [];
  const root = { querySelectorAll: (selector) => (selector === '[data-mj-module="mod_mj_mermaid"]' ? [instance] : []) };
  return { root, instance, source, target, svg, zoomBar, btnIn, btnOut, btnFit };
}

test('mod_mj_mermaid: zoom via botões tecla e roda; cleanup remove todos os listeners', async () => {
  const { library } = fakeMermaidLibrary();
  const previous = globalThis.mermaid;
  globalThis.mermaid = library;
  try {
    const dom = fakeZoomDom();
    const cleanup = await bindMermaid(dom.root, {}, { documentRef: fakeHeadlessDocument(), importMetaUrl: 'https://site.invalid/x/module.js' });
    /* Barra de zoom revelada após desenhar e diagrama focusable. */
    assert.equal(dom.zoomBar.hidden, false);
    assert.equal(dom.target.getAttribute('tabindex'), '0');
    /* Botões: passo 1,25× por acionamento e reset. No fake, viewport e
     * conteúdo medem 400×300: cada zoom centra o candidato e o clamp
     * confirma dentro do intervalo visível (bordas sempre presentes). */
    dom.btnIn.fire('click', {});
    assert.equal(dom.svg.style.transform, 'translate(-50.00px, -37.50px) scale(1.250)');
    dom.btnIn.fire('click', {});
    assert.equal(dom.svg.style.transform, 'translate(-112.50px, -84.38px) scale(1.563)');
    dom.btnOut.fire('click', {});
    assert.equal(dom.svg.style.transform, 'translate(-50.00px, -37.50px) scale(1.250)');
    dom.btnFit.fire('click', {});
    assert.equal(dom.svg.style.transform, 'translate(0.00px, 0.00px) scale(1.000)');
    /* transformOrigin fixado para o modelo base + pan + scale·m. */
    assert.equal(dom.svg.style.transformOrigin, '0 0');
    /* Teclado: + e 0. */
    dom.target.fire('keydown', { key: '+', ctrlKey: false });
    assert.match(dom.svg.style.transform, /scale\(1\.250\)/);
    dom.target.fire('keydown', { key: '0' });
    assert.match(dom.svg.style.transform, /scale\(1\.000\)/);
    /* Ctrl+roda: amplia e previne o scroll; sem Ctrl, o handler não age. */
    dom.target.fire('wheel', { ctrlKey: true, deltaY: -100, deltaMode: 0, clientX: 110, clientY: 170 });
    assert.match(dom.svg.style.transform, /scale\(1\.100\)/);
    const before = dom.svg.style.transform;
    dom.target.fire('wheel', { ctrlKey: false, deltaY: -100, deltaMode: 0, clientX: 110, clientY: 170 });
    assert.equal(dom.svg.style.transform, before, 'roda sem Ctrl não dá zoom');
    /* Zoom acima do máximo: clamped em 8×. */
    let last = '';
    for (let i = 0; i < 40; i += 1) { dom.btnIn.fire('click', {}); last = dom.svg.style.transform; }
    assert.match(last, /scale\(8\.000\)/);
    /* Abaixo do mínimo: 0,25×. */
    dom.btnFit.fire('click', {});
    for (let i = 0; i < 40; i += 1) { dom.btnOut.fire('click', {}); last = dom.svg.style.transform; }
    assert.match(last, /scale\(0\.250\)/);
    /* Com zoom (2×), arrastar move o desenho; o pan fica clampado. */
    dom.btnFit.fire('click', {});
    dom.btnIn.fire('click', {});
    dom.target.fire('mousedown', { button: 0, clientX: 100, clientY: 100 });
    dom.target.fire('mousemove', { button: 0, clientX: -50, clientY: 100 });
    const dragged = dom.svg.style.transform;
    assert.notEqual(dragged, 'translate(-50.00px, -37.50px) scale(1.250)', 'drag com zoom move o SVG');
    assert.match(dragged, /scale\(1\.250\)/);
    /* Cleanup: síncrono, remove todos os listeners (nenhum handler responde). */
    cleanup();
    assert.equal(dom.svg.style.transform, '', 'transform limpo no cleanup');
    assert.equal(dom.target.classList.contains('mod-mj-mermaid__target--zoomed'), false);
    dom.btnIn.fire('click', {});
    assert.equal(dom.svg.style.transform, '', 'listener do botão removido');
    dom.target.fire('wheel', { ctrlKey: true, deltaY: -100, deltaMode: 0, clientX: 0, clientY: 0 });
    assert.equal(dom.svg.style.transform, '', 'listener da roda removido');
    dom.target.fire('keydown', { key: '+' });
    assert.equal(dom.svg.style.transform, '', 'listener de teclado removido');
  } finally {
    if (previous === undefined) delete globalThis.mermaid;
    else globalThis.mermaid = previous;
  }
});

test('mod_mj_mermaid: com zoomControls=0, o bind não liga controles', async () => {
  const { library } = fakeMermaidLibrary();
  const previous = globalThis.mermaid;
  globalThis.mermaid = library;
  try {
    const dom = fakeZoomDom({ zoomOff: true });
    await bindMermaid(dom.root, {}, { documentRef: fakeHeadlessDocument(), importMetaUrl: 'https://site.invalid/x/module.js' });
    assert.equal(dom.zoomBar, null);
    assert.equal(dom.target.getAttribute('tabindex'), null, 'sem foco de teclado quando desligado');
    assert.equal(dom.svg.style.transform, '');
  } finally {
    if (previous === undefined) delete globalThis.mermaid;
    else globalThis.mermaid = previous;
  }
});

test('mod_mj_mermaid: duas instâncias na mesma página — cleanup de uma não remove listeners da outra, e cada cleanup remove todos os seus', async () => {
  const { library } = fakeMermaidLibrary();
  const previous = globalThis.mermaid;
  globalThis.mermaid = library;
  try {
    /* (a) Um único bind com as duas instâncias (uma busca por página, o
     * contrato do host): a ÚNICA limpeza devolvida cobre as duas. */
    const first = fakeZoomDom();
    const second = fakeZoomDom();
    const root = { querySelectorAll: (selector) => (selector === '[data-mj-module="mod_mj_mermaid"]' ? [first.instance, second.instance] : []) };
    const cleanup = await bindMermaid(root, {}, { documentRef: fakeHeadlessDocument(), importMetaUrl: 'https://site.invalid/x/module.js' });
    /* Ambas as instâncias desenharam e ganharam controles próprios. */
    assert.equal(first.zoomBar.hidden, false);
    assert.equal(second.zoomBar.hidden, false);
    assert.equal(first.target.getAttribute('tabindex'), '0');
    assert.equal(second.target.getAttribute('tabindex'), '0');
    /* Zoom na primeira não afeta a segunda. */
    first.btnIn.fire('click', {});
    assert.match(first.svg.style.transform, /scale\(1\.250\)/);
    assert.equal(second.svg.style.transform, '', 'segunda instância intocada');
    /* Cleanup geral (síncrono): remove os listeners de TODAS as instâncias. */
    cleanup();
    assert.equal(first.svg.style.transform, '', 'transform da 1ª limpo');
    assert.equal(second.svg.style.transform, '', 'transform da 2ª limpo');
    first.btnIn.fire('click', {});
    second.btnIn.fire('click', {});
    assert.equal(first.svg.style.transform, '', 'listener da 1ª removido');
    assert.equal(second.svg.style.transform, '', 'listener da 2ª removido');
    first.target.fire('keydown', { key: '+' });
    second.target.fire('keydown', { key: '+' });
    assert.equal(first.svg.style.transform, '', 'listener de teclado da 1ª removido');
    assert.equal(second.svg.style.transform, '', 'listener de teclado da 2ª removido');

    /* (b) Dois binds separados (duas regiões da página): o cleanup de um
     * bind não remove os listeners do outro, e cada cleanup remove todos
     * os seus. */
    const third = fakeZoomDom();
    const fourth = fakeZoomDom();
    const cleanupThird = await bindMermaid(third.root, {}, { documentRef: fakeHeadlessDocument(), importMetaUrl: 'https://site.invalid/x/module.js' });
    const cleanupFourth = await bindMermaid(fourth.root, {}, { documentRef: fakeHeadlessDocument(), importMetaUrl: 'https://site.invalid/x/module.js' });
    third.btnIn.fire('click', {});
    fourth.btnIn.fire('click', {});
    assert.match(third.svg.style.transform, /scale\(1\.250\)/, '3ª instância com zoom');
    assert.match(fourth.svg.style.transform, /scale\(1\.250\)/, '4ª instância com zoom');
    cleanupThird();
    assert.equal(third.svg.style.transform, '', 'cleanup do 3º bind remove os seus');
    fourth.btnIn.fire('click', {});
    assert.match(fourth.svg.style.transform, /scale\(1\.563\)/, 'cleanup do 3º bind NÃO removeu os listeners da 4ª instância');
    cleanupFourth();
    assert.equal(fourth.svg.style.transform, '', 'cleanup do 4º bind remove os seus');
    fourth.btnIn.fire('click', {});
    assert.equal(fourth.svg.style.transform, '', 'nenhum listener sobrando no 4º');
  } finally {
    if (previous === undefined) delete globalThis.mermaid;
    else globalThis.mermaid = previous;
  }
});

function fakeHeadlessDocument() {
  return { createElement: () => ({ set src(value) { this._src = value; } }), head: { appendChild() {} } };
}

test('mod_mj_mermaid: sem mermaid global, o bind injeta <script src=media> uma única vez', async () => {
  const previous = globalThis.mermaid;
  delete globalThis.mermaid;
  const injected = [];
  const queued = [];
  const documentRef = {
    createElement: () => {
      const script = {};
      Object.defineProperty(script, 'src', {
        set(value) { injected.push(value); },
        get() { return injected[injected.length - 1] ?? ''; }
      });
      queued.push(script);
      return script;
    },
    head: { appendChild() {} }
  };
  try {
    const { root } = fakeMermaidDom('graph TD');
    const pendingBind = bindMermaid(root, {}, { documentRef, importMetaUrl: 'https://site.invalid/x/modules/mod_mj_mermaid/module.js' });
    /* A biblioteca "chega" quando o script carrega: onload define o global. */
    await Promise.resolve();
    assert.equal(injected.length, 1, 'um único <script> injetado');
    assert.equal(injected[0], 'https://site.invalid/x/media/mod_mj_mermaid/js/mermaid.min.js');
    globalThis.mermaid = { initialize() {}, render: () => Promise.resolve({ svg: '<svg/>' }) };
    queued[0].onload?.();
    await pendingBind;
    /* Uma segunda ligação reutiliza o mermaid já global (nenhum novo script). */
    const otherDom = fakeMermaidDom('graph TD');
    await bindMermaid(otherDom.root, {}, { documentRef, importMetaUrl: 'https://site.invalid/x/module.js' });
    assert.equal(injected.length, 1, 'script carregado uma única vez por página');
  } finally {
    if (previous === undefined) delete globalThis.mermaid;
    else globalThis.mermaid = previous;
  }
});

test('mod_mj_mermaid: o bundle UMD é o arquivo declarado, sem dynamic import', () => {
  const bundle = readFileSync(join(extensionRoot, 'media', 'mod_mj_mermaid', 'js', 'mermaid.min.js'), 'utf8');
  assert.equal((bundle.match(/\bimport\s*\(/g) ?? []).length, 0, 'build UMD não usa dynamic import');
  assert.ok(bundle.includes('mermaid'), 'conteúdo do bundle');
});

test('mod_mj_mermaid: CSS sem url(), @import, !important; seletores pela raiz', () => {
  assert.doesNotMatch(css, /url\(/i);
  assert.doesNotMatch(css, /@import/i);
  assert.doesNotMatch(css, /!important/);
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const selectors = [...withoutComments.matchAll(/([^{}]+)\{/g)].map((match) => match[1].trim()).filter((selector) => selector && !selector.startsWith('@'));
  assert.ok(selectors.length > 0);
  for (const selector of selectors) {
    for (const part of selector.split(',').map((entry) => entry.trim()).filter(Boolean)) {
      assert.ok(part.startsWith('.mod-mj-mermaid'), `seletor fora da raiz: ${part}`);
    }
  }
});

test('mod_mj_mermaid: CSS garante que [hidden] vence o display:flex da barra de zoom (M1)', () => {
  /* A regra do UA ([hidden] { display: none }) perde na cascata para a
   * regra de autor .mod-mj-mermaid__zoom { display: flex } — sem esta
   * regra, a barra apareceria antes do desenho (mesmo padrão do hero.css). */
  assert.match(css, /\.mod-mj-mermaid__zoom\[hidden\]\s*\{\s*display:\s*none;\s*\}/);
  /* E o display:flex da barra continua no lugar (a regra nova só se aplica
   * ao estado hidden; vence pela especificidade classe+atributo). */
  assert.match(css, /\.mod-mj-mermaid__zoom\s*\{\s*display:\s*flex;/);
});

test('mod_mj_mermaid: regra 2 do lote 4 — regras de botão com ≥ 2 classes e cores por variável', () => {
  /* O template tem `.camap-v3-template button` (0,1,1); regra com uma classe
   * (0,1,0) PERDE. Os botões de zoom são prefixados pela raiz e definem
   * explicitamente min-height, padding, border, raio, fundo e texto. */
  assert.ok(css.includes('.mod-mj-mermaid .mod-mj-mermaid__zoom-btn {'), 'regra do botão prefixada pela raiz (≥ 2 classes)');
  assert.ok(css.includes('.mod-mj-mermaid .mod-mj-mermaid__zoom-btn:hover,'), 'hover/focus prefixado pela raiz');
  assert.match(css, /\.mod-mj-mermaid \.mod-mj-mermaid__zoom-btn:hover,\s*\n\.mod-mj-mermaid \.mod-mj-mermaid__zoom-btn:focus-visible\s*\{/, 'hover e focus-visible juntos, ambos prefixados');
  assert.match(css, /\.mod-mj-mermaid \.mod-mj-mermaid__zoom-btn \{[^}]*min-height: 2\.2rem;/, 'min-height do botão define o próprio visual');
  assert.match(css, /\.mod-mj-mermaid \.mod-mj-mermaid__zoom-btn \{[^}]*padding: 0\.3rem 0\.6rem;/, 'padding próprio contra o 8px 16px do template');
  assert.match(css, /\.mod-mj-mermaid \.mod-mj-mermaid__zoom-btn \{[^}]*border: 1px solid var\(--mj-line, #d9dee5\);/, 'borda própria contra a do template');
  assert.match(css, /\.mod-mj-mermaid \.mod-mj-mermaid__zoom-btn \{[^}]*border-radius: 4px;/, 'raio próprio');
  /* Cores por instância: as variáveis --mod-mermaid-btn-* com padrão atual. */
  assert.match(css, /\.mod-mj-mermaid \.mod-mj-mermaid__zoom-btn \{[^}]*background-color: var\(--mod-mermaid-btn-bg, var\(--mj-surface, #ffffff\)\);/, 'fundo via --mod-mermaid-btn-bg');
  assert.match(css, /\.mod-mj-mermaid \.mod-mj-mermaid__zoom-btn \{[^}]*color: var\(--mod-mermaid-btn-fg, var\(--mj-ink, #1f2933\)\);/, 'texto via --mod-mermaid-btn-fg');
  assert.match(css, /\.mod-mj-mermaid \.mod-mj-mermaid__zoom-btn:hover,\s*\n\.mod-mj-mermaid \.mod-mj-mermaid__zoom-btn:focus-visible\s*\{[^}]*background-color: var\(--mod-mermaid-btn-hover-bg, var\(--mj-surface, #ffffff\)\);/, 'fundo do hover via --mod-mermaid-btn-hover-bg');
  assert.match(css, /\.mod-mj-mermaid \.mod-mj-mermaid__zoom-btn:hover,\s*\n\.mod-mj-mermaid \.mod-mj-mermaid__zoom-btn:focus-visible\s*\{[^}]*color: var\(--mod-mermaid-btn-hover-fg, var\(--mj-accent, #0b6e4f\)\);/, 'texto do hover via --mod-mermaid-btn-hover-fg');
  /* Nenhuma regra de botão com uma classe só sobrou; sem custom property no CSS. */
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!/(^|\n)\.mod-mj-mermaid__zoom-btn\s*\{/.test(withoutComments), 'nenhuma regra de botão sem prefixo da raiz');
  assert.doesNotMatch(css, /--mod-mermaid-[a-z-]+\s*:/, 'CSS não declara custom property');
});
