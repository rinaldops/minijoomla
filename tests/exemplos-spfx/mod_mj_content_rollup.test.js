import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const moduleDir = join(root, 'extensions', 'exemplos-spfx', 'modules', 'mod_mj_content_rollup');

const mod = await import('file://' + join(moduleDir, 'module.js').replace(/\\/g, '/'));
const {
  default: modMjContentRollup, selectArticles, formatDate,
  frameInlineStyle, rollupItemHtml, renderContentRollup
} = mod;

const xmlText = readFileSync(join(moduleDir, 'mod_mj_content_rollup.xml'), 'utf8');
const cssText = readFileSync(join(root, 'extensions', 'exemplos-spfx', 'media', 'mod_mj_content_rollup', 'css', 'content-rollup.css'), 'utf8');

const { parseJoomlaManifest } = await import('file://' + join(root, 'src', 'libraries', 'minijoomla', 'application', 'joomla-manifest.js').replace(/\\/g, '/'));

// ---------- manifest válido no parser real ----------
const descriptor = parseJoomlaManifest(xmlText, {
  baseUrl: '/sites/example/SiteAssets/packages/exemplos-spfx',
  manifestPath: 'modules/mod_mj_content_rollup/mod_mj_content_rollup.xml'
});
test('XML valido no parser real', () => {
  assert.equal(descriptor.key, 'mod_mj_content_rollup');
  assert.equal(descriptor.type, 'Module');
  assert.equal(descriptor.version, '0.5.0');
  assert.ok(descriptor.requiredFiles.some((file) => file.endsWith('modules/mod_mj_content_rollup/module.js')));
});

// ---------- defaults do XML = settings ----------
test('defaults do XML = settings do module.js', () => {
  const byName = new Map(descriptor.params.map((param) => [param.name, param.default]));
  assert.equal(byName.get('title'), modMjContentRollup.settings.title);
  assert.equal(byName.get('categoryAlias'), modMjContentRollup.settings.categoryAlias);
  assert.equal(byName.get('query'), modMjContentRollup.settings.query);
  assert.equal(byName.get('layout'), modMjContentRollup.settings.layout);
  assert.equal(String(byName.get('maxItems')), String(modMjContentRollup.settings.maxItems));
  // radio 0/1 no XML vira booleano no parser; o settings do modulo compara coerido
  assert.equal(byName.get('showBorder') ? '1' : '0', String(modMjContentRollup.settings.showBorder));
  assert.equal(byName.get('backgroundMode'), modMjContentRollup.settings.backgroundMode);
  assert.equal(byName.get('backgroundColor'), modMjContentRollup.settings.backgroundColor);
  for (const definition of modMjContentRollup.settingsSchema) {
    const xmlParam = descriptor.params.find((param) => param.name === definition.name);
    assert.ok(xmlParam, `parametro ${definition.name} existe no XML`);
    const xmlDefault = typeof xmlParam.default === 'boolean' ? (xmlParam.default ? '1' : '0') : String(xmlParam.default ?? '');
    assert.equal(xmlDefault, String(modMjContentRollup.settings[definition.name] ?? ''), `default de ${definition.name} igual`);
  }
});

// ---------- artigos de teste ----------
const CATS = [
  { id: '1', title: 'Comunicações', alias: 'comunicacoes', parentId: null },
  { id: '2', title: 'Engenharia', alias: 'engenharia', parentId: null }
];

function fixtureArticles() {
  return [
    { id: 101, title: 'Abertura das salas de colaboração', alias: 'abertura-salas', introtext: '<p>O novo andal chegou.</p>', categoryAlias: 'comunicacoes', publishUp: '2026-12-05T10:00:00Z', created: '2026-12-05T10:00:00Z', attribsJson: '' },
    { id: 102, title: 'Estratégia 2027 <script>alert(1)</script>', alias: 'estrategia-2027', introtext: 'Plano divulgado para todos.', categoryAlias: 'comunicacoes', publishUp: '2026-12-07T09:00:00Z', created: '2026-12-07T09:00:00Z', attribsJson: JSON.stringify({ urls: { urla: 'https://exemplo.invalid/plano' } }) },
    { id: 103, title: 'Ações do Comitê', alias: 'acoes-comite', introtext: 'Resumo das ações.', categoryAlias: 'engenharia', publishUp: '2026-12-01T08:00:00Z', created: '2026-12-01T08:00:00Z', attribsJson: JSON.stringify({ urls: { urla: 'javascript:alert(1)' } }) },
    { id: 104, title: 'Estratégia施行 detalhada', alias: 'estrategia-det', introtext: 'Detalhes da estratégia.', categoryAlias: 'engenharia', publishUp: '2026-12-08T07:00:00Z', created: '2026-12-08T07:00:00Z', attribsJson: '' }
  ];
}

