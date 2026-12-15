/*
 * Testes autocontidos da extensão `camap-v3-category-cards` — mesmo
 * padrão de autocontenção do pacote `camap-v3` (ver ../../index.js):
 * não depende de nada em web-devs/MINIJOOMLA/.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { renderCategoryCards, categoryCardsModule } from '../../../../src/modules/mod_category_cards/mod_category_cards.js';

const DEFAULT_LIMIT_FOR_TEST = categoryCardsModule.settings.limit;

export async function runCategoryCardsTests() {
  // Módulo vazio (sem artigos na categoria): mensagem de estado vazio, não string vazia.
  assert.match(renderCategoryCards({ settings: { category: 'gerencias' }, articles: [] }), /Nenhum artigo nesta categoria\./);
  assert.match(renderCategoryCards(), /Nenhum artigo nesta categoria\./, 'No context at all still renders the empty state, never throws');

  const articles = [
    { alias: 'a-1', title: 'Primeiro', categoryAlias: 'gerencias', introtext: '<p>Resumo <strong>A</strong>.</p>', publishUp: '2026-01-01' },
    { alias: 'a-2', title: 'Segundo', categoryAlias: 'gerencias', introtext: '<p>Resumo B.</p>', publishUp: '2026-03-01' },
    { alias: 'a-3', title: 'Outra categoria', categoryAlias: 'noticias', introtext: 'Fora do filtro', publishUp: '2026-02-01' },
    { alias: '', title: 'Sem alias', categoryAlias: 'gerencias', introtext: 'Descartado', publishUp: '2026-04-01' }
  ];

  // ---- Modo lista (settings.category) ----

  // Filtra por category, descarta itens sem alias/categoria diferente, ordena por publishUp desc.
  const html = renderCategoryCards({ settings: { category: 'gerencias' }, articles, articleLink: (alias) => `#/article/${alias}` });
  assert.doesNotMatch(html, /Outra categoria|Sem alias/);
  const firstIndex = html.indexOf('Segundo');
  const secondIndex = html.indexOf('Primeiro');
  assert.ok(firstIndex > -1 && secondIndex > -1 && firstIndex < secondIndex, 'Most recent publishUp (Segundo) renders before the older one (Primeiro)');
  assert.match(html, /<a class="camap-v3-category-cards__card" href="#\/article\/a-2"><strong>Segundo<\/strong><div class="camap-v3-category-cards__summary"><p>Resumo B\.<\/p><\/div><span class="camap-v3-category-cards__arrow" aria-hidden="true">→<\/span><\/a>/, 'CARDS-02: o introtext vira blocos (p/ul/ol) dentro de __summary, tags do artigo nunca aparecem');
  assert.doesNotMatch(html, /camap-v3-category-cards__number/, 'numbered defaults to false — no number spans without settings.numbered');

  // numbered: true adiciona os números 01/02/...
  const numbered = renderCategoryCards({ settings: { category: 'gerencias', numbered: true }, articles, articleLink: (alias) => `#/article/${alias}` });
  assert.match(numbered, /<span class="camap-v3-category-cards__number">01<\/span>/);
  assert.match(numbered, /<span class="camap-v3-category-cards__number">02<\/span>/);

  // Sem category configurada: nenhum filtro, todos os artigos com alias entram.
  const noCategory = renderCategoryCards({ settings: {}, articles, articleLink: (alias) => `#/article/${alias}` });
  assert.match(noCategory, /Primeiro/);
  assert.match(noCategory, /Outra categoria/);
  assert.doesNotMatch(noCategory, /Sem alias/, 'Items without alias are always discarded, regardless of category filter');

  // limit: corta na quantidade configurada (min 1, max MAX_ITEMS=12).
  const manyArticles = Array.from({ length: 20 }, (_, i) => ({ alias: `m-${i}`, title: `Item ${i}`, categoryAlias: 'x', introtext: '', publishUp: `2026-01-${String(i + 1).padStart(2, '0')}` }));
  const limited = renderCategoryCards({ settings: { category: 'x', limit: 3 }, articles: manyArticles });
  assert.equal((limited.match(/<a class="camap-v3-category-cards__card"/g) ?? []).length, 3);
  const overLimit = renderCategoryCards({ settings: { category: 'x', limit: 999 }, articles: manyArticles });
  assert.equal((overLimit.match(/<a class="camap-v3-category-cards__card"/g) ?? []).length, 12, 'limit is capped at MAX_ITEMS (12), never unbounded');
  const zeroLimit = renderCategoryCards({ settings: { category: 'x', limit: 0 }, articles: manyArticles });
  assert.equal((zeroLimit.match(/<a class="camap-v3-category-cards__card"/g) ?? []).length, DEFAULT_LIMIT_FOR_TEST, 'limit: 0 is falsy, falls back to the module default (5), never 0 cards');

  // eyebrow/heading: só renderizam quando configurados, nunca vazios.
  const withChrome = renderCategoryCards({ settings: { category: 'gerencias', eyebrow: 'Gerências', heading: 'Conheça a estrutura' }, articles });
  assert.match(withChrome, /<span class="camap-v3-category-cards__eyebrow">Gerências<\/span>/);
  assert.match(withChrome, /<h2 class="camap-v3-category-cards__heading">Conheça a estrutura<\/h2>/);
  const withoutChrome = renderCategoryCards({ settings: { category: 'gerencias' }, articles });
  assert.doesNotMatch(withoutChrome, /camap-v3-category-cards__eyebrow|camap-v3-category-cards__heading/);

  /*
   * Cabeçalho de seção (`.section-heading`, protótipo linhas 139-140): títulos
   * à esquerda, texto de apoio à direita. O cabeçalho só existe se houver pelo
   * menos um dos três campos; o parágrafo só existe com `intro`.
   */
  const withIntro = renderCategoryCards({ settings: { category: 'gerencias', eyebrow: 'Gerências', heading: 'Conheça a estrutura', intro: 'Texto de apoio ao lado do título.' }, articles });
  assert.match(withIntro, /<div class="camap-v3-category-cards__header"><div class="camap-v3-category-cards__titles"><span class="camap-v3-category-cards__eyebrow">Gerências<\/span><h2 class="camap-v3-category-cards__heading">Conheça a estrutura<\/h2><\/div><p class="camap-v3-category-cards__intro">Texto de apoio ao lado do título\.<\/p><\/div>/, 'header wraps titles and intro in the documented order');

  // Sem `intro` não há `<p>`; mas o cabeçalho continua existindo por causa do título.
  const withoutIntro = renderCategoryCards({ settings: { category: 'gerencias', heading: 'Conheça a estrutura' }, articles });
  assert.doesNotMatch(withoutIntro, /camap-v3-category-cards__intro/, 'no intro parameter means no support paragraph at all');
  assert.match(withoutIntro, /<div class="camap-v3-category-cards__header"><div class="camap-v3-category-cards__titles"><h2 class="camap-v3-category-cards__heading">Conheça a estrutura<\/h2><\/div><\/div>/, 'the header still exists for the title alone');

  // Só `intro` (sem eyebrow nem heading): o cabeçalho existe com o parágrafo sozinho.
  const introOnly = renderCategoryCards({ settings: { category: 'gerencias', intro: 'Só o texto de apoio.' }, articles });
  assert.match(introOnly, /<div class="camap-v3-category-cards__header"><p class="camap-v3-category-cards__intro">Só o texto de apoio\.<\/p><\/div>/, 'intro alone still opens the header, without an empty titles wrapper');
  assert.doesNotMatch(introOnly, /camap-v3-category-cards__titles/, 'no titles wrapper without eyebrow or heading');

  // Sem nenhum dos três não há cabeçalho algum.
  const noHeader = renderCategoryCards({ settings: { category: 'gerencias' }, articles });
  assert.doesNotMatch(noHeader, /camap-v3-category-cards__header/, 'without eyebrow, heading and intro there is no section header at all');

  // `intro` é texto de instância: passa por escapeHtml como o título.
  const unsafeIntro = renderCategoryCards({ settings: { category: 'gerencias', heading: 'T', intro: '<script>alert(1)</script>' }, articles });
  assert.doesNotMatch(unsafeIntro, /<script>/);
  assert.match(unsafeIntro, /<p class="camap-v3-category-cards__intro">&lt;script&gt;alert\(1\)&lt;\/script&gt;<\/p>/, 'the intro paragraph escapes instance HTML instead of injecting it');

  // CARDS-02: NÃO existe mais corte nem "…" — o texto integral aparece no card.
  const longText = 'x'.repeat(458);
  const longIntro = `<p>${longText}</p>`;
  const longSummary = renderCategoryCards({ settings: { category: 'y' }, articles: [{ alias: 'long', title: 'Longo', categoryAlias: 'y', introtext: longIntro, publishUp: '2026-01-01' }] });
  assert.doesNotMatch(longSummary, /…/, 'CARDS-02: a elipse do corte antigo não existe mais');
  assert.match(longSummary, new RegExp(`<p>${'x'.repeat(458)}</p>`), 'CARDS-02: um texto de 458 caracteres aparece inteiro, sem "…"');
  const unicodeSummary = renderCategoryCards({ articles: [{ alias: 'unicode', introtext: '<p>' + 'x'.repeat(158) + '😀' + 'yz</p>' }] });
  assert.match(unicodeSummary, /<p>x{158}😀yz<\/p>/, 'Texto integral preserva caracteres Unicode suplementares');

  // CARDS-02: parágrafos e listas — o introtext em blocos, na ordem.
  const body = '<p>Responsável pela implantação.</p><p>Possui as seguintes gerências setoriais:</p><ul><li>A</li><li>B</li></ul>';
  const bodyHtml = renderCategoryCards({ settings: { category: 'body' }, articles: [{ alias: 'body', title: 'Blocos', categoryAlias: 'body', introtext: body, publishUp: '2026-01-01' }] });
  assert.match(bodyHtml, /<div class="camap-v3-category-cards__summary"><p>Responsável pela implantação\.<\/p><p>Possui as seguintes gerências setoriais:<\/p><ul><li>A<\/li><li>B<\/li><\/ul><\/div>/, 'CARDS-02: 2 <p> e 1 <ul> com 2 <li>, na ordem');

  // CARDS-02: <br> gera nova linha (unida na saída por <br>);
  // entidades (&ccedil;, &atilde;, &nbsp;, &#231;) são decodificadas;
  // <strong>/<span data-…> dentro de <li> são descartados, o texto fica.
  const inlineBody = '<p>Linha 1<br>Linha 2</p><ul><li>Facilita&ccedil;&atilde;o&nbsp;de &#231;<strong>negrito</strong></li><li><span data-ccp-props="{&quot;x&quot;:0}">Comunicação</span></li></ul>';
  const inlineHtml = renderCategoryCards({ settings: { category: 'inline' }, articles: [{ alias: 'inline', title: 'Inline', categoryAlias: 'inline', introtext: inlineBody, publishUp: '2026-01-01' }] });
  assert.match(inlineHtml, /<p>Linha 1<br>Linha 2<\/p>/, '<br> gera uma nova linha no parágrafo');
  assert.match(inlineHtml, /<li>Facilitação de çnegrito<\/li>/, 'entidades decodificadas e tags inline descartadas com o texto interno preservado');
  assert.match(inlineHtml, /<li>Comunicação<\/li>/, '<span data-…> dentro de <li> é descartado, o texto fica');
  const inlineSummaryOnly = (inlineHtml.match(/<div class="camap-v3-category-cards__summary">[\s\S]*?<\/div>/) ?? [''])[0];
  assert.doesNotMatch(inlineSummaryOnly, /data-ccp-props|<strong|<span/, 'nenhuma tag/atributo do artigo sobrevive ao resumo');

  // CARDS-02: introtext vazio ou nulo não emite o elemento __summary.
  const emptySummary = renderCategoryCards({ settings: { category: 'gerencias' }, articles: [{ alias: 'empty', title: 'Sem texto', categoryAlias: 'gerencias', introtext: '', publishUp: '2026-01-01' }, { alias: 'null', title: 'Nulo', categoryAlias: 'gerencias', introtext: null, publishUp: '2026-01-01' }, { alias: 'blank', title: 'Só espaços', categoryAlias: 'gerencias', introtext: '   ', publishUp: '2026-01-01' }] });
  assert.doesNotMatch(emptySummary, /camap-v3-category-cards__summary/, 'introtext vazio/nulo/sem texto não gera __summary');

  // Escape de HTML: título/resumo nunca injetam markup não controlado (XSS).
  const unsafeArticles = [{ alias: 'unsafe', title: '<script>alert(1)</script>', categoryAlias: 'z', introtext: '<img src=x onerror=alert(2)>Texto', publishUp: '2026-01-01' }];
  const unsafe = renderCategoryCards({ settings: { category: 'z' }, articles: unsafeArticles, articleLink: (alias) => `#/article/${alias}` });
  assert.doesNotMatch(unsafe, /<script>|onerror=/);
  assert.match(unsafe, /&lt;script&gt;/);
  assert.match(unsafe, /<div class="camap-v3-category-cards__summary"><p>Texto<\/p><\/div>/, 'CARDS-02: img é descartada por inteiro, o texto vira bloco de parágrafo');

  /*
   * CARDS-02, ordem 06 (scanner linear) — allowlist de SAÍDA: extrai todas as
   * tags do HTML do resumo e exige que só existam `<div class="…__summary">`,
   * `p`, `ul`, `ol`, `li` e `br`, sem nenhum atributo além daquela classe.
   * Texto ESCAPADO pode conter "onerror"/"javascript:" legitimamente (achado
   * 3 do Revisor), então a segurança é sobre a ESTRUTURA das tags, não sobre
   * a string inteira.
   */
  const SUMMARY_ALLOWED_TAG = /^<div class="camap-v3-category-cards__summary">$|^<\/div>$|^<\/?(?:p|ul|ol|li)>$|^<br>$/;
  const assertSummaryTagsAllowed = (html, label) => {
    const summary = (html.match(/<div class="camap-v3-category-cards__summary">[\s\S]*?<\/div>/) ?? [''])[0];
    for (const tag of [...summary.matchAll(/<[^>]*>/g)].map((m) => m[0])) {
      assert.ok(SUMMARY_ALLOWED_TAG.test(tag), `${label}: tag fora da allowlist no resumo: ${tag}`);
    }
  };
  const summaryOf = (html) => (html.match(/<div class="camap-v3-category-cards__summary">[\s\S]*?<\/div>/) ?? [''])[0];
  const renderIntro = (introtext) => renderCategoryCards({ articles: [{ alias: 'adv', title: 'Adv', categoryAlias: 'adv', introtext, publishUp: '2026-01-01' }] });

  /*
   * Casos adversariais do Revisor (ordem 06, achados 1-6) com a SAÍDA EXATA
   * esperada do conteúdo do resumo.
   */
  const adversarial = [
    /* aspas com `>` em atributo: a tag inteira sai, só o texto fica (achado 4) */
    ['<a title="a>b" href="javascript:alert(1)">Texto</a>', '<p>Texto</p>'],
    ['<img title="a>b" src=x onerror=alert(1)>Texto', '<p>Texto</p>'],
    /* script aberto: nada depois da abertura vira texto (achado 5) */
    ['Antes<script>alert(1)', '<p>Antes</p>'],
    ['Antes<style>body{color:red}', '<p>Antes</p>'],
    /* comentário aberto é removido por inteiro (achado 5) */
    ['Antes<!-- segredo <img src=x onerror=alert(1)', '<p>Antes</p>'],
    ['Antes<!-- segredo -->Depois', '<p>AntesDepois</p>'],
    /* img sem `>`: descartada até o fim, nada do resto vira texto */
    ['Antes<img src=x onerror=alert(1)', '<p>Antes</p>'],
    /* `<` solto é texto (achado 6) */
    ['Antes < depois', '<p>Antes &lt; depois</p>'],
    ['3 < 5 e 7 > 2', '<p>3 &lt; 5 e 7 &gt; 2</p>'],
    ['<p>3 &lt; 5 e 7 &gt; 2</p>', '<p>3 &lt; 5 e 7 &gt; 2</p>'],
    /* li órfão seguido de bloco: a lista implícita encerra no bloco (achado 2) */
    ['<li>A</li><p>Depois</p>', '<ul><li>A</li></ul><p>Depois</p>'],
    /* R06-1: itens órfãos CONSECUTIVOS — nenhum pode se perder */
    ['<li>A</li><li>B</li><p>Depois</p>', '<ul><li>A</li><li>B</li></ul><p>Depois</p>'],
    /* R06-1: implícita + explícita — A, B e C presentes, na ordem */
    ['<li>A</li><li>B</li><ul><li>C</li></ul>', '<ul><li>A</li><li>B</li></ul><ul><li>C</li></ul>'],
    /* lista aninhada achatada, ordem preservada */
    ['<ul><li>A<ol><li>B</li></ol>C</li><li>D</li></ul>', '<ul><li>A</li><li>B</li><li>C</li><li>D</li></ul>'],
    /* lista aberta: fechada no fim */
    ['<ul><li>A<li>B', '<ul><li>A</li><li>B</li></ul>'],
    /* script fechado: sai por inteiro com o texto ao redor */
    ['<p>Antes<script>alert(1)</script>Depois</p>', '<p>AntesDepois</p>'],
    /* tag fragmentada: cada `<scr` vira texto só pela parte após a tag interna */
    ['<scr<script>ipt>alert(1)</scr<script>ipt>', '<p>ipt&gt;alert(1)ipt&gt;</p>'],
    /* R06-2: U+0130 (İ) antes de rawtext — `toLowerCase()` expansivo desalinha
     * índices e apagava o texto seguinte; os 50 İ ficam intactos */
    ['İ'.repeat(50) + '<script>SEGREDO</script><p>Fim</p>', '<p>' + 'İ'.repeat(50) + '</p><p>Fim</p>'],
    ['İ'.repeat(50) + '<style>SEGREDO</style><p>Fim</p>', '<p>' + 'İ'.repeat(50) + '</p><p>Fim</p>'],
    /* R06-2: İ DENTRO do rawtext também é consumido */
    ['<script>İİ</script><p>Fim</p>', '<p>Fim</p>'],
    /* R06-3: prefixo `</scriptx>` NÃO fecha rawtext; o SEGREDO continua dentro */
    ['<script>A</scriptx>SEGREDO</script><p>Fim</p>', '<p>Fim</p>'],
    ['<style>A</stylex>SEGREDO</style><p>Fim</p>', '<p>Fim</p>'],
    /* R06-3: fechamentos válidos — `<`, `>`, `/` e espaço HTML após o nome */
    ['<script>x</SCRIPT ><p>Fim</p>', '<p>Fim</p>'],
    ['<script>x</script/><p>Fim</p>', '<p>Fim</p>'],
    ['<script>x</script\n><p>Fim</p>', '<p>Fim</p>'],
    /* entidades: decodificadas e re-escapadas, nunca tags reais */
    ['&lt;script&gt;alert(1)&lt;/script&gt;', '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>'],
    ['&amp;lt;script&amp;gt;', '<p>&amp;lt;script&amp;gt;</p>']
  ];
  for (const [introtext, expectedSummary] of adversarial) {
    const html = renderIntro(introtext);
    assert.equal(summaryOf(html), `<div class="camap-v3-category-cards__summary">${expectedSummary}</div>`, `caso adversarial "${introtext}": saída exata`);
    assertSummaryTagsAllowed(html, `adversarial ${introtext}`);
  }
  /* caso vazio continua sem elemento. */
  assert.doesNotMatch(renderIntro(null), /camap-v3-category-cards__summary/, 'introtext nulo não gera __summary');

  /*
   * XSS clássico: também valem com o scanner novo, agora verificados pela
   * allowlist de estrutura (texto escapado pode conter os nomes).
   */
  const xssCases = [
    '<p><script>alert(1)</script>Depois do script</p>',
    '<p><img src=x onerror=alert(1)>Legenda</p>',
    '<p><a href="javascript:alert(1)">x</a></p>',
    '<p>"><svg onload=alert(1)>fora</p>',
    '<p>&lt;script&gt;alert(1)&lt;/script&gt; escapado como texto</p>'
  ];
  for (const introtext of xssCases) {
    const html = renderIntro(introtext);
    assertSummaryTagsAllowed(html, `xss ${introtext}`);
    assert.doesNotMatch(html, /<img|<script|<svg|onload/i, `nenhuma tag perigosa vira elemento real: ${introtext}`);
  }

  /*
   * Desempenho (achado 1 — ReDoS; R06-4): entradas adversariais grandes têm
   * de terminar rápido com o scanner de passagem única. Medição robusta: 2
   * execuções de aquecimento, MEDIANA de 5 para cada caso, tetos
   * conservadores (200 KiB < 250 ms; mistura válida de 1 MiB < 1500 ms).
   * Nada de menor tempo nem orçamento removido.
   */
  const perf = (await import('node:perf_hooks')).performance;
  const medianOf = (renderer, raw) => {
    renderer(raw); /* warmup 1 */
    renderer(raw); /* warmup 2 */
    const times = [];
    for (let i = 0; i < 5; i += 1) {
      const start = perf.now();
      renderer(raw);
      times.push(perf.now() - start);
    }
    times.sort((a, b) => a - b);
    return times[2];
  };
  const adversarialInputs = {
    '< repetido': '<',
    '<a repetido': '<a ',
    '<!-- repetido': '<!--',
    '<script> repetido': '<script>',
    '<a title=" repetido': '<a title="',
    '<li repetido': '<li>'
  };
  for (const [label, pattern] of Object.entries(adversarialInputs)) {
    const raw = pattern.repeat(Math.ceil(204800 / pattern.length)).slice(0, 204800);
    const median = medianOf(renderIntro, raw);
    assert.ok(median < 250, `${label} (200 KiB) mediana < 250 ms: ${median.toFixed(2)}ms`);
  }
  /*
   * R06-4: MISTURA VÁLIDA totalmente fechada (~1 MiB) — parágrafos, listas,
   * links com atributos entre aspas, script/style E comentários FECHADOS,
   * terminando em SENTINEL_FINAL. Prova de processamento INTEGR: o sentinel
   * aparece na saída e o número de <li>/<p> é o esperado. Aspas abertas
   * ficam como caso SEPARADO (acima, no orçamento adversarial).
   */
  const validPattern = '<p>á &lt; y</p><ul><li>A</li><li>B</li></ul><a title="a>b">y</a><script>x</script><style>x</style><!-- x -->';
  const repetitions = Math.floor((1048576 - '<p>SENTINEL_FINAL</p>'.length) / validPattern.length);
  const validRaw = validPattern.repeat(repetitions) + '<p>SENTINEL_FINAL</p>';
  const validMedian = medianOf(renderIntro, validRaw);
  const validHtml = renderIntro(validRaw);
  const validSummary = summaryOf(validHtml);
  assert.ok(validSummary.includes('SENTINEL_FINAL'), 'a mistura válida de 1 MiB atravessa o conteúdo inteiro: sentinel presente');
  assert.equal((validSummary.match(/<li>/g) ?? []).length, repetitions * 2, `mistura válida: ${repetitions} repetições × 2 <li> cada, nenhum item perdido`);
  assert.ok((validSummary.match(/<p>/g) ?? []).length >= repetitions * 2, 'mistura válida: todos os parágrafos processados');
  assert.ok(validMedian < 1500, `mistura válida (1 MiB) mediana < 1500 ms: ${validMedian.toFixed(2)}ms`);
  assertSummaryTagsAllowed(validHtml, 'mistura válida 1 MiB');

  // Entidades HTML nomeadas/numéricas do TinyMCE (ex. "&ccedil;", "&atilde;", "&#231;")
  // são decodificadas para o caractere acentuado real ANTES do escape final —
  // nunca re-escapadas como "&amp;ccedil;" (mojibake real reportado pelo
  // usuário, confirmado só na Home/módulo, nunca na página de artigo).
  const entityArticles = [{ alias: 'ent', title: 'Título', categoryAlias: 'ent', introtext: '<p>Governan&ccedil;a, portf&oacute;lio, desempenho e integra&ccedil;&atilde;o. Tamb&#233;m com entidade num&#233;rica.</p>', publishUp: '2026-01-01' }];
  const entityHtml = renderCategoryCards({ settings: { category: 'ent' }, articles: entityArticles });
  assert.match(entityHtml, /<p>Governança, portfólio, desempenho e integração\. Também com entidade numérica\.<\/p>/);
  assert.doesNotMatch(entityHtml, /&amp;ccedil;|&amp;atilde;|&amp;#233;/, 'Named/numeric HTML entities are never double-escaped into literal mojibake');
  const invalidEntityHtml = renderCategoryCards({ articles: [{ alias: 'invalid', introtext: '<p>&#999999999999999999999; &#x110000; &#xD800; &#0; &#xE9;</p>' }] });
  assert.match(invalidEntityHtml, /<p>&amp;#999999999999999999999; &amp;#x110000; &amp;#xD800; &amp;#0; é<\/p>/);

  // safeUrl nunca deixa um esquema perigoso vazar para o href.
  const unsafeLink = renderCategoryCards({ settings: { category: 'w' }, articles: [{ alias: 'x', title: 'X', categoryAlias: 'w', publishUp: '2026-01-01' }], articleLink: () => 'javascript:alert(1)' });
  assert.doesNotMatch(unsafeLink, /javascript:/i);
  assert.match(unsafeLink, /href="#"/);

  // ---- Modo vitrine (settings.categories) ----

  const showcaseArticles = [
    { alias: 'ger-1-old', title: 'Planejamento (antigo)', categoryAlias: 'planejamento', introtext: 'Versão antiga', publishUp: '2025-01-01' },
    { alias: 'ger-1-new', title: 'Planejamento e Controle Integrado', categoryAlias: 'planejamento', introtext: 'Governança, portfólio, desempenho e integração.', publishUp: '2026-01-01' },
    { alias: 'ger-2', title: 'Implantação de Projetos de Poços', categoryAlias: 'implantacao', introtext: 'Marlim, Roncador, Jubarte.', publishUp: '2026-01-01' },
    { alias: 'ger-3-no-alias', title: 'Descartado', categoryAlias: 'vazia', introtext: '', publishUp: '2026-01-01' }
  ];
  const showcase = renderCategoryCards({
    settings: { categories: 'planejamento,implantacao,vazia-sem-artigo', numbered: true, eyebrow: 'Gerências', heading: 'Conheça a estrutura do CAMAP-AGP' },
    articles: showcaseArticles, articleLink: (alias) => `#/article/${alias}`
  });
  // 1 card por categoria (o mais recente), categoria sem artigo é omitida — não gera card vazio.
  assert.equal((showcase.match(/<a class="camap-v3-category-cards__card/g) ?? []).length, 2, 'Showcase mode renders exactly 1 card per category with an article; categories without one are omitted, not empty cards');
  assert.match(showcase, /Planejamento e Controle Integrado/, 'Showcase mode picks the most recent article per category, discarding the older one');
  assert.doesNotMatch(showcase, /Planejamento \(antigo\)/);
  assert.match(showcase, /<span class="camap-v3-category-cards__number">01<\/span>[\s\S]*<strong>Planejamento e Controle Integrado/, 'Card order follows the categories list order, not publishUp, in showcase mode');
  assert.match(showcase, /<span class="camap-v3-category-cards__number">02<\/span>[\s\S]*<strong>Implantação de Projetos de Poços/);

  // categories tem precedência sobre category quando ambos presentes.
  const precedence = renderCategoryCards({ settings: { category: 'implantacao', categories: 'planejamento' }, articles: showcaseArticles });
  assert.match(precedence, /Planejamento e Controle Integrado/);
  assert.doesNotMatch(precedence, /Implantação de Projetos de Poços/, 'categories takes precedence over category — list mode is never mixed with showcase mode');

  // highlightCategories: card--highlight só nos aliases listados (Agenda/Avisos — "avisos" com destaque).
  const agendaArticles = [
    { alias: 'agenda-1', title: 'Calendário de eventos', categoryAlias: 'agenda', introtext: 'Reuniões | Capacitações | Eventos', publishUp: '2026-01-01' },
    { alias: 'avisos-1', title: 'Avisos de prazos', categoryAlias: 'avisos', introtext: 'Comunicados e datas importantes', publishUp: '2026-01-01' }
  ];
  const agenda = renderCategoryCards({ settings: { categories: 'agenda,avisos', highlightCategories: 'avisos', eyebrow: 'Agenda e avisos' }, articles: agendaArticles, articleLink: (alias) => `#/article/${alias}` });
  assert.match(agenda, /<a class="camap-v3-category-cards__card" href="#\/article\/agenda-1">/, 'agenda card has no highlight class');
  assert.match(agenda, /<a class="camap-v3-category-cards__card camap-v3-category-cards__card--highlight" href="#\/article\/avisos-1">/, 'avisos card has the highlight class');

  /*
   * A Agenda/Avisos precisa receber a classe `camap-v3-agenda` para ter o
   * tratamento próprio da referência (bordas esquerdas de 10px). O host só
   * envelopa com a classe da instância quando `moduleClass` está em
   * settingsJson, o que exigiria configurar a instância fora do pacote; por
   * isso o próprio módulo se marca, usando `highlightCategories` como
   * discriminador (só a Agenda o usa). Regressão: sem esta classe, todo o
   * bloco `.camap-v3-agenda` do template.css deixa de aplicar em silêncio —
   * foi exatamente o que aconteceu na primeira versão desta rodada.
   */
  assert.match(agenda, /<div class="camap-v3-category-cards camap-v3-agenda">/, 'agenda instance self-tags with the camap-v3-agenda class');
  // Vitrine sem `highlightCategories` (Gerências): o discriminador real da
  // auto-marcação é `highlightCategories`, então usar categorias próprias com
  // artigos correspondentes — reaproveitar `agendaArticles` aqui devolveria
  // estado vazio, porque a vitrine omite categorias sem artigo.
  const gerenciasArticles = [
    { alias: 'ger-1', title: 'Gerência de Planejamento', categoryAlias: 'a', introtext: 'Planejamento e controle', publishUp: '2026-01-01' },
    { alias: 'ger-2', title: 'Gerência de Operações', categoryAlias: 'b', introtext: 'Operação e manutenção', publishUp: '2026-01-01' }
  ];
  const gerencias = renderCategoryCards({ settings: { categories: 'a,b', eyebrow: 'Gerências' }, articles: gerenciasArticles });
  assert.match(gerencias, /<div class="camap-v3-category-cards">/, 'non-agenda showcase keeps the plain wrapper');
  assert.doesNotMatch(gerencias, /camap-v3-agenda/, 'non-agenda showcase never self-tags as agenda');

  /*
   * Rótulo do cartão da agenda (protótipo linha 175,
   * `.event-card > div:nth-child(2) > span`): mostra o nome da categoria.
   *
   * O contrato de artigo que o host entrega ao módulo NÃO tem esse campo.
   * `MINIJOOMLA/src/libraries/minijoomla/index.js:322` monta `context.articles`
   * com `withCategoryAlias` (index.js:121-125), que só acrescenta
   * `categoryAlias` — o alias, nunca o nome de exibição. A origem,
   * `spmiddle-repositories.js:33-58` (ARTICLE_MAPPING), mapeia apenas
   * `categoryId: 'CategoryId'`. O nome só existe em
   * `application/content-service.js:111-120`, e apenas no caminho de página
   * de artigo único (`content.article()`) — não no contexto de lista que
   * alimenta este módulo.
   *
   * Exibir o alias seria mostrar um identificador interno no lugar do nome,
   * então o rótulo é OMITIDO. O CSS mantém a regra pronta para quando o
   * contrato expuser o nome. Estes testes travam essa decisão.
   */
  assert.doesNotMatch(agenda, /camap-v3-category-cards__label/, 'the agenda label is omitted: the article contract has no category name to show, and the alias is never displayed as a substitute');
  assert.doesNotMatch(gerencias, /camap-v3-category-cards__label/, 'the label never appears outside agenda mode either');
  assert.doesNotMatch(renderCategoryCards({ settings: { category: 'gerencias' }, articles }), /camap-v3-category-cards__label/, 'list mode never renders the agenda label');

  /*
   * Seletor da "meta" da agenda (protótipo L177, `.event-card span` logo após o
   * `<h3>`). Desde a CARDS-02 o resumo é o `__summary` (div com p/ul/ol, não
   * mais um span de texto corrido): o CSS usa `.camap-v3-category-cards.camap-v3-agenda
   * .camap-v3-category-cards__card > strong + .camap-v3-category-cards__summary`.
   * O combinador `strong + …` só atinge o irmão imediatamente seguinte, então
   * um futuro `__label` — emitido ANTES do `<strong>` — fica fora. NÃO sobra
   * nenhum seletor `span:not(__number)` do resumo cortado antigo.
   */
  const metaSelector = '.camap-v3-category-cards.camap-v3-agenda .camap-v3-category-cards__card > strong + .camap-v3-category-cards__summary';
  const labelCssText = await readFile(new URL('../../../../src/media/mod_category_cards/css/category-cards.css', import.meta.url), 'utf8');
  assert.ok(labelCssText.includes(metaSelector), 'CARDS-02: a meta da agenda aponta para __summary, o irmão imediato do strong');
  assert.doesNotMatch(labelCssText, /span:not\(\.camap-v3-category-cards__number\)/, 'nenhum seletor do resumo cortado antigo sobra no CSS');
  const agendaBodies = labelCssText.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(agendaBodies, /camap-v3-agenda[^{]*span:not\(\.camap-v3-category-cards__number\)[^{]*\{/, 'no agenda-scoped rule uses the over-broad span:not(__number) selector');
  // Estrutura sintética: `__label` + `<strong>` + resumo. O rótulo precede o
  // `<strong>`; o resumo (agora um div __summary) é o irmão imediatamente
  // seguinte.
  const labelCard = '<a class="camap-v3-category-cards__card" href="#"><span class="camap-v3-category-cards__label">Agenda</span><strong>Título</strong><div class="camap-v3-category-cards__summary"><p>Resumo do cartão</p></div></a>';
  assert.match(labelCard, /<span class="camap-v3-category-cards__label">[^<]*<\/span><strong>/, 'the label sits before the strong, never immediately after it');
  assert.match(labelCard, /<\/strong><div class="camap-v3-category-cards__summary">/, 'the summary is the block immediately after the strong, so strong + __summary hits it');
  const metaTarget = /<strong>[^<]*<\/strong>\s*<div class="camap-v3-category-cards__summary">/;
  assert.ok(metaTarget.test(labelCard.slice(labelCard.indexOf('<strong>'))), 'the strong + __summary pattern resolves to the summary, not the label');

  // A coluna de data da referência (`.event-date`, 58px) também fica de fora:
  // o modelo de artigo não tem data de evento e `publishUp` não é substituto.

  // Modo vitrine com todas as categorias vazias (sem artigo nenhuma): estado vazio, não card vazio.
  assert.match(renderCategoryCards({ settings: { categories: 'inexistente-a,inexistente-b' }, articles: showcaseArticles }), /Nenhum artigo nesta categoria\./);

  // Escape de HTML também no modo vitrine.
  const unsafeShowcase = renderCategoryCards({ settings: { categories: 'unsafe' }, articles: [{ alias: 'u', title: '<script>alert(1)</script>', categoryAlias: 'unsafe', introtext: '', publishUp: '2026-01-01' }] });
  assert.doesNotMatch(unsafeShowcase, /<script>/);
  assert.match(unsafeShowcase, /&lt;script&gt;/);

  /*
   * CARDS-01 (28/11/2026): seta do rodapé de cada cartão, igual ao modelo e ao
   * `camap-v3-feature-band` (actionIcon de lá). Presente por padrão, vazia
   * oculta o `<span>`, sempre escapada. Desde a CARDS-02 o resumo é o
   * `__summary` (seletor próprio no CSS), então nunca pega o estilo da seta.
   */
  assert.equal(categoryCardsModule.settings.actionIcon, '→', 'default do actionIcon é a seta');
  // Presente por padrão, no FIM do card (após o resumo), aria-hidden.
  assert.match(unsafeShowcase, /<\/strong><span class="camap-v3-category-cards__arrow" aria-hidden="true">→<\/span><\/a>/, 'sem actionIcon configurado o card termina com a seta default');
  // Vazio (e só espaços) remove o <span>.
  const iconEmptyShowcase = renderCategoryCards({ settings: { categories: 'unsafe', actionIcon: '' }, articles: [{ alias: 'u', title: 'Sem seta', categoryAlias: 'unsafe', introtext: 'R', publishUp: '2026-01-01' }] });
  assert.match(iconEmptyShowcase, /<\/strong><div class="camap-v3-category-cards__summary"><p>R<\/p><\/div><\/a>/, 'actionIcon vazio omite o span da seta; o resumo (blocks) segue igual');
  assert.doesNotMatch(iconEmptyShowcase, /camap-v3-category-cards__arrow|aria-hidden/, 'sem seta não sobra span nem aria-hidden');
  const iconSpacesShowcase = renderCategoryCards({ settings: { categories: 'unsafe', actionIcon: '   ' }, articles: [{ alias: 'u', title: 'Só espaços', categoryAlias: 'unsafe', introtext: '', publishUp: '2026-01-01' }] });
  assert.doesNotMatch(iconSpacesShowcase, /camap-v3-category-cards__arrow/, 'actionIcon só com espaços é tratado como vazio');
  // Escapado por completo — nunca injeta markup.
  const iconUnsafeShowcase = renderCategoryCards({ settings: { categories: 'unsafe', actionIcon: '<img src=x onerror=alert(1)>"' }, articles: [{ alias: 'u', title: 'Escapado', categoryAlias: 'unsafe', introtext: '', publishUp: '2026-01-01' }] });
  assert.match(iconUnsafeShowcase, /<span class="camap-v3-category-cards__arrow" aria-hidden="true">&lt;img src=x onerror=alert\(1\)&gt;&quot;<\/span>/, 'ícone é escapado por completo');
  assert.doesNotMatch(iconUnsafeShowcase, /<img src=x/, 'ícone nunca injeta markup');
  // Ícone configurado aparece em CADA card da instância (aqui, 2 categorias).
  const iconTwoCards = renderCategoryCards({ settings: { categories: 'agenda,avisos', actionIcon: '›' }, articles: agendaArticles });
  assert.equal((iconTwoCards.match(/<span class="camap-v3-category-cards__arrow" aria-hidden="true">›<\/span>/g) ?? []).length, 2, 'cada card da instância termina com o ícone configurado');
  // Modo lista também recebe a seta.
  assert.match(html, /<span class="camap-v3-category-cards__arrow" aria-hidden="true">→<\/span>/, 'list mode cards also carry the arrow');

  // Render com os settings REAIS das duas instâncias de produção
  // (tmp/cards-01/instancias-producao.json, copiados aqui como contrato).
  const PROD_GERENCIAS = {
    category: '',
    categories: 'planejamento-controle-integrado,implantacao-projetos-de-pocos,projetos-de-pocos,operacoes-em-pocos,implantacao-e-manutencao-de-pocos',
    highlightCategories: '',
    limit: 5,
    eyebrow: 'Gerências',
    heading: 'Conheça as gerências do CAMAP-AGP',
    numbered: true,
    moduleClass: '',
    headerTag: 'h2',
    headerClass: '',
    sideMargin: '32px'
  };
  const gerenciasProdArticles = PROD_GERENCIAS.categories.split(',').map((alias, index) => ({
    alias: `art-${index}`, title: `Artigo ${index}`, categoryAlias: alias, introtext: 'Resumo real.', publishUp: '2026-01-01'
  }));
  const prodGerencias = renderCategoryCards({ settings: PROD_GERENCIAS, articles: gerenciasProdArticles });
  assert.match(prodGerencias, /<div class="camap-v3-category-cards camap-v3-cards--margined" style="--camap-v3-cards-margin:32px">/, 'instância real 12 (Gerências) mantém a raiz com sideMargin válido');
  assert.equal((prodGerencias.match(/<span class="camap-v3-category-cards__number">\d{2}<\/span>/g) ?? []).length, 5, 'instância real 12 numera os 5 cards');
  assert.equal((prodGerencias.match(/<span class="camap-v3-category-cards__arrow" aria-hidden="true">→<\/span>/g) ?? []).length, 5, 'instância real 12 termina todos os cards com a seta default');
  assert.doesNotMatch(prodGerencias, /camap-v3-agenda/, 'instância real 12 não é agenda');

  const PROD_AGENDA = {
    category: '',
    categories: 'agenda,avisos',
    highlightCategories: 'avisos',
    limit: 5,
    eyebrow: 'Agenda e avisos',
    heading: 'Calendário, eventos e prazos',
    numbered: false,
    moduleClass: '',
    headerTag: 'h2',
    headerClass: '',
    sideMargin: '32px'
  };
  const prodAgenda = renderCategoryCards({ settings: PROD_AGENDA, articles: agendaArticles });
  assert.match(prodAgenda, /<div class="camap-v3-category-cards camap-v3-agenda camap-v3-cards--margined" style="--camap-v3-cards-margin:32px">/, 'instância real 13 (Agenda) marca a raiz com a classe extra da agenda e o sideMargin');
  assert.match(prodAgenda, /<a class="camap-v3-category-cards__card" href="#\/article\/agenda-1">/, 'card da agenda sem destaque');
  assert.doesNotMatch(prodAgenda, /camap-v3-category-cards__number/, 'instância real 13 não numera os cards');
  assert.equal((prodAgenda.match(/<span class="camap-v3-category-cards__arrow" aria-hidden="true">→<\/span>/g) ?? []).length, 2, 'instância real 13 termina ambos os cards com a seta default');

  /*
   * `sideMargin` — margem lateral IGUAL à esquerda e à direita de TODO o bloco
   * desta instância (pedido do usuário, 21/11/2026). O valor nunca vai direto
   * para o CSS: só passa um número positivo com unidade explícita, com teto por
   * unidade; tudo mais cai no padrão responsivo. Isso é o que impede injeção de
   * CSS pelo campo do painel sem remover a funcionalidade.
   */
  const marginArticles = [{ alias: 'm-1', title: 'Um', categoryAlias: 'gerencias', introtext: '', publishUp: '2026-01-01' }];
  const withMargin = (sideMargin) => renderCategoryCards({ settings: { category: 'gerencias', sideMargin }, articles: marginArticles, articleLink: (alias) => `#/article/${alias}` });

  for (const valid of ['24px', '2rem', '5%', '120px', '3.5rem', '24PX', ' 32px ']) {
    const html = withMargin(valid);
    assert.match(html, /camap-v3-cards--margined/, `"${valid}" is an accepted margin`);
    assert.match(html, /style="--camap-v3-cards-margin:\d+(?:\.\d+)?(?:px|rem|em|%)"/, `"${valid}" is emitted as a validated custom property`);
    assert.doesNotMatch(html, /margin-inline/, 'the margin never travels as an inline margin declaration');
  }
  assert.match(withMargin('24px'), /--camap-v3-cards-margin:24px/);

  // Nada aqui é aceito — cada caso cai no fallback responsivo do CSS.
  for (const invalid of ['', '0', '-10px', 'auto', '24', 'calc(1px)', 'var(--x)', '50%;}body{color:red}', '999999px', '241px', '1vh', 'infinitypx']) {
    const html = withMargin(invalid);
    assert.doesNotMatch(html, /camap-v3-cards--margined/, `"${invalid}" falls back to the responsive default`);
    assert.doesNotMatch(html, /--camap-v3-cards-margin/, `"${invalid}" never reaches the stylesheet`);
  }
  assert.doesNotMatch(renderCategoryCards({ settings: { category: 'gerencias' }, articles: marginArticles, articleLink: (alias) => `#/article/${alias}` }), /camap-v3-cards--margined/, 'omitting the parameter keeps the previous behaviour exactly');
  // O parâmetro é por instância: preencher em uma não afeta a outra.
  assert.doesNotMatch(withMargin(''), /--camap-v3-cards-margin/, 'a second instance without the parameter stays untouched');

  // Contrato de módulo (mesmo shape de mod_custom/mod_articles).
  assert.equal(categoryCardsModule.name, 'mod_category_cards');
  assert.equal(typeof categoryCardsModule.render, 'function');
  assert.equal(categoryCardsModule.settings.position, 'main-top');
  assert.equal(categoryCardsModule.settingsSchema.category, 'string');
  assert.equal(categoryCardsModule.settingsSchema.categories, 'string');
  assert.equal(categoryCardsModule.settingsSchema.highlightCategories, 'string');
  assert.equal(categoryCardsModule.settingsSchema.sideMargin, 'string');
  assert.equal(categoryCardsModule.settings.sideMargin, '', 'the default is empty so existing instances are unaffected');
  assert.equal(categoryCardsModule.settingsSchema.intro, 'string');
  assert.equal(categoryCardsModule.settings.intro, '', 'the intro default is empty, so existing instances render exactly as before');
  const introParam = JSON.parse(await readFile(new URL('./manifest.original.json', import.meta.url), 'utf8')).params.find((p) => p.name === 'intro');
  assert.ok(introParam, 'the manifest exposes the intro parameter');
  assert.equal(introParam.type, 'text');
  assert.equal(introParam.default, '');
  assert.match(introParam.label, /opcional/, 'the label marks the field as optional');
  const marginParam = JSON.parse(await readFile(new URL('./manifest.original.json', import.meta.url), 'utf8')).params.find((p) => p.name === 'sideMargin');
  assert.ok(marginParam, 'the manifest exposes the side margin parameter');
  assert.equal(marginParam.type, 'text', 'the exact value is a free text field, not a fixed set of classes');
  assert.match(marginParam.label, /esquerda e à direita/, 'the label states the margin applies to both sides');
  assert.match(marginParam.label, /bloco/i, 'the label states it applies to the whole block');
  assert.match(marginParam.label, /entre os cards/, 'the label states it does not affect the approved inter-card spacing');
  // CARDS-01: actionIcon no contrato do módulo e no manifesto.
  assert.equal(categoryCardsModule.settingsSchema.actionIcon, 'string', 'actionIcon declara tipo string no schema');
  assert.equal(categoryCardsModule.settings.actionIcon, '→', 'default do actionIcon no módulo');
  const iconParam = JSON.parse(await readFile(new URL('./manifest.original.json', import.meta.url), 'utf8')).params.find((p) => p.name === 'actionIcon');
  assert.ok(iconParam, 'the manifest exposes the actionIcon parameter');
  assert.equal(iconParam.type, 'text', 'actionIcon is a free text field');
  assert.equal(iconParam.default, '→', 'the actionIcon default is the arrow');

  /*
   * CARDS-01 — CSS próprio no desenho do modelo. Isolamento primeiro: nenhum
   * seletor do shell (comentário pode) e nenhuma grade presa na coluna de
   * 1180px (o padrão aprovado da home é o conteúdo ocupar a largura do bloco,
   * como hero/missão/menu).
   */
  const css = await readFile(new URL('../../../../src/media/mod_category_cards/css/category-cards.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /(?<!\.)camap-v3-template(?=[-_]|_|\.)/, 'category-cards.css nunca referencia o shell');
  assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ''), /camap-v3-template/, 'nenhum seletor de shell fora de comentários');
  const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  // Grade sem largura máxima nem centralização — nas DUAS variantes.
  for (const gridSelector of ['.camap-v3-category-cards__grid{', '.camap-v3-category-cards.camap-v3-agenda .camap-v3-category-cards__grid{']) {
    const rule = cssNoComments.split('}').find((candidate) => candidate.split('{')[0].trim() === gridSelector.slice(0, -1));
    assert.ok(rule, `a regra da grade existe: ${gridSelector}`);
    assert.doesNotMatch(rule, /width:min\(1180px/, `a grade não é presa numa coluna de 1180px: ${gridSelector}`);
    assert.doesNotMatch(rule, /margin-inline:auto/, `a grade não é centralizada: ${gridSelector}`);
  }
  assert.doesNotMatch(cssNoComments.split('}').find((rule) => rule.includes('.camap-v3-category-cards{') && !rule.includes('--margined') && !rule.includes('agenda')), /width:/, 'a raiz também não declara largura máxima');
  // Cabeçalho sem largura máxima nem centralização: começa em x=153 com a raiz.
  assert.match(cssNoComments, /\.camap-v3-category-cards\{[^}]*box-sizing:border-box;[^}]*padding-inline:clamp\(24px,5vw,72px\)/, 'raiz com box-sizing e recuo clamp igual ao hero/missão');
  const headerRule = cssNoComments.split('}').find((rule) => rule.split('{')[0].trim() === '.camap-v3-category-cards__header');
  assert.ok(headerRule, 'a regra do cabeçalho existe');
  assert.doesNotMatch(headerRule, /max-width|margin-inline:auto/, 'o cabeçalho não tem largura máxima nem centralização');
  // Grade de gerências: 5 colunas, gap 12, margin-top 50 (modelo).
  assert.match(cssNoComments, /\.camap-v3-category-cards__grid\{[^}]*grid-template-columns:repeat\(5,minmax\(0,1fr\)\);[^}]*gap:12px;[^}]*margin-top:50px/, 'grade de gerências segue o modelo (5 colunas, gap 12, margin-top 50)');
  // Grade da agenda: 3 colunas, gap 18 (modelo).
  assert.match(cssNoComments, /\.camap-v3-category-cards\.camap-v3-agenda \.camap-v3-category-cards__grid\{[^}]*grid-template-columns:repeat\(3,minmax\(0,1fr\)\);[^}]*gap:18px/, 'grade da agenda segue o modelo (3 colunas, gap 18)');
  // Seta: verde no repouso, amarelo no hover/foco, colada na base do card.
  assert.match(cssNoComments, /\.camap-v3-category-cards__arrow\{[^}]*margin-top:auto;[^}]*padding-top:18px;[^}]*color:var\(--camap-green,#00866b\);[^}]*font:700 18px\/1 "DM Sans",Arial,sans-serif/, 'seta verde do modelo no rodapé do cartão');
  assert.match(cssNoComments, /\.camap-v3-category-cards__card:hover \.camap-v3-category-cards__arrow,[\s\S]*\.camap-v3-category-cards__card:focus-visible \.camap-v3-category-cards__arrow\{[^}]*color:var\(--camap-yellow,#f9c623\)/, 'seta vira amarela no hover e no foco');
  // CARDS-02: o resumo é __summary (div com p/ul/ol), não mais um span — TODA
  // regra antiga com `span:not(__number)` foi substituída, em repouso, hover e
  // foco, com os mesmos valores.
  assert.doesNotMatch(cssNoComments, /span:not\(\.camap-v3-category-cards__number\)/, 'nenhum seletor do resumo cortado antigo sobra no CSS');
  assert.match(cssNoComments, /\.camap-v3-category-cards__summary\{[^}]*margin-top:12px;[^}]*color:var\(--camap-lead,#365b64\);[^}]*font-size:14px;[^}]*line-height:1\.5/, 'CARDS-02: resumo em repouso com os mesmos valores (margin-top 12, lead, 14px, 1.5)');
  const summaryStateSelectors = cssNoComments
    .split('}')
    .flatMap((rule) => rule.split('{')[0].split(','))
    .map((selector) => selector.trim())
    .filter((selector) => /(:hover|:focus-visible)\s+\.camap-v3-category-cards__summary$/.test(selector));
  assert.equal(summaryStateSelectors.length, 2, `o resumo tem hover e foco (achou ${summaryStateSelectors.length})`);
  const summaryHoverRule = cssNoComments.split('}').find((rule) => rule.includes(':hover .camap-v3-category-cards__summary') && rule.includes('color:#c4d6d9'));
  assert.ok(summaryHoverRule, 'no hover e no foco do card o resumo vai para #c4d6d9');
  // Filhos do resumo: margens, recuo e marcador.
  assert.match(cssNoComments, /__summary > :is\(p,ul,ol\)\{[^}]*margin:0/, 'p/ul/ol do resumo sem margem própria');
  assert.match(cssNoComments, /__summary > :is\(p,ul,ol\) \+ :is\(p,ul,ol\)\{[^}]*margin-top:8px/, 'espaço de 8px entre blocos do resumo');
  assert.match(cssNoComments, /__summary > :is\(ul,ol\)\{[^}]*padding-left:1\.15em/, 'listas do resumo com recuo pendente');
  assert.match(cssNoComments, /__summary > ul\{[^}]*list-style:disc/, 'lista sem ordem com marcador');
  assert.match(cssNoComments, /__summary > :is\(ul,ol\) > li \+ li\{[^}]*margin-top:4px/, 'itens consecutivos separados por 4px');
  /*
   * Especificidade do espacamento ENTRE blocos (achado do coordenador,
   * 03/12/2026): `> * + *` vale (0,1,0) e perde para o margin:0 dos blocos
   * (0,1,1), colando paragrafos e listas. A regra e :is(p,ul,ol) +
   * :is(p,ul,ol), que vale (0,1,2) e vence. No :is() a especificidade e a do
   * argumento mais especifico: cada :is(p,ul,ol) vale 1 de tipo.
   */
  const exactSelector = '.camap-v3-category-cards__summary > :is(p,ul,ol) + :is(p,ul,ol)';
  assert.match(cssNoComments, /\.camap-v3-category-cards__summary > :is\(p,ul,ol\) \+ :is\(p,ul,ol\)\{\s*margin-top:8px/, 'o seletor exato de espaçamento entre blocos existe com margin-top:8px');
  assert.doesNotMatch(cssNoComments, /__summary > \* \+ \*/, 'nenhum > * + * sobrou no __summary');
  /* Prova de especificidade: (b,c) do seletor do gap > (b,c) do margin:0. */
  const specificity = (selector) => {
    const withoutPseudo = selector.replace(/:is\(([^)]*)\)/g, (m, args) => args.split(',')[0].trim());
    const b = (withoutPseudo.match(/\.[a-z0-9_-]+/gi) ?? []).length;
    const c = withoutPseudo.split(/[.>+\s]+/).filter((part) => /^[a-z]+$/i.test(part)).length;
    return { b, c };
  };
  const gap = specificity(exactSelector);                    /* (0,1,2) */
  const reset = specificity('.camap-v3-category-cards__summary > :is(p,ul,ol)'); /* (0,1,1) */
  assert.deepEqual(gap, { b: 1, c: 2 }, 'seletor do gap vale (0,1,2)');
  assert.deepEqual(reset, { b: 1, c: 1 }, 'seletor do reset vale (0,1,1)');
  assert.ok(gap.b > reset.b || (gap.b === reset.b && gap.c > reset.c), 'a regra de margin-top:8px entre blocos tem especificidade maior que a de margin:0');
  // CARDS-02: grid-auto-rows na grade — todos os cards da linha com a mesma
  // altura (o card cresce para caber no texto integral).
  assert.match(cssNoComments, /\.camap-v3-category-cards__grid\{[^}]*grid-auto-rows:1fr/, 'CARDS-02: grid-auto-rows:1fr iguala a altura de todos os cards da grade');
  // A meta da agenda aponta para o __summary imediatamente após o strong.
  assert.ok(cssNoComments.includes('strong + .camap-v3-category-cards__summary'), 'CARDS-02: a meta da agenda é o __summary após o strong');

  // manifest.json consistente com o módulo.
  const manifest = JSON.parse(await readFile(new URL('./manifest.original.json', import.meta.url), 'utf8'));
  assert.equal(manifest.key, 'camap-v3-category-cards');
  assert.equal(manifest.type, 'Module');
  assert.equal(manifest.entryPointUrl, './module.js');
  assert.equal(manifest.version, '0.6.0', 'CARDS-LINK-01 eleva a versão da extensão (0.5.0 era CARDS-ORDEM-01)');
  assert.deepEqual(manifest.params.map((p) => p.name).sort(), Object.keys(categoryCardsModule.settingsSchema).sort());
  assert.match(manifest.description, /texto integral do artigo, com parágrafos e listas/, 'CARDS-02: a descrição menciona o texto integral com parágrafos e listas');
  assert.doesNotMatch(manifest.description, /resumo/i, 'a descrição não fala mais de resumo');

  console.log('camap-v3-category-cards: CARDS-ORDEM-01 ordem configurável do modo lista validada.');

  /*
   * CARDS-ORDEM-01 (08/12/2026) — ordem configurável dos artigos do MODO
   * LISTA (`orderField`/`orderDirection`). Os 5 artigos reais da categoria
   * `estrutura` (lida no site em 08/12/2026) servem de base; os dois
   * parâmetros NÃO afetam o modo vitrine (os rótulos dizem "Modo lista").
   * Valores inválidos caem em `publishUp`/`desc` — instâncias sem as chaves
   * renderizam byte a byte igual à 0.4.0.
   */
  const estruturaArticles = [
    { id: 12, alias: 'ger-12', title: 'Planejamento e Controle Integrado', categoryAlias: 'estrutura', introtext: 'Texto do PCI.', publishUp: '2026-10-01T03:01:00Z', created: '2026-11-14T17:40:51Z', modified: '2026-12-08T07:44:17Z' },
    { id: 13, alias: 'ger-13', title: 'Implantação de Projetos de Poços', categoryAlias: 'estrutura', introtext: 'Texto do IPP.', publishUp: '2026-10-01T03:02:00Z', created: '2026-11-14T17:40:54Z', modified: '2026-12-08T07:44:36Z' },
    { id: 14, alias: 'ger-14', title: 'Projetos de Poços', categoryAlias: 'estrutura', introtext: 'Texto do PP.', publishUp: '2026-10-01T03:03:00Z', created: '2026-11-14T17:40:57Z', modified: '2026-12-08T07:44:49Z' },
    { id: 15, alias: 'ger-15', title: 'Operações em Poços', categoryAlias: 'estrutura', introtext: 'Texto do OP.', publishUp: '2026-10-01T03:04:00Z', created: '2026-11-14T17:41:00Z', modified: '2026-12-08T07:45:00Z' },
    { id: 16, alias: 'ger-16', title: 'Implantação e Manutenção de Poços', categoryAlias: 'estrutura', introtext: 'Texto do IMP.', publishUp: '2026-10-01T03:05:00Z', created: '2026-11-14T17:41:03Z', modified: '2026-12-08T07:45:11Z' }
  ];
  const ESTRUTURA_SETTINGS = { category: 'estrutura', limit: 5, numbered: true };
  const renderEstrutura = (orderSettings) => renderCategoryCards({ settings: { ...ESTRUTURA_SETTINGS, ...orderSettings }, articles: estruturaArticles });
  const titlesOf = (html) => [...html.matchAll(/<strong>([\s\S]*?)<\/strong>/g)].map((m) => m[1]);
  const idsOf = (html) => [...html.matchAll(/href="#\/article\/ger-(\d+)"/g)].map((m) => Number(m[1]));

  // (1) sem chaves de ordem e publishUp/desc: 16..12 e HTML idêntico byte a byte.
  const ordemDefaultHtml = renderEstrutura({});
  const ordemExplicitHtml = renderEstrutura({ orderField: 'publishUp', orderDirection: 'desc' });
  assert.deepEqual(idsOf(ordemDefaultHtml), [16, 15, 14, 13, 12], 'sem chaves a ordem é a da 0.4.0: publishUp desc (16..12)');
  assert.equal(ordemDefaultHtml, ordemExplicitHtml, 'HTML com publishUp/desc explícitos é idêntico byte a byte ao sem chaves');

  // (2) publishUp/asc: 12..16, com 01 no card do id 12.
  const ordemAsc = renderEstrutura({ orderField: 'publishUp', orderDirection: 'asc' });
  assert.deepEqual(idsOf(ordemAsc), [12, 13, 14, 15, 16], 'publishUp asc ordena 12..16');
  assert.match(ordemAsc, /<span class="camap-v3-category-cards__number">01<\/span><strong>Planejamento e Controle Integrado<\/strong>/, 'asc numera 01 o card do id 12');

  // (3) id/asc e id/desc.
  assert.deepEqual(idsOf(renderEstrutura({ orderField: 'id', orderDirection: 'asc' })), [12, 13, 14, 15, 16], 'id asc ordena 12..16');
  assert.deepEqual(idsOf(renderEstrutura({ orderField: 'id', orderDirection: 'desc' })), [16, 15, 14, 13, 12], 'id desc ordena 16..12');

  // (4) title/asc e title/desc (localeCompare pt-BR).
  const ordemTitleAsc = renderEstrutura({ orderField: 'title', orderDirection: 'asc' });
  assert.deepEqual(titlesOf(ordemTitleAsc), ['Implantação de Projetos de Poços', 'Implantação e Manutenção de Poços', 'Operações em Poços', 'Planejamento e Controle Integrado', 'Projetos de Poços'], 'title asc ordena A-Z');
  assert.deepEqual(titlesOf(renderEstrutura({ orderField: 'title', orderDirection: 'desc' })), ['Projetos de Poços', 'Planejamento e Controle Integrado', 'Operações em Poços', 'Implantação e Manutenção de Poços', 'Implantação de Projetos de Poços'], 'title desc é o inverso do asc');

  // (5) created/asc, modified/asc e modified/desc.
  assert.deepEqual(idsOf(renderEstrutura({ orderField: 'created', orderDirection: 'asc' })), [12, 13, 14, 15, 16], 'created asc ordena 12..16');
  assert.deepEqual(idsOf(renderEstrutura({ orderField: 'modified', orderDirection: 'asc' })), [12, 13, 14, 15, 16], 'modified asc ordena 12..16');
  assert.deepEqual(idsOf(renderEstrutura({ orderField: 'modified', orderDirection: 'desc' })), [16, 15, 14, 13, 12], 'modified desc ordena 16..12');

  // (6) valores inválidos de campo/direção caem no padrão e nunca vazam para o HTML.
  for (const orderField of ['ordering', 'ID', '', '<script>', 123, { value: 'title' }]) {
    const html = renderEstrutura({ orderField });
    assert.deepEqual(idsOf(html), [16, 15, 14, 13, 12], `orderField inválido (${JSON.stringify(orderField)}) cai em publishUp`);
    assert.equal(html, ordemDefaultHtml, 'ordem inválida de campo reproduz o HTML padrão');
  }
  for (const orderDirection of ['ASC', ' asc', 'DESC', '<script>', 42, { value: 'asc' }]) {
    const html = renderEstrutura({ orderField: 'title', orderDirection });
    const expected = titlesOf(renderEstrutura({ orderField: 'title', orderDirection: 'desc' }));
    assert.deepEqual(titlesOf(html), expected, `orderDirection inválido (${JSON.stringify(orderDirection)}) cai em desc`);
    assert.doesNotMatch(html, new RegExp(`${JSON.stringify(orderDirection).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/&/g, '&amp;').replace(/</g, '&lt;')}`), 'valor inválido de direção nunca aparece no HTML');
  }
  assert.doesNotMatch(renderEstrutura({ orderField: 'ordering', orderDirection: 'DESC' }), /ordering|DESC/, 'nenhum valor de ordem configurado vai para o HTML');

  // (7) valor ausente vai SEMPRE para o fim, nas duas direções.
  const semData = [
    { id: 1, alias: 'sem-publishup', title: 'Sem publishUp', categoryAlias: 'ordem', introtext: 'S/Data.', publishUp: null, created: '2026-01-02T00:00:00Z', modified: '2026-01-02T00:00:00Z' },
    { id: 2, alias: 'com-data', title: 'Com publishUp', categoryAlias: 'ordem', introtext: 'C/Data.', publishUp: '2026-01-03T00:00:00Z', created: '2026-01-01T00:00:00Z', modified: '2026-01-04T00:00:00Z' }
  ];
  assert.equal(titlesOf(renderCategoryCards({ settings: { category: 'ordem', limit: 5, orderField: 'publishUp', orderDirection: 'asc' }, articles: semData }))[1], 'Sem publishUp', 'publishUp ausente fica por último em asc');
  assert.equal(titlesOf(renderCategoryCards({ settings: { category: 'ordem', limit: 5, orderField: 'publishUp', orderDirection: 'desc' }, articles: semData }))[1], 'Sem publishUp', 'publishUp ausente fica por último em desc');
  const idNaoNumerico = [
    { id: 'abc', alias: 'id-abc', title: 'ID não numérico', categoryAlias: 'ordem', introtext: 'N/ID.', publishUp: '2026-01-01T00:00:00Z' },
    { id: 7, alias: 'id-7', title: 'ID numérico', categoryAlias: 'ordem', introtext: 'C/ID.', publishUp: '2026-01-02T00:00:00Z' }
  ];
  assert.equal(titlesOf(renderCategoryCards({ settings: { category: 'ordem', limit: 5, orderField: 'id', orderDirection: 'asc' }, articles: idNaoNumerico }))[1], 'ID não numérico', 'id não numérico fica por último em asc');
  assert.equal(titlesOf(renderCategoryCards({ settings: { category: 'ordem', limit: 5, orderField: 'id', orderDirection: 'desc' }, articles: idNaoNumerico }))[1], 'ID não numérico', 'id não numérico fica por último em desc');

  // (8) empates mantêm a ordem de entrada nas duas direções.
  const empates = [
    { id: 1, alias: 'emp-1', title: 'Empatado 1', categoryAlias: 'empate', introtext: 'E1.', publishUp: '2026-05-05T00:00:00Z' },
    { id: 2, alias: 'emp-2', title: 'Empatado 2', categoryAlias: 'empate', introtext: 'E2.', publishUp: '2026-05-05T00:00:00Z' },
    { id: 3, alias: 'emp-3', title: 'Empatado 3', categoryAlias: 'empate', introtext: 'E3.', publishUp: '2026-05-05T00:00:00Z' }
  ];
  assert.deepEqual(titlesOf(renderCategoryCards({ settings: { category: 'empate', limit: 5, orderField: 'publishUp', orderDirection: 'asc' }, articles: empates })), ['Empatado 1', 'Empatado 2', 'Empatado 3'], 'empate asc preserva a ordem de entrada');
  assert.deepEqual(titlesOf(renderCategoryCards({ settings: { category: 'empate', limit: 5, orderField: 'publishUp', orderDirection: 'desc' }, articles: empates })), ['Empatado 1', 'Empatado 2', 'Empatado 3'], 'empate desc preserva a ordem de entrada (sem inverter o array)');

  // (9) acentos no título: "Água" antes de "Banco" em title/asc.
  const acentos = [
    { alias: 'banco', title: 'Banco', categoryAlias: 'acentos', introtext: 'B.', publishUp: '2026-01-02T00:00:00Z' },
    { alias: 'agua', title: 'Água', categoryAlias: 'acentos', introtext: 'A.', publishUp: '2026-01-01T00:00:00Z' }
  ];
  assert.deepEqual(titlesOf(renderCategoryCards({ settings: { category: 'acentos', limit: 5, orderField: 'title', orderDirection: 'asc' }, articles: acentos })), ['Água', 'Banco'], 'title asc ordena "Água" antes de "Banco"');

  // (10) limit vem DEPOIS da ordenação: 20 artigos, publishUp/asc, os 5 mais antigos.
  // A entrada vem em ordem DECRESCENTE: cortar antes de ordenar daria os 5 mais recentes.
  const muchos = Array.from({ length: 20 }, (_, i) => ({ id: i + 1, alias: `m-${i + 1}`, title: `Artigo ${i + 1}`, categoryAlias: 'muitos', introtext: '', publishUp: `2026-01-${String(i + 1).padStart(2, '0')}T00:00:00Z` })).reverse();
  assert.deepEqual(titlesOf(renderCategoryCards({ settings: { category: 'muitos', limit: 5, orderField: 'publishUp', orderDirection: 'asc' }, articles: muchos })), ['Artigo 1', 'Artigo 2', 'Artigo 3', 'Artigo 4', 'Artigo 5'], 'limit corta DEPOIS da ordenação: os 5 mais antigos');

  // (11) modo vitrine ignora orderField/orderDirection.
  const vitrineBase = renderCategoryCards({ settings: { categories: 'agenda,avisos' }, articles: agendaArticles });
  const vitrineComOrdem = renderCategoryCards({ settings: { categories: 'agenda,avisos', orderField: 'title', orderDirection: 'asc' }, articles: agendaArticles });
  assert.equal(vitrineBase, vitrineComOrdem, 'modo vitrine ignora os parâmetros de ordem do modo lista');

  // (12) manifest, settings e settingsSchema concordam sobre os dois parâmetros.
  assert.equal(categoryCardsModule.settings.orderField, 'publishUp', 'default de orderField no módulo');
  assert.equal(categoryCardsModule.settings.orderDirection, 'desc', 'default de orderDirection no módulo');
  assert.equal(categoryCardsModule.settingsSchema.orderField, 'string', 'orderField declara tipo string no schema');
  assert.equal(categoryCardsModule.settingsSchema.orderDirection, 'string', 'orderDirection declara tipo string no schema');
  const orderFieldParam = manifest.params.find((p) => p.name === 'orderField');
  const orderDirectionParam = manifest.params.find((p) => p.name === 'orderDirection');
  assert.ok(orderFieldParam, 'o manifest expõe o orderField');
  assert.ok(orderDirectionParam, 'o manifest expõe o orderDirection');
  assert.equal(orderFieldParam.type, 'select');
  assert.equal(orderFieldParam.default, 'publishUp');
  assert.deepEqual(orderFieldParam.options.map((o) => o.value), ['publishUp', 'title', 'id', 'created', 'modified'], 'as opções do orderField são exatamente as do contrato');
  assert.deepEqual(orderFieldParam.options.map((o) => o.label), ['Data de publicação', 'Título', 'ID', 'Data de criação', 'Data de modificação'], 'os rótulos do orderField são exatamente os do contrato');
  assert.equal(orderDirectionParam.type, 'select');
  assert.equal(orderDirectionParam.default, 'desc');
  assert.deepEqual(orderDirectionParam.options.map((o) => o.value), ['desc', 'asc'], 'as opções do orderDirection são exatamente as do contrato');
  assert.deepEqual(orderDirectionParam.options.map((o) => o.label), ['Descendente (mais recente, maior ID ou Z-A primeiro)', 'Ascendente (mais antigo, menor ID ou A-Z primeiro)'], 'os rótulos do orderDirection são exatamente os do contrato');
  const limitIndex = manifest.params.findIndex((p) => p.name === 'limit');
  assert.equal(manifest.params[limitIndex + 1], orderFieldParam, 'orderField vem logo depois de limit');
  assert.equal(manifest.params[limitIndex + 2], orderDirectionParam, 'orderDirection vem logo depois de orderField');

  console.log('camap-v3-category-cards: CARDS-ORDEM-01 (orderField/orderDirection, defaults publishUp/desc, ausentes/empates/id não numérico, limit após a ordem, vitrine intacta, contrato do manifesto) validada.');

  // ---- CARDS-LINK-01: o cartão leva ao "Link A" do artigo (attribsJson.urls.urla) quando preenchido ----
  const hrefOf = (attribsJson, alias = 'gerencia-artigo') => {
    const out = renderCategoryCards({ settings: { category: 'estrutura' }, articles: [{ alias, title: 'Gerência', categoryAlias: 'estrutura', introtext: '', publishUp: '2026-01-01', attribsJson }], articleLink: (a) => `#/article/${a}` });
    return out.match(/class="camap-v3-category-cards__card" href="([^"]*)"/)?.[1];
  };
  // (L1) Link A em hash da rota de categoria, como string JSON (formato real do SharePoint).
  assert.equal(hrefOf(JSON.stringify({ urls: { urla: '#/category/operacoes-em-pocos', urlatext: 'Conheça esta gerência' } })), '#/category/operacoes-em-pocos', 'Link A preenchido vira o destino do cartão');
  // (L2) attribsJson já como objeto e com espaços em volta.
  assert.equal(hrefOf({ urls: { urla: '  #/category/projetos-de-pocos  ' } }), '#/category/projetos-de-pocos', 'aceita attribsJson como objeto e apara espaços');
  // (L3) URL absoluta https e caminho relativo ao servidor também valem.
  assert.equal(hrefOf(JSON.stringify({ urls: { urla: 'https://example.invalid/pagina?a=1&b=2' } })), 'https://example.invalid/pagina?a=1&amp;b=2', 'https absoluto é aceito e escapado');
  assert.equal(hrefOf(JSON.stringify({ urls: { urla: '/teams/site/SitePages/Pagina.aspx' } })), '/teams/site/SitePages/Pagina.aspx', 'caminho relativo ao servidor é aceito');
  // (L4) sem Link A, vazio, só espaços, JSON inválido, urls ausente ou Link A não-string: o destino continua sendo o artigo.
  for (const semLink of [undefined, '', '{}', '{"images":{}}', JSON.stringify({ urls: {} }), JSON.stringify({ urls: { urla: '' } }), JSON.stringify({ urls: { urla: '   ' } }), '{json invalido', JSON.stringify({ urls: { urla: 42 } }), JSON.stringify({ urls: null }), 'null']) {
    assert.equal(hrefOf(semLink), '#/article/gerencia-artigo', `sem Link A utilizável (${String(semLink)}) o cartão leva ao artigo`);
  }
  // (L5) Link A perigoso ou malformado nunca chega ao HTML: volta ao artigo.
  for (const perigoso of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,x', 'vbscript:x', 'file:///c:/x', '//evil.invalid/x', 'ftp://x.invalid/', 'http://user:pw@x.invalid/', 'a b', '\\\\servidor\\pasta']) {
    const href = hrefOf(JSON.stringify({ urls: { urla: perigoso } }));
    assert.equal(href, '#/article/gerencia-artigo', `Link A bloqueado (${perigoso}) volta ao artigo`);
  }
  // Aspas e tags num Link A relativo não escapam do atributo: safeUrl o trata como caminho relativo e o escapa.
  const injetado = renderCategoryCards({ settings: { category: 'estrutura' }, articles: [{ alias: 'g', title: 'Gerência', categoryAlias: 'estrutura', introtext: '', publishUp: '2026-01-01', attribsJson: JSON.stringify({ urls: { urla: '"><script>x</script>' } }) }] });
  assert.doesNotMatch(injetado, /<script/i, 'Link A com aspas/tags nunca injeta HTML');
  assert.match(injetado, /href="&quot;&gt;&lt;script&gt;x&lt;\/script&gt;"/, 'o valor sai escapado dentro do href');
  // (L6) Link B/C não mudam o destino; só o Link A conta.
  assert.equal(hrefOf(JSON.stringify({ urls: { urlb: '#/category/b', urlc: '#/category/c' } })), '#/article/gerencia-artigo', 'Link B e Link C não alteram o destino');
  // (L7) Sem nenhum Link A, o HTML é idêntico ao de antes (o fixture-base do topo não tem attribsJson).
  assert.match(html, /href="#\/article\/a-2"/, 'artigos sem attribsJson continuam levando ao artigo');
  // (L8) O texto do Link A (urlatext) não aparece no cartão.
  const comTexto = renderCategoryCards({ settings: { category: 'estrutura' }, articles: [{ alias: 'g', title: 'Gerência', categoryAlias: 'estrutura', introtext: '', publishUp: '2026-01-01', attribsJson: JSON.stringify({ urls: { urla: '#/category/g', urlatext: 'TEXTO-DO-LINK-A' } }) }] });
  assert.doesNotMatch(comTexto, /TEXTO-DO-LINK-A/, 'urlatext não é renderizado no cartão');
  // (L9) Vale também no modo vitrine (mesma função de cartão).
  const vitrineLink = renderCategoryCards({ settings: { categories: 'agenda' }, articles: [{ alias: 'ag', title: 'Agenda', categoryAlias: 'agenda', introtext: '', publishUp: '2026-01-01', attribsJson: JSON.stringify({ urls: { urla: '#/category/agenda' } }) }], articleLink: (a) => `#/article/${a}` });
  assert.match(vitrineLink, /href="#\/category\/agenda"/, 'modo vitrine também respeita o Link A');
  // (L10) Na vitrine e na lista, artigos sem Link A seguem idênticos (o render da Agenda acima continua com #/article/).
  assert.match(agenda, /href="#\/article\/agenda-1"/, 'vitrine sem Link A inalterada');

  console.log('camap-v3-category-cards: CARDS-LINK-01 (Link A do artigo como destino do cartão; vazio/inválido/perigoso volta ao artigo) validada.');
}
