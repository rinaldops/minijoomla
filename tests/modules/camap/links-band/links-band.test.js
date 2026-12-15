/*
 * Testes autocontidos da extensão `camap-v3-links-band` — mesmo padrão de
 * autocontenção do pacote `camap-v3`: `assert` puro, sem framework, sem
 * depender de nada em web-devs/MINIJOOMLA/.
 */
import assert from 'node:assert/strict';
import { renderLinksBand, linksBandModule } from '../../../../src/modules/mod_links_band/mod_links_band.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

/* Shape real de `context.articles`: o host entrega a primeira página (até 50)
 * já filtrada por publicação, com `categoryAlias` resolvido por
 * `withCategoryAlias` e propriedades tanto em camelCase (domínio) quanto na
 * grafia crua da lista. */
const ARTICLES = [
  { id: 5, title: 'Portal Petrobras', alias: 'portal-petrobras', categoryAlias: 'links', published: true, ordering: 1, introtext: '<p>Site oficial <a href="https://www.petrobras.com.br/">na web</a>.</p>', fulltext: '' },
  { id: 6, title: 'Seu Template', alias: 'seu-template', categoryAlias: 'links', published: true, ordering: 2, introtext: '<p>Documento interno elsewhere.</p>', fulltext: '' },
  { id: 7, title: 'Boletim Regulatório', alias: 'boletim', categoryAlias: 'links', published: true, ordering: 3, introtext: '', fulltext: 'Assinatura em https://boletim.exemplo.gov.br/inscricao.' },
  { id: 8, title: 'Fora da categoria', alias: 'fora', categoryAlias: 'noticias', published: true, ordering: 4, introtext: '', fulltext: '' },
  { id: 9, title: 'Rascunho de link', alias: 'rascunho-link', categoryAlias: 'links', published: false, ordering: 5, introtext: '', fulltext: '' },
  { id: 10, title: 'Lixo', alias: 'lixo-link', categoryAlias: 'links', published: true, introtext: '', fulltext: '', trashed: true }
];