const CONTEXT = { articleLink: (alias) => `#/article/${alias}`, timezone: 'America/Sao_Paulo', categories: CATS };

// ---------- funcoes puras ----------
test('selectArticles ordena mais recentes primeiro, filtra categoria e query sem acentos', () => {
  const filtered = selectArticles({ settings: { categoryAlias: 'comunicacoes', query: '' }, articles: fixtureArticles() });
  assert.deepEqual(filtered.map((a) => a.id), [102, 101]);
  const accent = selectArticles({ settings: { query: 'estrategia' }, articles: fixtureArticles() });
  assert.deepEqual(accent.map((a) => a.id), [104, 102]);
  const all = selectArticles({ settings: { categoryAlias: '' }, articles: fixtureArticles() });
  assert.equal(all.length, 4);
  assert.deepEqual(all.map((a) => a.id), [104, 102, 101, 103]);
});

test('selectArticles respeita maxItems limitado a 15', () => {
  const many = Array.from({ length: 20 }, (_, i) => ({ id: i, title: `A${i}`, alias: `a${i}`, categoryAlias: '', publishUp: '', created: '', introtext: '' }));
  assert.equal(selectArticles({ settings: { maxItems: '8' }, articles: many }).length, 8);
  assert.equal(selectArticles({ settings: { maxItems: '999' }, articles: many }).length, 15);
  assert.equal(selectArticles({ settings: { maxItems: '0' }, articles: many }).length, 6);
});

test('frameInlineStyle valida cores e borda', () => {
  assert.equal(frameInlineStyle({ backgroundMode: 'custom', backgroundColor: '#abc' }), 'background:#abc;border-radius:8px;padding:16px');
  assert.equal(frameInlineStyle({ backgroundMode: 'custom', backgroundColor: '#aabbcc' }), 'background:#aabbcc;border-radius:8px;padding:16px');
  assert.equal(frameInlineStyle({ backgroundMode: 'custom', backgroundColor: 'rgb(10, 20, 30)' }), 'background:rgb(10, 20, 30);border-radius:8px;padding:16px');
  assert.equal(frameInlineStyle({ backgroundMode: 'custom', backgroundColor: 'rgba(10,20,30,0.5)' }), 'background:rgba(10,20,30,0.5);border-radius:8px;padding:16px');
  // Cor invalida cai no padrao: sem fundo, sem moldura.
  assert.equal(frameInlineStyle({ backgroundMode: 'custom', backgroundColor: 'javascript:x' }), '');
  assert.equal(frameInlineStyle({ backgroundMode: 'custom', backgroundColor: 'red url(x)' }), '');
  // Moldura com fundo/borda ganha padding de 16px (computeFrameStyle do original).
  assert.equal(frameInlineStyle({ backgroundMode: 'white', showBorder: '1' }), 'background:#ffffff;border:1px solid var(--mj-line, #d9dee5);border-radius:8px;padding:16px');
  // showBorder sem fundo também ativa a moldura.
  assert.equal(frameInlineStyle({ backgroundMode: 'transparent', showBorder: '1' }), 'border:1px solid var(--mj-line, #d9dee5);border-radius:8px;padding:16px');
  assert.equal(frameInlineStyle({ backgroundMode: 'transparent' }), '');
  assert.equal(frameInlineStyle({ backgroundMode: 'custom', backgroundColor: 'invalida' }), '');
});

test('formatDate devolve vazio para data invalida, formato pt-BR para valida', () => {
  assert.equal(formatDate('', 'America/Sao_Paulo'), '');
  assert.equal(formatDate('não-data', 'America/Sao_Paulo'), '');
  assert.ok(/dez/.test(formatDate('2026-12-05T10:00:00Z', 'America/Sao_Paulo')));
});

