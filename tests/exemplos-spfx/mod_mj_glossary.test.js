import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { parseJoomlaManifest } from '../../src/libraries/minijoomla/application/joomla-manifest.js';

const moduleDirectory = fileURLToPath(new URL('.', import.meta.url));
const extensionRoot = join(moduleDirectory, '..', '..', 'extensions', 'exemplos-spfx');

const { default: module, buildGlossaryTerms, groupTerms, filterTerms, lettersWithTerms, normalizeSearch, letterOf, plainText, resolveGlossaryColors } = await import(pathToFileURL(join(extensionRoot, 'modules', 'mod_mj_glossary', 'module.js')).href);
const xml = readFileSync(join(extensionRoot, 'modules', 'mod_mj_glossary', 'mod_mj_glossary.xml'), 'utf8');
const css = readFileSync(join(extensionRoot, 'media', 'mod_mj_glossary', 'css', 'glossary.css'), 'utf8');

const manifestOptions = { baseUrl: '/x/', manifestPath: 'modules/mod_mj_glossary/mod_mj_glossary.xml' };

test('mod_mj_glossary: XML válido no parser real', () => {
  const manifest = parseJoomlaManifest(xml, manifestOptions);
  assert.equal(manifest.key, 'mod_mj_glossary');
  assert.equal(manifest.type, 'Module');
  assert.deepEqual([...manifest.styles], ['/x/media/mod_mj_glossary/css/glossary.css']);
  assert.ok(manifest.requiredFiles.includes('modules/mod_mj_glossary/module.js'));
});

test('mod_mj_glossary: defaults XML = settings e schema', () => {
  const manifest = parseJoomlaManifest(xml, manifestOptions);
  assert.deepEqual(manifest.params.map((param) => param.name), module.settingsSchema.map((entry) => entry.name));
  for (const param of manifest.params) {
    assert.deepEqual(param.default, module.settings[param.name]);
  }
});