export async function runLinksBandTests() {
  // Estado vazio honesto: SEM artigos publicados na categoria, a SEÇÃO continua
  // no layout com o título configurado e uma mensagem honesta — nunca itens
  // inventados, nunca exemplo fictício (correção msg_8810b94d2148).
  const emptySections = renderLinksBand({ settings: { eyebrow: 'CAMAP-AGP', heading: 'Links úteis', categoryAlias: 'inexistente' }, articles: ARTICLES });
  assert.match(emptySections, /^<section class="camap-v3-links-band">/, 'Empty category still renders the section');
  assert.match(emptySections, /<span class="camap-v3-links-band__eyebrow">CAMAP-AGP<\/span>/, 'Eyebrow configured is published even when empty');
  assert.match(emptySections, /<h2 class="camap-v3-links-band__heading">Links úteis<\/h2>/, 'Heading configured is published even when empty');
  assert.match(emptySections, /<p class="camap-v3-links-band__empty">Nenhum link publicado no momento\.<\/p>/, 'Honest empty-state message');
  assert.doesNotMatch(emptySections, /<li/, 'No items are invented in the empty state');
  assert.equal((renderLinksBand({ settings: { heading: 'Links' }, articles: [] }).match(/Nenhum link publicado no momento\./g) ?? []).length, 1, 'Empty article page shows the honest empty state');

  // Sem NADA configurado a publicar (sem título/eyebrow e sem itens) não há
  // seção: o único modo de a seção sair da composição é não existir conteúdo
  // configurado algum — nunca se publica moldura sem título e sem mensagem.
  assert.equal(renderLinksBand({ settings: { categoryAlias: 'inexistente' }, articles: ARTICLES }), '', 'No heading and no items renders nothing (nothing configured to publish)');
  assert.equal(renderLinksBand(), '', 'No context at all renders nothing and never throws');

  // Sem alias configurado não há fonte: nada é inventado (mas com título
  // configurado o estado vazio honesto é publicado).
  const noAlias = renderLinksBand({ settings: { heading: 'Links' }, articles: ARTICLES });
  assert.match(noAlias, /Nenhum link publicado no momento\./, 'Missing categoryAlias with heading shows the honest empty state');
  assert.doesNotMatch(noAlias, /<li/, 'Missing categoryAlias never invents items');

  // Atributos obrigatórios do contrato de módulo + manifesto consistente.
  assert.equal(linksBandModule.name, 'mod_links_band');
  const manifest = JSON.parse(readFileSync(new URL('./manifest.original.json', import.meta.url), 'utf8'));
  assert.equal(manifest.key, 'camap-v3-links-band', 'Historical manifest retains the permanent alias');
  assert.equal(manifest.entryPointUrl, './module.js');
  // LINKS-01 eleva a versão da extensão para a 0.2.0.
  assert.equal(manifest.version, '0.2.0', 'LINKS-01 eleva a versão da extensão');
  assert.deepEqual(
    manifest.params.map((param) => param.name),
    ['eyebrow', 'heading', 'categoryAlias', 'limit', 'actionIcon'],
    'Manifest declares exactly the settings of the module'
  );
  assert.deepEqual(
    linksBandModule.settingsSchema.map((field) => field.name),
    manifest.params.map((param) => param.name),
    'settingsSchema matches manifest params'
  );
  // Metadados do XML: rótulos de parâmetro até 200 caracteres e descrição até 500.
  assert.ok(manifest.description.length <= 500, `descrição do manifesto até 500 caracteres (tem ${manifest.description.length})`);
  for (const param of manifest.params) {
    assert.ok(param.label.length <= 200, `rótulo do parâmetro ${param.name} até 200 caracteres (tem ${param.label.length})`);
  }

  const html = renderLinksBand({ settings: { eyebrow: 'CAMAP-AGP', heading: 'Links úteis', categoryAlias: 'links' }, articles: ARTICLES });

  // Marcação semântica para o integrador estilizar (section/h2/ul/li/a).
  assert.match(html, /^<section class="camap-v3-links-band">/);
  assert.match(html, /<span class="camap-v3-links-band__eyebrow">CAMAP-AGP<\/span>/);
  assert.match(html, /<h2 class="camap-v3-links-band__heading">Links úteis<\/h2>/);
  assert.equal((html.match(/<li class="camap-v3-links-band__item"><a class="camap-v3-links-band__link"/g) ?? []).length, 3, 'Exactly the 3 published links articles');

  // Só artigos da categoria configurada, publicados; rascunho e lixo ficam fora.
  assert.doesNotMatch(html, /Rascunho de link/);
  assert.doesNotMatch(html, /Lixo/);
  assert.doesNotMatch(html, /Fora da categoria/);

  // URL externa declarada PELO PRÓPRIO CONTEÚDO (âncora única) vira destino;
  // artigo com link externo recebe target/_rel noopener.
  assert.match(html, /href="https:\/\/www\.petrobras\.com\.br\/"/, 'Article whose content declares one external URL uses it');
  assert.match(html, /target="_blank" rel="noopener noreferrer"/, 'External URL opens in a new tab with noopener');
  // URL externa declarada como texto puro também é aceita (uma única candidata).
  assert.match(html, /href="https:\/\/boletim\.exemplo\.gov\.br\/inscricao"/, 'Single URL as plain text is also used');

  // Artigo SEM URL no conteúdo aponta para a ROTA REAL do artigo — nunca vira
  // link morto e nunca se fabrica destino.
  assert.match(html, /href="#\/article\/seu-template"/, 'Article without a declared URL keeps its real article route');
  assert.doesNotMatch(html, /href="#"/, 'No dead links are published');

  /*
   * LINKS-01 (28/11/2026) — actionIcon e rótulo. O ícone segue o padrão do
   * category-cards (CARDS-01): presente por padrão, vazio (ou só espaços)
   * omite o span inteiro, sempre escapado, `aria-hidden` porque é decorativo.
   * O rótulo ganha o wrapper `__label` para não colar no ícone.
   */
  assert.equal(linksBandModule.settings.actionIcon, '↗', 'default do actionIcon é a seta diagonal');
  // Presente por padrão, DEPOIS do rótulo, com aria-hidden.
  assert.equal((html.match(/<span class="camap-v3-links-band__icon" aria-hidden="true">↗<\/span>/g) ?? []).length, 3, 'cada link da instância termina com o ícone default');
  // O rótulo vive no `__label`: o texto do artigo está DENTRO do wrapper.
  assert.equal((html.match(/<span class="camap-v3-links-band__label">[^<]*<\/span><span class="camap-v3-links-band__icon"/g) ?? []).length, 3, 'rótulo sempre dentro de __label, antes do ícone');
  assert.match(html, /<span class="camap-v3-links-band__label">Portal Petrobras<\/span>/, 'o título do artigo é o conteúdo do __label');
  // Vazio (e só espaços) remove o span do ícone.
  const iconEmptyHtml = renderLinksBand({ settings: { categoryAlias: 'links', actionIcon: '' }, articles: ARTICLES });
  assert.match(iconEmptyHtml, /<span class="camap-v3-links-band__label">Portal Petrobras<\/span><\/a>/, 'actionIcon vazio deixa o link fechando após o rótulo');
  assert.doesNotMatch(iconEmptyHtml, /camap-v3-links-band__icon|aria-hidden/, 'sem ícone não sobra span nem aria-hidden');
  const iconSpacesHtml = renderLinksBand({ settings: { categoryAlias: 'links', actionIcon: '   ' }, articles: ARTICLES });
  assert.doesNotMatch(iconSpacesHtml, /camap-v3-links-band__icon/, 'actionIcon só com espaços é tratado como vazio');
  // Escapado por completo — nunca injeta markup.
  const iconUnsafeHtml = renderLinksBand({ settings: { categoryAlias: 'links', actionIcon: '<img src=x onerror=alert(1)>"' }, articles: ARTICLES });
  assert.match(iconUnsafeHtml, /<span class="camap-v3-links-band__icon" aria-hidden="true">&lt;img src=x onerror=alert\(1\)&gt;&quot;<\/span>/, 'ícone é escapado por completo');
  assert.doesNotMatch(iconUnsafeHtml, /<img src=x/, 'ícone nunca injeta markup');
  // Ícone configurado aparece em CADA link da instância.
  const iconCustomHtml = renderLinksBand({ settings: { categoryAlias: 'links', actionIcon: '↗' }, articles: ARTICLES });
  assert.equal((iconCustomHtml.match(/<span class="camap-v3-links-band__icon" aria-hidden="true">↗<\/span>/g) ?? []).length, 3, 'ícone configurado aparece em cada link');

  /*
   * LINKS-01 — URL do usuário (item 16 dos links reais, tmp/links-01/
   * links-reais.json): o artigo cujo introtext(carroçaria) declara exatamente
   * a URL https://wellsom.petrobras.com.br/ vira link EXTERNO com
   * target="_blank" e rel="noopener noreferrer".
   */
  const wellsom = [
    { id: 60, title: 'Wellsom', alias: 'wellsom', categoryAlias: 'links', published: true, ordering: 1, introtext: 'https://wellsom.petrobras.com.br/', fulltext: '' }
  ];
  const wellsomHtml = renderLinksBand({ settings: { categoryAlias: 'links' }, articles: wellsom });
  assert.match(wellsomHtml, /href="https:\/\/wellsom\.petrobras\.com\.br\/"/, 'a URL real do usuário no corpo do artigo vira o destino');
  assert.match(wellsomHtml, /target="_blank" rel="noopener noreferrer"/, 'link externo do usuário abre em nova aba com noopener');
  assert.match(wellsomHtml, /<span class="camap-v3-links-band__label">Wellsom<\/span>/, 'o rótulo continua vindo do título do artigo');

  /*
   * LINKS-01 — CSS próprio no padrão aprovado da home (modelo news-band
   * 0.3.0, commit 323a28a). Isolamento primeiro: nenhum seletor do shell
   * (comentário pode). A raiz carrega o recuo clamp que alinha o conteúdo
   * em x=153; nenhum contêiner preso na coluna de 1180px nem centralizado.
   * Cada regra do bloco é travada: as bordas são o literal da seção 6 e o
   * contraste 4.196:1 do verde da ordem sobre o ice reprovava AA — o eyebrow
   * usa `--camap-green-dark` (5.668:1).
   */
  const css = readFileSync(new URL('../../../../src/media/mod_links_band/css/links-band.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /(?<!\.)camap-v3-template(?=[-_]|_|\.)/, 'links-band.css nunca referencia o shell');
  const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(cssNoComments, /camap-v3-template/, 'nenhum seletor de shell fora de comentários');
  assert.doesNotMatch(cssNoComments, /width:min\(1180px/, 'nenhum contêiner preso na coluna de 1180px');
  assert.doesNotMatch(cssNoComments, /max-width:1180px/, 'nenhum max-width de 1180px');
  assert.doesNotMatch(cssNoComments, /margin-inline:auto/, 'nenhum conteúdo centralizado: a faixa começa em x=153 como o hero');
  // O recuo da raiz: box-sizing + o MESMO clamp do news-band/category-cards.
  const rootRule = cssNoComments.split('}').find((rule) => rule.split('{')[0].trim() === '.camap-v3-links-band');
  assert.ok(rootRule, 'a regra da raiz existe');
  assert.match(rootRule, /box-sizing:border-box/, 'raiz com box-sizing:border-box');
  assert.match(rootRule, /padding:75px clamp\(24px,5vw,72px\)/, 'raiz com padding-block:75px e o recuo clamp igual ao hero/missão/notícias (x=153)');
  assert.match(rootRule, /background:var\(--camap-ice,#eef8f6\)/, 'o fundo ice do protótipo permanece');
  // O cabeçalho EMPILHA eyebrow sobre heading à esquerda (decisão do
  // coordenador, msg_e1c497fcfec9): a linha space-between da tabela não se
  // aplica porque o markup não tem o bloco de filtros do protótipo.
  const headRule = cssNoComments.split('}').find((rule) => rule.split('{')[0].trim() === '.camap-v3-links-band__head');
  assert.ok(headRule, 'a regra do cabeçalho existe');
  assert.match(headRule, /flex-direction:column/, 'cabeçalho empilha eyebrow sobre heading');
  assert.match(headRule, /align-items:flex-start/, 'cabeçalho alinhado à esquerda como o modelo');
  // A grade: 3 colunas fixas com bordas #c8dbd7 (literal da seção 6).
  const listRule = cssNoComments.split('}').find((rule) => rule.split('{')[0].trim() === '.camap-v3-links-band__list');
  assert.ok(listRule, 'a regra da lista existe');
  assert.match(listRule, /grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/, 'grade de 3 colunas da ordem');
  assert.match(listRule, /border-top:1px solid #c8dbd7/, 'divisória superior com o literal da seção 6');
  assert.match(listRule, /margin:35px 0 0/, 'margem superior de 35px do protótipo');
  const itemRule = cssNoComments.split('}').find((rule) => rule.split('{')[0].trim() === '.camap-v3-links-band__item');
  assert.ok(itemRule, 'a regra do item existe');
  assert.match(itemRule, /border-bottom:1px solid #c8dbd7/, 'borda inferior do item com o literal da seção 6');
  const midItemRule = cssNoComments.split('}').find((rule) => rule.split('{')[0].trim() === '.camap-v3-links-band__item:nth-child(3n+2)');
  assert.ok(midItemRule, 'a regra da coluna do meio existe');
  assert.match(midItemRule, /border-inline:1px solid #c8dbd7/, 'coluna do meio com bordas inline (grelha desenhada)');
  // O link: flex space-between com o padding do protótipo.
  const linkRule = cssNoComments.split('}').find((rule) => rule.split('{')[0].trim() === '.camap-v3-links-band__link');
  assert.ok(linkRule, 'a regra do link existe');
  assert.match(linkRule, /justify-content:space-between/, 'link com space-between (rótulo à esquerda, ícone à direita)');
  assert.match(linkRule, /padding:22px 18px/, 'padding do protótipo (22px 18px)');
  assert.match(linkRule, /height:100%/, 'link ocupa a altura toda da célula');
  // O ícone e o eyebrow: verdes AA sobre o ice.
  const iconRule = cssNoComments.split('}').find((rule) => rule.split('{')[0].trim() === '.camap-v3-links-band__icon');
  assert.ok(iconRule, 'a regra do ícone existe');
  assert.match(iconRule, /flex:none/, 'ícone não encolhe nem quebra a linha');
  assert.match(iconRule, /color:var\(--camap-green-dark,#006f5a\)/, 'ícone com o verde AA sobre o ice');
  const eyebrowRule = cssNoComments.split('}').find((rule) => rule.split('{')[0].trim() === '.camap-v3-links-band__eyebrow');
  assert.ok(eyebrowRule, 'a regra do eyebrow existe');
  assert.match(eyebrowRule, /color:var\(--camap-green-dark,#006f5a\)/, 'eyebrow com o verde AA sobre o ice (o #00866b da ordem dava 4.196:1)');
  assert.match(eyebrowRule, /font:700 12px\/1 Manrope,Arial,sans-serif/, 'eyebrow com a tipografia da ordem');
  // O <=720 da ordem: coluna única sem bordas inline.
  assert.match(cssNoComments, /@media \(max-width:720px\)\{/, 'o bloco responsivo da ordem existe');
  const media720 = cssNoComments.split('@media (max-width:720px){')[1];
  assert.match(media720, /\.camap-v3-links-band__list\{grid-template-columns:minmax\(0,1fr\)\}/, 'uma coluna só no <=720');
  assert.match(media720, /\.camap-v3-links-band__item:nth-child\(3n\+2\)\{border-inline:0\}/, 'sem bordas inline na coluna única');


  // Rascunho publicado via `state` cru: defesa em profundidade aceita apenas
  // valores publicados (mesma allowlist do host).
  const rawRows = [
    { Id: 20, Title: 'Publicado crú', Alias: 'publicado-cru', State: 'Published', Introtext: '' },
    { Id: 21, Title: 'Draft crú', Alias: 'draft-cru', State: 'Draft', Introtext: '' },
    { Id: 22, Title: 'Lixeira crúa', Alias: 'lixeira-cru', State: 'Trashed', Introtext: '' }
  ];
  const rawHtml = renderLinksBand({ settings: { categoryAlias: 'raw' }, articles: rawRows });
  // No shape cru a categoria vem como `categoryAlias` — injetamos via mapa do host? Não:
  // aqui exercitamos a allowlist de publicação com categoryAlias presente.
  const rawWithAlias = rawRows.map((row) => ({ ...row, categoryAlias: 'raw' }));
  const rawHtml2 = renderLinksBand({ settings: { categoryAlias: 'raw' }, articles: rawWithAlias });
  assert.match(rawHtml2, /Publicado crú/, 'State Published (raw column value) resolves');
  assert.doesNotMatch(rawHtml2, /Draft crú/, 'State Draft is never a source');
  assert.doesNotMatch(rawHtml2, /Lixeira crúa/, 'State Trashed is never a source');
  assert.equal(rawHtml, '', 'Rows without categoryAlias do not match a configured category');

  // SEGURANÇA: conteúdo com URL única perigosa NÃO vira destino externo — o
  // item continua com a rota real (nada de javascript:/data: fabricado).
  const evil = [
    { id: 30, title: 'Link maligno', alias: 'maligno', categoryAlias: 'links', published: true, introtext: 'Clique <a href="javascript:alert(1)">aqui</a>', fulltext: '' }
  ];
  const evilHtml = renderLinksBand({ settings: { categoryAlias: 'links' }, articles: evil });
  assert.match(evilHtml, /href="#\/article\/maligno"/, 'Unsafe URL falls back to the real article route');
  assert.doesNotMatch(evilHtml, /javascript:/, 'No javascript: URL survives');

  // Múltiplas URLs no conteúdo = ambiguidade: NÃO se escolhe nenhuma; rota real.
  const multi = [
    { id: 31, title: 'Vários', alias: 'varios', categoryAlias: 'links', published: true, introtext: 'Veja https://a.exemplo.br e https://b.exemplo.br', fulltext: '' }
  ];
  const multiHtml = renderLinksBand({ settings: { categoryAlias: 'links' }, articles: multi });
  assert.match(multiHtml, /href="#\/article\/varios"/, 'Ambiguous content with multiple URLs keeps the article route');
  assert.doesNotMatch(multiHtml, /a\.exemplo\.br/, 'neither fabricated URL is used');

  // XSS no título do artigo é escapado.
  const xss = [
    { id: 32, title: '<script>alert(1)</script>', alias: 'xss-title', categoryAlias: 'links', published: true, introtext: '', fulltext: '' }
  ];
  const xssHtml = renderLinksBand({ settings: { categoryAlias: 'links' }, articles: xss });
  assert.doesNotMatch(xssHtml, /<script>/, 'Title HTML is escaped');
  assert.match(xssHtml, /&lt;script&gt;/);

  // Limite: padrão 6, respeitado e truncado no teto de 24; inválido cai no padrão.
  const many = Array.from({ length: 30 }, (_, index) => ({ id: 100 + index, title: `Link ${index + 1}`, alias: `link-${index + 1}`, categoryAlias: 'links', published: true, ordering: index + 1, introtext: '', fulltext: '' }));
  const count = (markup) => (markup.match(/<li class="camap-v3-links-band__item">/g) ?? []).length;
  assert.equal(count(renderLinksBand({ settings: { categoryAlias: 'links' }, articles: many })), 6, 'Default limit is 6');
  assert.equal(count(renderLinksBand({ settings: { categoryAlias: 'links', limit: '2' }, articles: many })), 2, 'Configured limit is respected');
  assert.equal(count(renderLinksBand({ settings: { categoryAlias: 'links', limit: '99' }, articles: many })), 24, 'Limit is capped at 24');
  assert.equal(count(renderLinksBand({ settings: { categoryAlias: 'links', limit: '17' }, articles: many })), 17, 'The 17 real links fit under the cap');
  assert.equal(count(renderLinksBand({ settings: { categoryAlias: 'links', limit: '0' }, articles: many })), 6, 'Invalid limit falls back to the default');

  // Ordenação por `ordering` real (não por id), igual ao menu do host.
  assert.ok(html.indexOf('Portal Petrobras') < html.indexOf('Seu Template'), 'ordering (1 antes de 2) é preservado');

  // Render do contrato do módulo é puro: mesmo resultado chamando render(context).
  assert.equal(linksBandModule.render({ settings: { categoryAlias: 'links' }, articles: ARTICLES }), renderLinksBand({ settings: { categoryAlias: 'links' }, articles: ARTICLES }));

  // Entidades acentuadas no corpo não quebram a extração de URL: o path
  // sai como o valor sanitizado pelo safeUrl (caractere UTF-8 literal — o
  // browser percent-encoda ao navegar; safeUrl nunca devolve '#'/destino fabricado).
  const accented = [
    { id: 40, title: 'Página', alias: 'accented', categoryAlias: 'links', published: true, introtext: 'Documento em https://exemplo.gov.br/página', fulltext: '' }
  ];
  const accentedHtml = renderLinksBand({ settings: { categoryAlias: 'links' }, articles: accented });
  assert.match(accentedHtml, /href="https:\/\/exemplo\.gov\.br\/página"/, 'URL with non-ASCII path is kept (browser percent-encodes on click)');
  assert.doesNotMatch(accentedHtml, /href="#"/, 'The accented URL did not fall back to a dead link');

  // (msg_522c0e7dc234, caso 2) Âncora cujo TEXTO é a própria URL: a candidata
  // do href e a do texto são a MESMA (dedup) — UMA candidata, não ambiguidade.
  const selfAnchor = [
    { id: 50, title: 'Portal de exemplo', alias: 'self-anchor', categoryAlias: 'links', published: true, introtext: '<a href="https://portal.exemplo.br/">https://portal.exemplo.br/</a>', fulltext: '' }
  ];
  const selfAnchorHtml = renderLinksBand({ settings: { categoryAlias: 'links' }, articles: selfAnchor });
  assert.match(selfAnchorHtml, /href="https:\/\/portal\.exemplo\.br\/"/, 'Identical href+text counts as ONE candidate and is used');
  assert.match(selfAnchorHtml, /target="_blank"/, 'The deduplicated external URL still opens externally');

  // (msg_522c0e7dc234, caso 2b) `&amp;` no atributo é a forma ESCAPADA do `&`
  // real em HTML: decodificado ANTES de validar; o escape final acontece UMA
  // vez — href efetivo é ?a=1&b=2 (sem dupla codificação &amp;amp;).
  const ampAnchor = [
    { id: 51, title: 'Query string', alias: 'amp-anchor', categoryAlias: 'links', published: true, introtext: '<a href="https://busca.exemplo.br/?q=1&amp;pg=2">consulta</a>', fulltext: '' }
  ];
  const ampAnchorHtml = renderLinksBand({ settings: { categoryAlias: 'links' }, articles: ampAnchor });
  assert.match(ampAnchorHtml, /href="https:\/\/busca\.exemplo\.br\/\?q=1&amp;pg=2"/, 'Attribute &amp; decodes to a single final &amp; — no double encoding');
  assert.doesNotMatch(ampAnchorHtml, /&amp;amp;/, 'Never double-encodes');

  // (msg_522c0e7dc234, caso 1) `&Aacute;` é Á (maiúscula), não á: o título
  // passa pelo decodificador case-sensitive e o escape acontece DEPOIS.
  const upperEntity = [
    { id: 52, title: '&Aacute;rea de Servi&ccedil;os &amp; Links', alias: 'upper-entity', categoryAlias: 'links', published: true, introtext: '', fulltext: '' }
  ];
  const upperHtml = renderLinksBand({ settings: { categoryAlias: 'links' }, articles: upperEntity });
  assert.match(upperHtml, /&Aacute;rea de Servi&ccedil;os &amp; Links|Área de Serviços &amp; Links/, 'Uppercase entity decodes to an uppercase accented character (Á, not á)');
  assert.doesNotMatch(upperHtml, /área/, 'The uppercase Á is never lowercased');
  assert.doesNotMatch(upperHtml, /&Aacute;|&amp;Aacute;/, 'Entity in the title is decoded before escaping, not left as literal text');
}