// ---------- render ----------
test('render com cada layout e opcao', () => {
  for (const layout of ['card', 'minimal', 'bold', 'compact']) {
    const html = renderContentRollup({ settings: { ...modMjContentRollup.settings, layout }, articles: fixtureArticles(), ...CONTEXT });
    assert.ok(html.includes(`mod-mj-content-rollup--${layout}`), `layout ${layout}`);
    assert.ok(html.includes('<ul class="mod-mj-content-rollup__list">'));
    assert.ok(html.includes('data-mj-module="mod_mj_content_rollup"'));
  }
  const compact = renderContentRollup({ settings: { ...modMjContent_rollup_settings(), maxItems: '1' }, articles: fixtureArticles(), ...CONTEXT });
  const matches = compact.match(/mod-mj-content-rollup__item"/g);
  assert.equal(matches ? matches.length : 0, 1, 'maxItems limita os itens renderizados');
});

function modMjContent_rollup_settings() {
  return { ...modMjContentRollup.settings };
}

test('render sem artigos devolve string vazia', () => {
  assert.equal(renderContentRollup({ settings: modMjContentRollup.settings, articles: [], ...CONTEXT }), '');
  assert.equal(renderContentRollup({ settings: { ...modMjContentRollup.settings, categoryAlias: 'inexistente' }, articles: fixtureArticles(), ...CONTEXT }), '');
});

// ---------- cabeçalho pela nova regra (padronização, fase 2) ----------
test('cabeçalho próprio aparece só com "Título da seção" preenchido; showTitle antigo é ignorado', () => {
  // Com título preenchido, o cabeçalho aparece.
  const titled = renderContentRollup({ settings: { ...modMjContentRollup.settings }, articles: fixtureArticles(), ...CONTEXT });
  assert.ok(titled.includes('<h2 class="mod-mj-content-rollup__heading">Notícias da organização</h2>'), 'título preenchido ⇒ cabeçalho');
  // Com título vazio, não há cabeçalho.
  const empty = renderContentRollup({ settings: { ...modMjContentRollup.settings, title: '' }, articles: fixtureArticles(), ...CONTEXT });
  assert.ok(!empty.includes('<h2'), 'título vazio ⇒ sem cabeçalho');
  assert.ok(empty.includes('<ul class="mod-mj-content-rollup__list">'), 'a lista continua');
  // settings antigo com showTitle é ignorado sem quebrar: a nova regra decide
  // (o parâmetro saiu do módulo; quem tinha showTitle desligado é migrado
  // pelo coordenador esvaziando title).
  const legacyOff = renderContentRollup({ settings: { ...modMjContentRollup.settings, showTitle: '0' }, articles: fixtureArticles(), ...CONTEXT });
  assert.ok(legacyOff.includes('<h2 class="mod-mj-content-rollup__heading">'), 'showTitle antigo desligado não decide mais: título preenchido ⇒ cabeçalho');
  const legacyOffEmpty = renderContentRollup({ settings: { ...modMjContentRollup.settings, showTitle: '0', title: '' }, articles: fixtureArticles(), ...CONTEXT });
  assert.ok(!legacyOffEmpty.includes('<h2'), 'showTitle antigo com título vazio ⇒ sem cabeçalho');
});

test('showTitle saiu do XML e do module.js', () => {
  assert.ok(!xmlText.includes('showTitle'), 'o parâmetro saiu do XML');
  assert.ok(!('showTitle' in modMjContentRollup.settings), 'saiu de settings');
  assert.ok(!modMjContentRollup.settingsSchema.some((definition) => definition.name === 'showTitle'), 'saiu de settingsSchema');
  assert.ok(!readFileSync(join(moduleDir, 'module.js'), 'utf8').includes('showTitle'), 'não há mais leitura de showTitle no module.js');
});

test('escape de titulo com <script> e bloqueio de javascript: no Link A', () => {
  const html = renderContentRollup({ settings: modMjContentRollup.settings, articles: fixtureArticles(), ...CONTEXT });
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('Estratégia 2027 &lt;script&gt;'));
  assert.ok(!html.includes('javascript:'));
  assert.ok(html.includes('target="_blank"'), 'Link A externo valido abre em nova aba');
  // Link A javascript: é descartado; o item usa a rota real do artigo.
  assert.ok(html.includes('#/article/apos-comite'.replace('apos', 'acoes')));
});

test('rollupItemHtml usa categoria com titulo e data publishUp', () => {
  const item = rollupItemHtml(fixtureArticles()[0], CONTEXT, CATS);
  assert.ok(item.includes('Comunicações'), 'titulo da categoria resolvido');
  assert.ok(item.includes('href="#/article/abertura-salas"'), 'rota do artigo como destino');
});

