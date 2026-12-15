/*
 * Testes autocontidos da extensao `camap-v3-page-header` - mesmo padrao de
 * autocontencao do pacote `camap-v3` (ver ../../index.js): nao depende de
 * nada em web-devs/MINIJOOMLA/.
 *
 * Cada bloco abaixo e uma GUARDA das decisoes da spec §4.3: se alguem
 * reverter o comportamento correspondente no modulo, o teste falha.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  renderPageHeader,
  resolveSectionName,
  resolveHeadline,
  resolveTrail,
  routeMatchesSection,
  sectionAliasFromPath,
  toPlainText,
  pageHeaderModule
} from '../../../../src/modules/mod_page_header/mod_page_header.js';

const SECTION_ROUTE = '/category/Institucional?layout=list';

const MENUS = [
  { title: 'Início', path: '/', children: [] },
  {
    title: 'O CAMAP',
    path: '/category/Institucional',
    children: [
      { title: 'Nossas gerências', path: '/category/Estrutura', children: [] },
      { title: 'Quem somos', path: '/article/quem-somos', children: [] }
    ]
  }
];

const CATEGORIES = [
  { id: 1, alias: 'Institucional', title: 'O CAMAP', description: 'Quem somos e o que fazemos.', parentId: null },
  { id: 2, alias: 'Estrutura', title: 'Estrutura', description: 'Organização interna.', parentId: 1 },
  { id: 3, alias: 'Servicos', title: 'Serviços', description: '', parentId: null },
  { id: 4, alias: 'SemDescricao', title: 'Sem descrição', description: '', parentId: null }
];

const HEADLINES = [
  { alias: 'Institucional', title: 'O CAMAP-AGP', introtext: '<p>Somos a <strong>gestão</strong> de pessoas do CAMAP.</p>', categoryAlias: 'Cabecalhos' },
  { alias: 'Estrutura', title: 'Nossa estrutura', introtext: '', categoryAlias: 'Cabecalhos' },
  { alias: 'Institucional', title: 'OUTRO ARTIGO', introtext: 'Nao deve vencer', categoryAlias: 'Noticias' }
];

function context(overrides = {}) {
  return {
    activePath: SECTION_ROUTE,
    settings: { headerCategory: 'Cabecalhos' },
    menus: MENUS,
    categories: CATEGORIES,
    articles: HEADLINES,
    ...overrides
  };
}

export async function runPageHeaderTests() {
  // Guarda 1 - NAO RENDERIZA NA HOME (spec §4.3). Este e o requisito explicito
  // da spec; se `routeMatchesSection` passar a aceitar '/' a guarda falha.
  for (const home of ['/', '', '/#/', '#/', '/?x=1', undefined, null]) {
    assert.equal(renderPageHeader(context({ activePath: home })), '', 'nao deve renderizar na Home: ' + String(home));
  }

  // Guarda 2 - rota desconhecida tambem nao renderiza: sem secao identificavel
  // o cabecalho reservaria uma faixa vazia.
  for (const path of ['/indefinida', '/category', '/category/a/b', '/pagina-inexistente']) {
    assert.equal(renderPageHeader(context({ activePath: path })), '', 'nao deve renderizar em rota desconhecida: ' + path);
  }

  // Guarda 3 - nas rotas internas de CATEGORIA/ARTIGO (que carregam secao)
    // renderiza, inclusive com query, barra final e caixa diferente. Nas rotas
    // internas sem secao identificavel (/tags, /archive, /search) o cabecalho
    // espera dado real: se o menu/categoria nao nomeia a secao, NAO renderiza -
    // e a mesma regra de "nunca inventar eyebrow" da guarda 6.
    for (const path of ['/category/Institucional', '/category/Institucional?layout=list', '/category/Institucional/', '/category/institucional']) {
    assert.notEqual(renderPageHeader(context({ activePath: path })), '', 'deve renderizar na rota interna: ' + path);
  }
    for (const path of ['/tags', '/archive', '/search']) {
      assert.equal(renderPageHeader(context({ activePath: path })), '', 'sem secao real nao renderiza: ' + path);
      assert.notEqual(
        renderPageHeader(context({ activePath: path, menus: [{ title: 'Acervo', path }], categories: [] })),
        '',
        'com item de menu real a secao existe e o cabecalho renderiza: ' + path
      );
    }

  // Guarda 4 - DADOS REAIS: o h1 e o subtitulo vem do artigo-manchete e o
  // eyebrow vem do item de menu ativo. Nada e inventado.
  const html = renderPageHeader(context());
  assert.match(html, /<h1 class="camap-v3-page-header__title">/);
  assert.ok(html.includes('O CAMAP-AGP'), 'h1 deve ser o titulo do artigo-manchete');
  assert.ok(html.includes('Somos a gestão de pessoas do CAMAP.'), 'subtitulo deve ser o introtext em texto puro');
  assert.ok(html.includes('>O CAMAP<'), 'eyebrow deve ser o titulo do item de menu ativo');
  assert.doesNotMatch(html, /OUTRO ARTIGO/, 'artigo de outra categoria nao pode vencer o filtro');
  assert.doesNotMatch(html, /<strong>|&lt;strong&gt;/, 'o HTML do introtext nao pode vazar para a tela');

  // Guarda 5 - FALLBACK SEM TEXTO INVENTADO: sem artigo-manchete, h1 = nome da
  // secao e subtitulo = descricao REAL da categoria. Se alguem reintroduzir
  // texto de recheio (ex.: "Bem-vindo ao CAMAP"), a guarda falha.
  const fallback = renderPageHeader(context({ activePath: '/category/SemDescricao', articles: [] }));
  assert.ok(fallback.includes('Sem descrição'), 'h1 do fallback deve ser o nome real da secao');
  assert.doesNotMatch(fallback, /__subtitle/, 'sem descricao real o subtitulo deve ser OMITIDO');
  const withDescription = renderPageHeader(context({ activePath: '/category/SemDescricao', articles: [], categories: [{ id: 9, alias: 'SemDescricao', title: 'Sem descrição', description: 'Texto real da categoria.', parentId: null }] }));
  assert.ok(withDescription.includes('Texto real da categoria.'), 'subtitulo do fallback deve ser a descricao real');
  assert.ok(withDescription.includes('Sem descrição'), 'h1 do fallback deve continuar sendo o nome da secao');

  // Guarda 6 - sem QUALQUER dado real o cabecalho NAO renderiza: nunca
  // reservar faixa nem inventar eyebrow.
  assert.equal(renderPageHeader(context({ activePath: '/category/Invisivel', categories: [], menus: [], articles: [] })), '');
  assert.equal(renderPageHeader({ activePath: SECTION_ROUTE }), '');
  assert.equal(renderPageHeader(), '');

  // Guarda 7 - eyebrow NUNCA e a palavra generica "CATEGORIA" (spec §4.3), e o
  // item de menu "Inicio" nunca e usado como nome de secao.
  assert.doesNotMatch(html, /CATEGORIA(?!\w)/);
  const noMenu = renderPageHeader(context({ menus: [] }));
    const eyebrowOf = (markup) => (/__eyebrow">([^<]*)</.exec(markup) || [, ''])[1];
    assert.notEqual(eyebrowOf(html), 'Início', 'Inicio nao e nome de secao no eyebrow');
    assert.notEqual(eyebrowOf(noMenu), 'Início', 'Inicio nao e nome de secao no eyebrow');
    assert.equal(eyebrowOf(noMenu), 'O CAMAP', 'sem menu, o nome da secao vem da categoria-mae real');

  // Guarda 8 - o item de menu ativo tem precedencia sobre a categoria-mae
  // (o rotulo que o usuario ve na navegacao e o dado mais fiel).
  const childRoute = renderPageHeader(context({ activePath: '/category/Estrutura' }));
  assert.ok(childRoute.includes('>Nossas gerências<'), 'deve usar o titulo do item de menu ativo');
  assert.ok(childRoute.includes('Nossa estrutura'), 'h1 do manchete da secao Estrutura');
  const noMenuChild = renderPageHeader(context({ activePath: '/category/Estrutura', menus: [] }));
  assert.ok(noMenuChild.includes('>Estrutura<'), 'sem menu, cai para a categoria-mae');

  // Guarda 9 - prioridade do filtro de categoria dos manchetes: com
  // headerCategory configurado, artigo de outra categoria e ignorado; sem
  // configuracao, aceita-se o artigo de alias igual em qualquer categoria.
  const unscoped = renderPageHeader(context({ settings: { headerCategory: '' }, articles: [{ alias: 'Institucional', title: 'Solto', introtext: '', categoryAlias: 'Qualquer' }] }));
  assert.ok(unscoped.includes('Solto'), 'sem headerCategory o alias da secao e o criterio');
  const wrongScope = renderPageHeader(context({ settings: { headerCategory: 'Cabecalhos' }, articles: [{ alias: 'Institucional', title: 'Solto', introtext: '', categoryAlias: 'Qualquer' }] }));
  assert.doesNotMatch(wrongScope, /Solto/, 'headerCategory configurado e filtro obrigatorio de conteudo');

  // Guarda 10 - ESCAPE e safeUrl. Nenhum texto de dado pode virar markup e
  // nenhuma URL perigosa pode chegar ao href.
  const unsafe = renderPageHeader(context({
    articles: [{ alias: 'Institucional', title: '<img src=x onerror=alert(1)>', introtext: '<script>alert(2)</script>perigo', categoryAlias: 'Cabecalhos' }],
    menus: [{ title: '<b>O CAMAP</b>', path: '/category/Institucional' }]
  }));
  assert.doesNotMatch(unsafe, /<img|<script>/);
  assert.match(unsafe, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.ok(unsafe.includes('perigo'), 'texto legitimo ao redor do script deve sobreviver');

  const jsAlias = renderPageHeader(context({
    articles: [{ alias: 'Institucional', title: 'a', introtext: '', categoryAlias: 'Cabecalhos' }],
    articleLink: () => 'javascript:alert(1)'
  }));
  assert.equal(jsAlias.includes('javascript:alert(1)'), false, 'safeUrl deve barrar javascript:');

  // Guarda 11 - BREADCRUMB: comeca em Inicio, termina na secao atual marcada
  // com aria-current, e so usa niveis REAIS da cadeia de categorias.
  const crumbs = resolveTrail('/category/Estrutura', { menus: [], categories: CATEGORIES });
  assert.deepEqual(crumbs.map((item) => item.label), ['O CAMAP', 'Estrutura']);
  assert.ok(html.includes('aria-label="Trilha de navega'), 'a navegacao da trilha e rotulada');
  assert.ok(html.includes('aria-current="page"'), 'o ultimo item da trilha e a pagina atual');
  assert.equal((html.match(/aria-current="page"/g) || []).length, 1, 'exatamente um item e a pagina atual');
  assert.ok(html.indexOf('Início') < html.indexOf('O CAMAP'), 'a trilha comeca em Inicio');

  // Guarda 12 - predicado isolado e alias da rota.
  assert.equal(routeMatchesSection('/category/Institucional'), true);
  assert.equal(routeMatchesSection('/category/Institucional?layout=list'), true);
  assert.equal(routeMatchesSection('/'), false);
  assert.equal(routeMatchesSection('/#/'), false);
  assert.equal(routeMatchesSection(''), false);
  assert.equal(routeMatchesSection(undefined), false);
  assert.equal(sectionAliasFromPath('/category/Institucional'), 'Institucional');
  assert.equal(sectionAliasFromPath('/category/Institucional?layout=list'), 'Institucional');
  assert.equal(sectionAliasFromPath('/category/Estrutura%20X'), 'Estrutura X');
  assert.equal(sectionAliasFromPath('/'), '');
  assert.equal(sectionAliasFromPath('/tags'), '');
  assert.equal(sectionAliasFromPath(undefined), '');

  // Guarda 13 - helpers de resolucao com dado malformado nunca lancam.
  assert.equal(resolveSectionName('/category/Institucional', {}), '');
  assert.equal(resolveSectionName(undefined, {}), '');
  assert.equal(resolveHeadline('/category/Institucional', {}), null);
  assert.equal(resolveHeadline('/', { articles: HEADLINES }), null);
  assert.deepEqual(resolveTrail('/', { menus: MENUS, categories: CATEGORIES }), []);
  assert.equal(toPlainText('<p>a &amp; b</p>'), 'a & b');
  assert.equal(toPlainText('<script>x</script>ok'), 'ok');
  assert.equal(toPlainText(undefined), '');

  // Guarda 14 - contrato de modulo e posicao acima do componente.
  assert.equal(pageHeaderModule.name, 'mod_page_header');
  assert.equal(typeof pageHeaderModule.render, 'function');
  assert.equal(pageHeaderModule.settings.position, 'main-top');
  assert.equal(pageHeaderModule.settingsSchema.headerCategory, 'string');
  assert.equal(pageHeaderModule.render(context()), renderPageHeader(context()));

  // Guarda 15 - manifest.json consistente com o modulo.
  const manifest = JSON.parse(await readFile(new URL('./manifest.original.json', import.meta.url), 'utf8'));
  assert.equal(manifest.key, 'camap-v3-page-header');
  assert.equal(manifest.type, 'Module');
  assert.equal(manifest.entryPointUrl, './module.js');
  assert.deepEqual(manifest.params.map((p) => p.name).sort(), Object.keys(pageHeaderModule.settingsSchema).sort());

  // Guarda 16 - CSS proprio da extensao (diretriz de arquitetura modular).
  // O descritor declara o arquivo e o host injeta o <link> pelo mapa
  // `moduleStyles`; sem esta guarda o caminho poderia divergir do pacote real
  // e o cabecalho chegaria sem estilo.
  assert.deepEqual(manifest.styles, ['./media/css/page-header.css'], 'o descritor deve declarar o CSS proprio da extensao');
  const packCss = await readFile(new URL('../../../../src/media/mod_page_header/css/page-header.css', import.meta.url), 'utf8');
  for (const cls of ['__inner', '__crumbs', '__crumb-sep', '__eyebrow', '__title', '__subtitle']) {
    assert.ok(packCss.includes('.camap-v3-page-header' + cls), 'o CSS proprio deve cobrir .camap-v3-page-header' + cls);
  }
  // Valores normativos da spec §4.3.
  assert.ok(packCss.includes('repeating-linear-gradient'), 'a textura da faixa e obrigatoria');
  assert.ok(/rgba\(0, 193, 159, 0\.24\)/.test(packCss), 'a cor do filete da textura vem da spec');
  assert.ok(packCss.includes('clamp(42px, 6vw, 66px)'), 'o h1 usa o clamp da spec');
  assert.ok(packCss.includes('#65d1bd'), 'o eyebrow sobre fundo escuro usa #65d1bd');
  assert.ok(packCss.includes('#c0d3d6'), 'o subtitulo usa #c0d3d6');
  assert.ok(packCss.includes('#a8c2c7'), 'o breadcrumb usa #a8c2c7');
  assert.ok(packCss.includes('margin-bottom: 45px'), 'o breadcrumb reserva 45px abaixo');
  assert.ok(packCss.includes('padding-block: 55px 70px'), 'o interno usa o padding-block da spec');
  assert.ok(packCss.includes('padding-block: 40px 55px'), 'mobile usa 40px 55px');
    // O prototipo nao tem bloco de cabecalho em <=960 (so 960 para a grade de
    // category-cards/agenda): o breadcrumb cai direto de 45px (base, L202) para
    // 35px em <=720 (L337). Um bloco <=960 aqui era falso positivo da ordem R3.
    assert.doesNotMatch(packCss.replace(/\/\*[\s\S]*?\*\//g, ''), /@media \(max-width: 960px\)/, 'sem bloco <=960: o prototipo nao tem cabecalho nesse breakpoint');
    assert.ok(packCss.includes('@media (max-width: 720px)'), 'breakpoint 720 presente');
    assert.ok(/@media \(max-width: 720px\)[\s\S]*?margin-bottom: 35px[\s\S]*?\n\}/.test(packCss), 'o breadcrumb reduz para 35px somente em <=720');
  // Leitura pelos tokens do template, sempre com fallback literal.
  assert.ok(/var\(--camap-navy, #003b52\)/.test(packCss), 'a faixa le o token navy com fallback');
  // A extensao precisa funcionar em QUALQUER posicao: nenhum seletor pode
  // depender do shell (posicao, celula do main-top, wrapper do template). O
  // teste olha apenas os seletores reais, ignorando os comentarios que citam
  // esses nomes.
  const selectorBodies = packCss.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const shellSel of ['.camap-v3-template', '__position--', 'main-top-cell', '{{']) {
    assert.equal(selectorBodies.includes(shellSel), false, 'o CSS proprio nao pode depender do shell: ' + shellSel);
  }
  // Cada seletor parte da raiz da propria extensao.
  for (const block of selectorBodies.replace(/@media[^{]*\{/g, '').split('}')) {
    const sel = block.split('{')[0].trim();
    if (!sel || sel.startsWith('@') || sel === ':root') continue;
    assert.ok(sel.includes('.camap-v3-page-header'), 'todo seletor deve partir da raiz da extensao: ' + sel);
  }

  console.log('camap-v3-page-header: ausente na Home, dados reais do host, fallback sem texto inventado, escape/safeUrl, contrato e manifesto consistentes.');
}