/* Sanitizer de teste (o host tem o real); injeta HTML formatado permitido e remove o resto. */
function fakeSanitize(html) {
  return String(html ?? '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/on\w+="[^"]*"/gi, '')
    .replace(/<p>/g, '<p>')
    .replace(/<\/p>/g, '</p>');
}

function articleFixture(overrides = {}) {
  return {
    id: 1,
    title: 'API',
    alias: 'api',
    introtext: '<p>Interface de programação.</p>',
    fulltext: '',
    categoryId: 1,
    categoryAlias: 'glossario',
    featured: false,
    publishUp: '2026-01-01T00:00:00Z',
    publishDown: null,
    created: '2026-01-01T00:00:00Z',
    modified: '2026-01-01T00:00:00Z',
    author: 'Pessoa Exemplo 1',
    authorAlias: 'Pessoa Exemplo 1',
    language: 'pt-BR',
    attribsJson: {},
    tags: [],
    ...overrides
  };
}

const CONTEXT = {
  settings: { categoryAlias: 'glossario' },
  articles: [articleFixture()],
  sanitizeEditorHtml: fakeSanitize
};

test('mod_mj_glossary: render com dados reais (termo, definição sanitizada, acordeão details)', () => {
  const html = module.render(CONTEXT);
  assert.match(html, /class="mod-mj-glossary"/);
  assert.match(html, /data-mj-module="mod_mj_glossary"/);
  assert.match(html, /<details class="mod-mj-glossary__item"/);
  assert.match(html, /Interface de programação/);
  assert.match(html, /aria-label="Filtrar glossário por letra"/);
  assert.doesNotMatch(html, /<script/i);
});

test('mod_mj_glossary: estado vazio devolve \'\'', () => {
  assert.equal(module.render({ ...CONTEXT, articles: [] }), '');
  assert.equal(module.render({ ...CONTEXT, settings: {} }), '');
  assert.equal(module.render({ ...CONTEXT, articles: [articleFixture({ categoryAlias: 'outra' })] }), '');
});

test('mod_mj_glossary: título com <script> escapado', () => {
  const html = module.render({ ...CONTEXT, articles: [articleFixture({ title: '<script>alert(1)</script>Termo' })] });
  assert.doesNotMatch(html, /<script>alert/);
  assert.ok(html.includes('&lt;script&gt;'));
});

test('mod_mj_glossary: letras sem termo desabilitadas; grupo # para número/símbolo', () => {
  const html = module.render({ ...CONTEXT, articles: [articleFixture({ title: 'API' }), articleFixture({ id: 2, title: '3D', alias: '3d' }), articleFixture({ id: 3, title: 'BD', alias: 'bd' })] });
  /* A, B e # têm termos: habilitadas; a maioria das outras desabilitadas. */
  assert.ok((html.match(/<button type="button" class="mod-mj-glossary__letter" role="tab" aria-selected="false" disabled/g) ?? []).length > 20);
  assert.ok(html.includes('>A</button>'));
  assert.ok(html.includes('data-glossary-filter="#"'));
  /* Item do grupo # renderizado. */
  assert.ok(html.includes('data-glossary-letter="#"'));
});

test('mod_mj_glossary: expandir tudo/recolher tudo e busca no markup', () => {
  const html = module.render({ ...CONTEXT, articles: [articleFixture()] });
  assert.match(html, /data-glossary-expand/);
  assert.match(html, /Expandir tudo/);
  assert.match(html, /type="search"/);
  assert.match(html, /data-glossary-empty hidden/);
  assert.match(html, /Nenhum termo do glossário corresponde ao filtro atual\./);
});

test('mod_mj_glossary: IDs únicos por instância (search e grupo), label/aria coerentes (R3)', () => {
  const htmlA = module.render(CONTEXT);
  const htmlB = module.render(CONTEXT);
  const suffixA = /for="mod-mj-glossary-search-(\d+)"/.exec(htmlA)?.[1];
  const suffixB = /for="mod-mj-glossary-search-(\d+)"/.exec(htmlB)?.[1];
  assert.ok(suffixA, 'label for com sufixo de instância');
  assert.ok(suffixB, 'label for com sufixo de instância');
  assert.notEqual(suffixA, suffixB, 'duas instâncias recebem sufixos distintos');
  /* label for ↔ input id coerentes na mesma instância. */
  assert.match(htmlA, new RegExp(`for="mod-mj-glossary-search-${suffixA}"`));
  assert.match(htmlA, new RegExp(`id="mod-mj-glossary-search-${suffixA}"`));
  assert.match(htmlB, new RegExp(`for="mod-mj-glossary-search-${suffixB}"`));
  assert.match(htmlB, new RegExp(`id="mod-mj-glossary-search-${suffixB}"`));
  /* aria-labelledby ↔ h3 id coerentes (grupo A existe em ambos). */
  assert.match(htmlA, new RegExp(`aria-labelledby="mod-mj-glossary-letter-A-${suffixA}"`));
  assert.match(htmlA, new RegExp(`id="mod-mj-glossary-letter-A-${suffixA}"`));
  assert.match(htmlB, new RegExp(`aria-labelledby="mod-mj-glossary-letter-A-${suffixB}"`));
  assert.ok(!htmlA.includes('id="mod-mj-glossary-search"'), 'sem ID de busca sem sufixo');
  /* Junção das duas instâncias: nenhum id repetido no mesmo documento. */
  const ids = [...`${htmlA}${htmlB}`.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length, 'nenhum id duplicado entre instâncias');
});

test('mod_mj_glossary: funções puras — letterOf/normalizeSearch/filterTerms', () => {
  assert.equal(letterOf('API'), 'A');
  assert.equal(letterOf('árvore'), 'A');
  assert.equal(letterOf('3D'), '#');
  assert.equal(letterOf('.NET'), '#');
  assert.equal(letterOf('çurve'), 'C');
  assert.equal(normalizeSearch('ÁÉÍÓÚ Ção'), 'aeiou cao');
  const terms = buildGlossaryTerms({
    articles: [articleFixture({ title: 'API', introtext: 'Interface', fulltext: ' de programação' }), articleFixture({ id: 2, title: 'Banco de dados', alias: 'banco', introtext: 'Armazena' })],
    categoryAlias: 'glossario'
  });
  assert.equal(terms.length, 2);
  assert.equal(terms[0].letter, 'A');
  assert.equal(terms[0].definitionText, 'Interface de programação');
  assert.equal(terms[1].letter, 'B');
  /* Busca sem acento/caixa. */
  assert.equal(filterTerms(terms, 'PROGRAMACAO').length, 1);
  assert.equal(filterTerms(terms, 'programacao').length, 1);
  assert.equal(filterTerms(terms, 'banco').length, 1);
  assert.equal(filterTerms(terms, 'xyz').length, 0);
  /* Não publicado fora ("Inativo" = despublicado). */
  const inactive = buildGlossaryTerms({ articles: [articleFixture({ published: 0 })], categoryAlias: 'glossario' });
  assert.equal(inactive.length, 0);
});

test('mod_mj_glossary: grupo e ordem alfabética pt-BR; # por último', () => {
  const terms = buildGlossaryTerms({
    articles: [
      articleFixture({ id: 1, title: 'Índice', alias: 'indice' }),
      articleFixture({ id: 2, title: 'Zebra', alias: 'zebra' }),
      articleFixture({ id: 3, title: '3D', alias: '3d' }),
      articleFixture({ id: 4, title: 'Árvore', alias: 'arvore' }),
      articleFixture({ id: 5, title: 'API', alias: 'api' })
    ],
    categoryAlias: 'glossario'
  });
  const groups = groupTerms(terms);
  const letters = groups.map((group) => group.letter);
  /* Acentos normalizados: Árvore e Índice nos grupos A e I. */
  assert.deepEqual(letters, ['A', 'I', 'Z', '#']);
  const groupA = groups[0];
  assert.deepEqual(groupA.items.map((item) => item.term), ['API', 'Árvore'], 'ordem pt-BR dentro do grupo (localeCompare)');
});

test('mod_mj_glossary: bind com DOM falso — filtro por letra, busca, expandir', async () => {
  const { bindGlossary } = await import(pathToFileURL(join(extensionRoot, 'modules', 'mod_mj_glossary', 'module.js')).href);
  const html = module.render({
    ...CONTEXT,
    articles: [
      articleFixture({ id: 1, title: 'API', introtext: 'Interface' }),
      articleFixture({ id: 2, title: 'Banco de dados', alias: 'banco', introtext: 'Armazena' }),
      articleFixture({ id: 3, title: 'Backup', alias: 'backup', introtext: 'Cópia de segurança' })
    ]
  });

  /* DOM falso mínimo: elementos com atributos/estado usados pelo bind. */
  const filterClickHandlers = new Map();

  function makeElement({ letter = '', term = '', definition = '', hidden = false } = {}) {
    return {
      open: false, _hidden: hidden,
      attributes: { 'data-glossary-letter': letter, 'data-glossary-term': term, 'data-glossary-definition': definition },
      textContent: '',
      getAttribute(name) { return this.attributes[name] ?? null; },
      hasAttribute(name) { return name === 'hidden' ? this._hidden : false; },
      toggleAttribute(name, force) { if (name === 'hidden') this._hidden = Boolean(force); },
      setAttribute(name, value) { this.attributes[name] = String(value); },
      addEventListener(type, listener) { if (type === 'click' || type === 'input') filterClickHandlers.set(this, listener); },
      removeEventListener(type, listener) { if (filterClickHandlers.get(this) === listener) filterClickHandlers.delete(this); },
      classList: { toggle(name, force) { this.active = Boolean(force); } },
      querySelectorAll() { return []; }
    };
  }

  const items = [];
  const itemPattern = /<details class="mod-mj-glossary__item"([^>]*)>/g;
  let match;
  while ((match = itemPattern.exec(html)) !== null) {
    const attrs = match[1];
    items.push(makeElement({
      letter: /data-glossary-letter="([^"]*)"/.exec(attrs)?.[1] ?? '',
      term: /data-glossary-term="([^"]*)"/.exec(attrs)?.[1] ?? '',
      definition: /data-glossary-definition="([^"]*)"/.exec(attrs)?.[1] ?? ''
    }));
  }
  const groupsByLetter = new Map();
  for (const item of items) {
    const letter = item.getAttribute('data-glossary-letter');
    if (!groupsByLetter.has(letter)) {
      const group = makeElement({ letter });
      group.attributes.items = undefined;
      groupsByLetter.set(letter, group);
    }
    groupsByLetter.get(letter).querySelectorAll = () => items.filter((entry) => entry.getAttribute('data-glossary-letter') === letter);
  }
  const groups = [...groupsByLetter.values()];
  const emptyMessage = makeElement({});
  emptyMessage._hidden = true;
  const searchInput = makeElement({});
  searchInput.value = '';
  const filterButtons = [];
  const mkFilterButton = (value) => {
    const button = makeElement({});
    button.getAttribute = (name) => (name === 'data-glossary-filter' ? value : null);
    button.setAttribute = (name, value) => { button.attributes[name] = String(value); };
    filterButtons.push(button);
    return button;
  };
  const allButton = mkFilterButton('all');
  const aButton = mkFilterButton('A');
  const expandButton = makeElement({});
  expandButton.textContent = 'Expandir tudo';

  const root = {
    queries: {},
    querySelector(selector) { return this.queries[selector] ?? null; },
    querySelectorAll(selector) {
      if (selector === '[data-mj-module="mod_mj_glossary"]') return [root];
      if (selector === '[data-glossary-filter]') return filterButtons;
      return [];
    }
  };
  root.queries['[data-glossary-results]'] = {
    querySelectorAll(selector) {
      if (selector === '.mod-mj-glossary__item') return items;
      if (selector === '.mod-mj-glossary__group') return groups;
      return [];
    }
  };
  root.queries['[data-glossary-empty]'] = emptyMessage;
  root.queries['.mod-mj-glossary__search-input'] = searchInput;
  root.queries['[data-glossary-expand]'] = expandButton;

  const cleanup = bindGlossary(root);
  assert.equal(items.filter((item) => !item._hidden).length, 3, 'sem filtro, tudo visível');

  /* Clique no botão da letra A: só o item de A fica visível. */
  const aListener = filterClickHandlers.get(aButton);
  aListener?.();
  assert.equal(items.filter((item) => !item._hidden).length, 1);
  assert.equal(items.find((item) => !item._hidden).getAttribute('data-glossary-letter'), 'A');
  assert.equal(expandButton.disabled, false, 'com itens visíveis, expandir habilitado');

  /* Busca "copia" (sem acentos) com letra A ativa: nada encontrado + mensagem. */
  const searchListener = filterClickHandlers.get(searchInput);
  searchInput.value = 'copia';
  searchListener?.();
  assert.equal(items.filter((item) => !item._hidden).length, 0);
  assert.equal(emptyMessage._hidden, false, 'mensagem de nada encontrado');
  /* R3: sem itens visíveis, "Expandir tudo" desabilita (como o original). */
  assert.equal(expandButton.disabled, true, 'sem itens visíveis, expandir desabilitado');

  /* "Mostrar tudo" + busca vazia: três itens de volta. */
  searchInput.value = '';
  filterClickHandlers.get(allButton)?.();
  searchListener?.();
  assert.equal(items.filter((item) => !item._hidden).length, 3);
  assert.equal(expandButton.disabled, false, 'voltou a ter itens: expandir reabilitado');

  /* Expandir tudo: abre todos os visíveis; de novo: recolhe. */
  const expandListener = filterClickHandlers.get(expandButton);
  expandListener?.();
  assert.ok(items.filter((item) => !item._hidden).every((item) => item.open));
  assert.equal(expandButton.textContent, 'Recolher tudo');
  expandListener?.();
  assert.ok(items.filter((item) => !item._hidden).every((item) => !item.open));

  cleanup();
  assert.equal(items[0].open, false);
  cleanup();
});