test('imagem embutida no texto vira miniatura quando image_intro esta vazio', () => {
  const article = {
    id: 111, title: 'Divulgação com foto no texto', alias: 'divulgacao-foto-texto', categoryAlias: 'comunicacoes',
    publishUp: '2026-12-09T09:00:00Z', created: '2026-12-09T09:00:00Z', attribsJson: '',
    introtext: '<p>A carte completa. <img src="/teams/camap-agp/SiteAssets/minijoomla/uploads/img-3a9b.jpg" alt="Cartaz do evento"></p>', fulltext: ''
  };
  const item = rollupItemHtml(article, CONTEXT, CATS);
  assert.ok(item.includes('mod-mj-content-rollup__thumb'), 'miniatura renderizada');
  assert.ok(item.includes('src="/teams/camap-agp/SiteAssets/minijoomla/uploads/img-3a9b.jpg"'), 'src da primeira <img> do introtext');
});

test('image_intro declarado vence a <img> do texto', () => {
  const article = {
    id: 112, title: 'Com image_intro', alias: 'com-image-intro', categoryAlias: 'comunicacoes',
    publishUp: '2026-12-09T10:00:00Z', created: '2026-12-09T10:00:00Z',
    attribsJson: JSON.stringify({ images: { image_intro: '/uploads/capa.jpg' } }),
    introtext: '<p><img src="/uploads/no-texto.jpg" alt="ignorada"></p>', fulltext: ''
  };
  const item = rollupItemHtml(article, CONTEXT, CATS);
  assert.ok(item.includes('src="/uploads/capa.jpg"'), 'image_intro declarado vence');
  assert.ok(!item.includes('/uploads/no-texto.jpg'), '<img> do texto ignorada');
});

test('data-src nao e lido; entidades ⇒ sem miniatura; sem imagem ⇒ sem <img>', () => {
  const lazy = rollupItemHtml({
    id: 113, title: 'Só data-src', alias: 'so-data-src', categoryAlias: 'comunicacoes',
    publishUp: '2026-12-09T11:00:00Z', created: '2026-12-09T11:00:00Z', attribsJson: '',
    introtext: '<p><img data-src="/uploads/lazy.jpg" alt="tardio"></p>', fulltext: ''
  }, CONTEXT, CATS);
  assert.ok(!lazy.includes('<img'), 'data-src nunca vira miniatura');
  const hostile = rollupItemHtml({
    id: 114, title: 'Entidade hostil', alias: 'entidade-hostil', categoryAlias: 'comunicacoes',
    publishUp: '2026-12-09T12:00:00Z', created: '2026-12-09T12:00:00Z', attribsJson: '',
    introtext: '<p><img src="&#106;avascript:alert(1)" alt="x"></p>', fulltext: ''
  }, CONTEXT, CATS);
  assert.ok(!hostile.includes('<img'), 'entidade decodificada e recusada pelo safeUrl');
  const none = rollupItemHtml({
    id: 115, title: 'Sem imagem', alias: 'sem-imagem', categoryAlias: 'comunicacoes',
    publishUp: '2026-12-09T13:00:00Z', created: '2026-12-09T13:00:00Z', attribsJson: '',
    introtext: 'Somente texto.', fulltext: ''
  }, CONTEXT, CATS);
  assert.ok(!none.includes('<img'), 'sem imagem real nao renderiza <img>');
});

test('introtext vazio cai no fulltext para a miniatura', () => {
  const item = rollupItemHtml({
    id: 116, title: 'Foto no fulltext', alias: 'foto-fulltext', categoryAlias: 'comunicacoes',
    publishUp: '2026-12-09T14:00:00Z', created: '2026-12-09T14:00:00Z', attribsJson: '',
    introtext: '', fulltext: '<p><img src="/uploads/full.jpg" alt="Do texto completo"></p>'
  }, CONTEXT, CATS);
  assert.ok(item.includes('src="/uploads/full.jpg"'), 'primeira <img> do fulltext');
});

// ---------- CSS ----------
test('CSS sem url(, @import, !important; seletores comecam pela raiz', () => {
  assert.ok(!cssText.includes('url('));
  assert.ok(!cssText.includes('@import'));
  assert.ok(!cssText.includes('!important'));
  for (const line of cssText.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('/*') || trimmed.startsWith('*') || trimmed.startsWith('//') || trimmed === '}' || trimmed === '},') continue;
    if (trimmed.endsWith('{')) {
      const selector = trimmed.replace(/\{$/, '').trim();
      if (selector) assert.ok(selector.startsWith('.mod-mj-content-rollup'), `seletor fora da raiz: ${selector}`);
    }
  }
});
