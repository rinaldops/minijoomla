/*
 * Testes autocontidos da extensao `camap-v3-page-toc` - mesmo padrao de
 * autocontencao do pacote `camap-v3` (ver ../../index.js): nao depende de
 * nada em web-devs/MINIJOOMLA/.
 *
 * Cada bloco abaixo e uma GUARDA do item 7 do aceite da 0.20.17: se alguem
 * reverter o comportamento correspondente no modulo, o teste falha.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { renderPageToc, routeMatchesCategory, pageTocModule } from '../../../../src/modules/mod_page_toc/mod_page_toc.js';

const ON_ROUTE = '/category/Institucional?layout=list';

const ARTICLES = [
  { alias: 'missao-camap-agp', title: 'Missão CAMAP-AGP', categoryAlias: 'Institucional', publishUp: '2026-03-04T10:00:00Z' },
  { alias: 'nossas-gerencias', title: 'Nossas gerências', categoryAlias: 'Institucional', publishUp: '2026-03-03T10:00:00Z' },
  { alias: 'posicionamento-executivo', title: 'Posicionamento Executivo', categoryAlias: 'Institucional', publishUp: '2026-03-02T10:00:00Z' },
  { alias: 'quem-somos', title: 'Quem somos?', categoryAlias: 'Institucional', publishUp: '2026-03-01T10:00:00Z' },
  { alias: 'gerencia-x', title: 'Gerência X', categoryAlias: 'Estrutura', publishUp: '2026-03-05T10:00:00Z' }
];

export async function runPageTocTests() {
  // Guarda 1 - so os artigos REAIS da categoria aparecem, na ordem de
  // publicacao desc; artigo de outra categoria nunca vaza para a coluna.
  const html = renderPageToc({ activePath: ON_ROUTE, settings: { category: 'Institucional', heading: 'Nesta página' }, articles: ARTICLES });
  for (const title of ['Missão CAMAP-AGP', 'Nossas gerências', 'Posicionamento Executivo', 'Quem somos?']) {
    assert.ok(html.includes(title), 'coluna deve conter o artigo real: ' + title);
  }
  assert.doesNotMatch(html, /Gerência X/);
  assert.ok(html.indexOf('Missão CAMAP-AGP') < html.indexOf('Nossas gerências'), 'ordem: mais recente primeiro');

  // Guarda 2 - toda linha aponta para a ROTA DO ARTIGO (navegacao real).
  for (const alias of ['missao-camap-agp', 'nossas-gerencias', 'posicionamento-executivo', 'quem-somos']) {
    assert.ok(html.includes('href="#/article/' + alias + '"'), 'link real ausente para ' + alias);
  }

  // Guarda 3 - a categoria e filtro obrigatorio de CONTEUDO: alias sem
  // artigo real devolve vazio em vez de conteudo alheio. O alias do conteudo
  // e comparado literalmente (armadilha do 'Institucional' com I maiusculo).
  assert.equal(renderPageToc({ activePath: ON_ROUTE, settings: { category: 'Inexistente' }, articles: ARTICLES }), '');

  // Guarda 4 - sem artigo real a coluna NAO renderiza (nada de caixa vazia
  // reservando trilha). Vale tambem para lista ausente/malformada.
  assert.equal(renderPageToc({ activePath: ON_ROUTE, settings: { category: 'Institucional' }, articles: [] }), '');
  assert.equal(renderPageToc({ activePath: ON_ROUTE, settings: { category: 'Institucional' } }), '');
  assert.equal(renderPageToc(), '');

  // Guarda 10 - AUTOLIMITACAO DE ROTA (0.1.1): a coluna so aparece na rota da
  // categoria configurada. Sem isso o escopo largo 'route:category' do painel
  // a exibiria em 03/04/06. Se a autolimitacao for revertida, este bloco falha.
  const elsewhere = ['/', '/category/estrutura', '/category/servicos', '/category/agenda',
    '/article/missao-camap-agp', '/search', '/archive', '/categories'];
  for (const path of elsewhere) {
    assert.equal(renderPageToc({ activePath: path, settings: { category: 'Institucional' }, articles: ARTICLES }), '', 'nao deve renderizar em ' + path);
  }
  assert.ok(renderPageToc({ activePath: '/category/Institucional', settings: { category: 'Institucional' }, articles: ARTICLES }).includes('Missão CAMAP-AGP'), 'deve renderizar sem a query layout=list');
  assert.ok(renderPageToc({ activePath: '/category/Institucional/', settings: { category: 'Institucional' }, articles: ARTICLES }).includes('Missão CAMAP-AGP'), 'deve aceitar barra final');
  assert.ok(renderPageToc({ activePath: '/category/institucional', settings: { category: 'Institucional' }, articles: ARTICLES }).includes('Missão CAMAP-AGP'), 'comparacao de rota ignora caixa');

  // Guarda 11 - sem rota no contexto (host sem activePath) a coluna NAO
  // renderiza: nunca reservar trilha as cegas numa pagina desconhecida.
  assert.equal(renderPageToc({ settings: { category: 'Institucional' }, articles: ARTICLES }), '');

  // Guarda 12 - routeMatchesCategory e o predicado isolado: exato, com query,
  // com barra final, com alias escapado e sem confundir prefixo/sufixo.
  assert.equal(routeMatchesCategory('/category/Institucional', 'Institucional'), true);
  assert.equal(routeMatchesCategory('/category/Institucional?layout=list', 'Institucional'), true);
  assert.equal(routeMatchesCategory('/category/Institucional/', 'Institucional'), true);
  assert.equal(routeMatchesCategory('/category/Institucional', 'institucional'), true);
  assert.equal(routeMatchesCategory('/category/Institucional-2', 'Institucional'), false);
  assert.equal(routeMatchesCategory('/category/Institucional2', 'Institucional'), false);
  assert.equal(routeMatchesCategory('/category', 'Institucional'), false);
  assert.equal(routeMatchesCategory('/Institucional', 'Institucional'), false);
  assert.equal(routeMatchesCategory('/category/Institucional', ''), false);
  assert.equal(routeMatchesCategory('', 'Institucional'), false);
  assert.equal(routeMatchesCategory(undefined, 'Institucional'), false);

  // Guarda 5 - limite respeitado e limitado ao teto (nunca lista ilimitada).
  const limited = renderPageToc({ activePath: ON_ROUTE, settings: { category: 'Institucional', limit: 2 }, articles: ARTICLES });
  assert.ok(limited.includes('Missão CAMAP-AGP') && limited.includes('Nossas gerências'));
  assert.doesNotMatch(limited, /Posicionamento Executivo/);
  const capped = renderPageToc({ activePath: ON_ROUTE, settings: { category: 'Institucional', limit: 999 }, articles: ARTICLES });
  assert.equal((capped.match(/<li>/g) || []).length, 4);

  // Guarda 6 - titulo e opcional: sem titulo nao sobra cabecalho vazio, mas o
  // rotulo de navegacao acessivel continua existindo.
  const untitled = renderPageToc({ activePath: ON_ROUTE, settings: { category: 'Institucional', heading: '' }, articles: ARTICLES });
  assert.doesNotMatch(untitled, /__heading/);
  assert.match(untitled, /aria-label="Nesta página"/);

  // Guarda 7 - escape de HTML/XSS em titulo, rotulo e URL.
  const unsafe = renderPageToc({
    activePath: ON_ROUTE,
    settings: { category: 'Institucional', heading: '<script>alert(1)</script>' },
    articles: [{ alias: 'x', title: '<img src=x onerror=alert(2)>', categoryAlias: 'Institucional', publishUp: '' }]
  });
  assert.doesNotMatch(unsafe, /<script>|<img/);
  assert.match(unsafe, /&lt;script&gt;/);
  const jsUrl = renderPageToc({ activePath: ON_ROUTE, settings: { category: 'Institucional' }, articles: [{ alias: 'javascript:alert(1)', title: 'a', categoryAlias: 'Institucional' }] });
  assert.equal(jsUrl.includes('href="javascript:alert(1)"'), false);

  // Guarda 8 - contrato de modulo e posicao da coluna (sidebar esquerda).
  assert.equal(pageTocModule.name, 'mod_page_toc');
  assert.equal(typeof pageTocModule.render, 'function');
  assert.equal(pageTocModule.settings.position, 'sidebar-left-top');
  assert.equal(pageTocModule.settingsSchema.category, 'string');

  // Guarda 9 - manifest.json consistente com o modulo.
  const manifest = JSON.parse(await readFile(new URL('./manifest.original.json', import.meta.url), 'utf8'));
  assert.equal(manifest.key, 'camap-v3-page-toc');
  assert.equal(manifest.type, 'Module');
  assert.equal(manifest.entryPointUrl, './module.js');
  assert.deepEqual(manifest.params.map((p) => p.name).sort(), Object.keys(pageTocModule.settingsSchema).sort());

  // Guarda 10 - CSS proprio da extensao (diretriz de arquitetura modular).
  // O descritor declara o arquivo e o host injeta o <link> pelo mapa
  // `moduleStyles`; sem esta guarda o caminho poderia divergir do pacote real e
  // a coluna chegaria sem estilo.
  assert.deepEqual(manifest.styles, ['./media/css/page-toc.css'], 'o descritor deve declarar o CSS proprio da extensao');
  const packCss = await readFile(new URL('../../../../src/media/mod_page_toc/css/page-toc.css', import.meta.url), 'utf8');
  assert.ok(/\.camap-v3-page-toc\{margin:0 0 24px\}/.test(packCss), 'o CSS proprio deve trazer o bloco de margem da coluna');
  for (const cls of ['__heading', '__list', '__list a']) {
    assert.ok(packCss.includes('.camap-v3-page-toc' + cls), 'o CSS proprio deve cobrir .camap-v3-page-toc' + cls);
  }
  // A extensao precisa funcionar em QUALQUER posicao: nenhum seletor pode depender
  // do shell (posicao, celula do main-top, wrapper do template). O teste olha
  // apenas os seletores reais, ignorando os comentarios que citam esses nomes.
  const selectorBodies = packCss.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const shellSel of ['.camap-v3-template', '__position--', 'main-top-cell', '{{']) {
    assert.equal(selectorBodies.includes(shellSel), false, 'o CSS proprio nao pode depender do shell: ' + shellSel);
  }
  // Cada seletor parte da raiz da propria extensao.
  for (const block of selectorBodies.split('}')) {
    const sel = block.split('{')[0].trim();
    if (!sel) continue;
    assert.ok(sel.includes('.camap-v3-page-toc'), 'todo seletor deve partir da raiz da extensao: ' + sel);
  }

  // Guarda 11 - cor do titulo da coluna (spec de paridade visual, tabela 2).
  // A assertiva saiu do teste do template (arquivo de outro programador) e
  // passou a morar aqui, que e a folha dona da declaracao.
  assert.ok(
    packCss.includes('.camap-v3-page-toc__heading{') &&
      /color:var\(--camap-green,#00866b\)/.test(packCss),
    'o titulo "Nesta pagina" usa o verde canonico da tabela 2'
  );
  // Nenhum token fora da tabela 2, em especial a familia legada `--camap-v3-*`.
  // A checagem olha o CSS SEM comentarios: um comentario que apenas cita o nome
  // do token nao e uso, mas um `var(--camap-v3-...)` real continua sendo pego.
  const cssSemComentarios = packCss.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.equal(
    cssSemComentarios.includes('--camap-v3-'),
    false,
    'a folha nao pode usar tokens legados --camap-v3-* (declaracoes reais)'
  );
  // Prova da guarda: comentario citando o token passa; declaracao real falha.
  assert.equal(
    '/* nada de --camap-v3-* aqui */'.replace(/\/\*[\s\S]*?\*\//g, '').includes('--camap-v3-'),
    false,
    'um comentario citando --camap-v3-* nao pode gerar falso positivo'
  );
  assert.equal(
    '.x{--camap-v3-margin:24px}'.includes('--camap-v3-'),
    true,
    'um --camap-v3-* declarado de verdade precisa ser reprovado'
  );
  // Foco visivel da spec 2.
  assert.ok(/outline:3px solid rgba\(249,198,35,\.7\)/.test(packCss), 'o foco visivel segue a spec 2');
  assert.ok(packCss.includes('outline-offset:3px'), 'o deslocamento do foco segue a spec 2');

  console.log('camap-v3-page-toc: filtro de categoria real, rotas de artigo, vazio sem dado, limite, titulo opcional, escape/XSS, contrato e manifesto consistentes.');
}
