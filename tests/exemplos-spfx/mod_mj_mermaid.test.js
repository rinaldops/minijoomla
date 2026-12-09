import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { parseJoomlaManifest } from '../../src/libraries/minijoomla/application/joomla-manifest.js';

const moduleDirectory = fileURLToPath(new URL('.', import.meta.url));
const extensionRoot = join(moduleDirectory, '..', '..', 'extensions', 'exemplos-spfx');

const { default: module, renderMermaid, mermaidScriptUrl, bindMermaid, drawInstance } = await import(pathToFileURL(join(extensionRoot, 'modules', 'mod_mj_mermaid', 'module.js')).href);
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