test('mod_mj_glossary: cores — variáveis inline só quando preenchidas (pedido 8)', () => {
  const colors = { letterBg: '#112233', letterColor: '#ffffff', letterHoverBg: '#445566', letterHoverColor: '#ffffff', letterActiveBg: '#001155', letterActiveColor: '#ffffff', buttonBg: '#aabbcc', buttonColor: '#123456', buttonHoverBg: '#778899', buttonHoverColor: '#654321' };
  const filled = module.render({ ...CONTEXT, settings: { ...CONTEXT.settings, ...colors } });
  assert.match(filled, /<section class="mod-mj-glossary" data-mj-module="mod_mj_glossary" data-glossary-state="all" style="[^"]*--mod-gloss-letter-bg:#112233/, 'raiz com vars inline');
  for (const value of Object.values(colors)) assert.ok(filled.includes(value), `cor ${value} aplicada`);
  /* Letras e demais botões: controles separados. */
  assert.ok(filled.includes('--mod-gloss-letter-bg:#112233;'));
  assert.ok(filled.includes('--mod-gloss-button-hover-bg:#778899'));
  /* Sem cores: nenhum style inline na raiz. */
  const empty = module.render(CONTEXT);
  assert.doesNotMatch(empty, /style="/, 'sem style inline quando nada preenchido');
  assert.match(empty, /<section class="mod-mj-glossary" data-mj-module="mod_mj_glossary" data-glossary-state="all">/);
  /* Parcial: só o preenchido aparece. */
  const partial = module.render({ ...CONTEXT, settings: { ...CONTEXT.settings, letterBg: '#010203' } });
  assert.ok(partial.includes('--mod-gloss-letter-bg:#010203'));
  assert.ok(!partial.includes('--mod-gloss-button-bg'));
  assert.ok(!partial.includes('--mod-gloss-letter-color'));
});

test('mod_mj_glossary: resolveGlossaryColors só aceita #rrggbb; inválidas viram padrão', () => {
  const resolved = resolveGlossaryColors({ letterBg: '#ABCDEF', letterColor: 'javascript:alert(1)', buttonBg: '#123', buttonColor: '#12345g', letterActiveBg: ' rgb(1,2,3)', letterHoverBg: '#a1b2c3' });
  assert.equal(resolved['--mod-gloss-letter-bg'], '#abcdef', 'hex válido normalizado');
  assert.equal(resolved['--mod-gloss-letter-hover-bg'], '#a1b2c3');
  assert.equal(resolved['--mod-gloss-button-bg'], undefined, '#rgb curto recusado');
  assert.equal(resolved['--mod-gloss-button-color'], undefined, 'hex inválido recusado');
  assert.equal(resolved['--mod-gloss-letter-color'], undefined, 'esquema javascript: recusado');
  assert.equal(resolved['--mod-gloss-letter-active-bg'], undefined, 'rgb() recusado (só type=color)');
  assert.deepEqual(resolveGlossaryColors({}), {}, 'sem parâmetros ⇒ sem vars');
});

test('mod_mj_glossary: CSS usa as variáveis com padrão; letra desabilitada distinguível', () => {
  assert.match(css, /\.mod-mj-glossary \.mod-mj-glossary__letter\s*\{[^}]*background: var\(--mod-gloss-letter-bg, transparent\)/, 'fundo da letra por variável');
  assert.match(css, /\.mod-mj-glossary \.mod-mj-glossary__letter\s*\{[^}]*color: var\(--mod-gloss-letter-color, var\(--mj-ink, #1f2933\)\)/, 'texto da letra por variável');
  assert.match(css, /\.mod-mj-glossary \.mod-mj-glossary__letter\s*\{[^}]*min-height: auto;/, 'letra define min-height contra o template');
  assert.match(css, /\.mod-mj-glossary \.mod-mj-glossary__letter\s*\{[^}]*border: 1px solid transparent;/, 'letra define a borda contra o template');
  assert.match(css, /\.mod-mj-glossary \.mod-mj-glossary__letter:hover:not\(:disabled\)\s*\{[^}]*background-color: var\(--mod-gloss-letter-hover-bg, var\(--mj-surface, #ffffff\)\)/, 'hover da letra por variável');
  assert.match(css, /\.mod-mj-glossary \.mod-mj-glossary__letter:hover:not\(:disabled\)\s*\{[^}]*color: var\(--mod-gloss-letter-hover-color, var\(--mj-ink, #1f2933\)\)/);
  assert.match(css, /\.mod-mj-glossary \.mod-mj-glossary__letter\[aria-selected="true"\]\s*\{[^}]*background-color: var\(--mod-gloss-letter-active-bg, var\(--mj-accent, #0b6e4f\)\)/, 'ativa por variável');
  assert.match(css, /\.mod-mj-glossary \.mod-mj-glossary__letter\[aria-selected="true"\]\s*\{[^}]*color: var\(--mod-gloss-letter-active-color, var\(--mj-surface, #ffffff\)\)/);
  assert.match(css, /\.mod-mj-glossary \.mod-mj-glossary__pill\s*\{[^}]*background-color: var\(--mod-gloss-button-bg, var\(--mj-surface, #ffffff\)\)/, 'fundo dos demais botões');
  assert.match(css, /\.mod-mj-glossary \.mod-mj-glossary__pill\s*\{[^}]*color: var\(--mod-gloss-button-color, var\(--mj-ink, #1f2933\)\)/);
  assert.match(css, /\.mod-mj-glossary \.mod-mj-glossary__pill\s*\{[^}]*min-height: auto;/, 'pill define min-height contra o template');
  assert.match(css, /\.mod-mj-glossary \.mod-mj-glossary__pill:hover:not\(:disabled\)\s*\{[^}]*background-color: var\(--mod-gloss-button-hover-bg, var\(--mj-surface, #ffffff\)\)/, 'hover dos demais botões');
  assert.match(css, /\.mod-mj-glossary \.mod-mj-glossary__pill:hover:not\(:disabled\)\s*\{[^}]*color: var\(--mod-gloss-button-hover-color, var\(--mj-accent, #0b6e4f\)\)/);
  /* Letra desabilitada (sem termos) continua distinguível: regra própria,
   * sem as variáveis do usuário. */
  const disabled = /\.mod-mj-glossary \.mod-mj-glossary__letter:disabled\s*\{([^}]*)\}/.exec(css);
  assert.ok(disabled, 'regra :disabled presente');
  assert.match(disabled[1], /background: transparent/, 'fundo transparente');
  assert.match(disabled[1], /color: var\(--mj-line, #d9dee5\)/, 'cinza da linha, sem var do usuário');
  assert.ok(!disabled[1].includes('--mod-gloss'), 'disabled não usa cores do usuário');
  /* Nenhuma declaração de custom property no CSS (empacotador recusa). */
  assert.doesNotMatch(css, /--mod-gloss-[a-z-]+\s*:/, 'CSS não declara custom property');
});

test('mod_mj_glossary: regra 2 do lote 4 — nenhuma regra de botão com uma classe só', () => {
  /* O template tem `.camap-v3-template button` (0,1,1); regra com uma classe
   * (0,1,0) PERDE. Toda regra que estiliza botão precisa de ≥ 2 classes. */
  const buttonSelectors = [
    '.mod-mj-glossary__pill',
    '.mod-mj-glossary__pill:hover:not(:disabled)',
    '.mod-mj-glossary__pill--active',
    '.mod-mj-glossary__pill:disabled',
    '.mod-mj-glossary__letter',
    '.mod-mj-glossary__letter:hover:not(:disabled)',
    '.mod-mj-glossary__letter:disabled',
    '.mod-mj-glossary__letter[aria-selected="true"]',
    '.mod-mj-glossary__summary',
    '.mod-mj-glossary__summary:hover'
  ];
  for (const selector of buttonSelectors) {
    assert.ok(css.includes(`.mod-mj-glossary ${selector} {`), `regra de botão ${selector} prefixada pela raiz (≥ 2 classes)`);
  }
  /* Nenhuma versão de uma classe só dessas regras sobrou no arquivo. */
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const selector of buttonSelectors) {
    assert.ok(!new RegExp(`(^|[\\n,}])${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{`).test(withoutComments), `regra de botão ${selector} sem prefixo da raiz`);
  }
});

test('mod_mj_glossary: CSS sem url(), @import, !important; seletores pela raiz', () => {
  assert.doesNotMatch(css, /url\(/i);
  assert.doesNotMatch(css, /@import/i);
  assert.doesNotMatch(css, /!important/);
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const selectors = [...withoutComments.matchAll(/([^{}]+)\{/g)].map((match) => match[1].trim()).filter((selector) => selector && !selector.startsWith('@'));
  assert.ok(selectors.length > 0);
  for (const selector of selectors) {
    for (const part of selector.split(',').map((entry) => entry.trim()).filter(Boolean)) {
      assert.ok(part.startsWith('.mod-mj-glossary'), `seletor fora da raiz: ${part}`);
    }
  }
});
