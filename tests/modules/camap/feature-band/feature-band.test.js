/*
 * Testes autocontidos da extensão `camap-v3-feature-band` — mesmo padrão de
 * autocontenção do pacote `camap-v3` (ver ../../index.js): não depende de
 * nada em web-devs/MINIJOOMLA/.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { renderFeatureBand, featureBandModule } from '../../../../src/modules/mod_feature_band/mod_feature_band.js';

const REAL_IMAGE = '/teams/camap-agp/SiteAssets/minijoomla/uploads/img-1795092346487-1.png';

/* Shape real do artigo do host: `fulltext` em HTML com acentos como entidades. */
const article = {
  Id: 24,
  Title: 'Quem somos?',
  Alias: 'quem-somos',
  Fulltext: '<p>A CAMAP-AGP atua na gest&atilde;o de projetos de po&ccedil;os.</p><div>Segundo par&aacute;grafo.</div>'
};

export async function runFeatureBandTests() {
  // Sem nenhum conteúdo não há faixa: estado vazio honesto, sem moldura vazia.
  assert.equal(renderFeatureBand(), '', 'No context at all renders nothing and never throws');
  assert.equal(renderFeatureBand({ settings: {} }), '');
  assert.equal(renderFeatureBand({ settings: { image: '' } }), '');

  // Conteúdo próprio da instância, com imagem real.
  const own = renderFeatureBand({ settings: {
    eyebrow: 'Institucional', title: 'Quem somos', body: 'Primeiro parágrafo.\nSegundo parágrafo.',
    image: REAL_IMAGE, imageAlt: 'Equipe CAMAP-AGP'
  } });
  assert.match(own, /^<section class="camap-v3-feature-band" style="--camap-v3-band-image-width:50fr;--camap-v3-band-text-width:50fr/);
  assert.match(own, /<span class="camap-v3-feature-band__eyebrow">Institucional<\/span>/);
  assert.match(own, /<h2 class="camap-v3-feature-band__heading">Quem somos<\/h2>/);
  assert.equal((own.match(/camap-v3-feature-band__text/g) ?? []).length, 2, 'Each line becomes one paragraph');
  assert.match(own, /<img class="camap-v3-feature-band__image" src="\/teams\/camap-agp\/SiteAssets\/minijoomla\/uploads\/img-1795092346487-1\.png" alt="Equipe CAMAP-AGP"/);

  // Sem imagem configurada a faixa cai para uma coluna só, sem <img>.
  const textOnly = renderFeatureBand({ settings: { title: 'Só texto', body: 'Corpo.' } });
  assert.match(textOnly, /camap-v3-feature-band--text-only/);
  assert.equal((textOnly.match(/<img /g) ?? []).length, 0, 'A configured band never invents an image');

  // Título/corpo/link podem vir do artigo real; acentos decodificados uma vez.
    // O artigo é localizado pelo alias em `context.articles` — o contrato real do
    // host (`context.article` é o artigo da rota atual, `null` na Home).
    const fromArticle = renderFeatureBand({ settings: { articleAlias: 'quem-somos' }, article: null, articles: [article] });
  assert.match(fromArticle, /<h2 class="camap-v3-feature-band__heading">Quem somos\?<\/h2>/);
  assert.match(fromArticle, /gestão de projetos de poços/);
  assert.match(fromArticle, /Segundo parágrafo\./);
  assert.doesNotMatch(fromArticle, /&amp;atilde;|&lt;p&gt;|<strong>/);

  // Botão de ação só existe com rótulo E destino seguros. MISSAO-01: o link
  // NÃO carrega mais a classe do shell `camap-v3-template__button` — é link
  // verde com seta, desenhado pelo CSS próprio da extensão.
  assert.equal((fromArticle.match(/camap-v3-feature-band__link/g) ?? []).length, 0, 'No label, no action button');
  const withAction = renderFeatureBand({
    settings: { title: 'T', articleAlias: 'quem-somos', actionLabel: 'Ver mais' },
      article: null, articles: [article]
  });
  assert.match(withAction, /<a class="camap-v3-feature-band__link" href="#\/article\/quem-somos">Ver mais<span class="camap-v3-feature-band__icon" aria-hidden="true">→<\/span><\/a>/, 'MISSAO-01: link com ícone padrão, sem classe do shell');
  assert.doesNotMatch(withAction, /camap-v3-template__button/, 'nenhuma classe do shell no link');
  const blocked = renderFeatureBand({
    settings: { title: 'T', articleUrl: 'javascript:alert(1)', actionLabel: 'Clique' }
  });
  assert.doesNotMatch(blocked, /javascript:/, 'Unsafe URL never reaches the markup');

  // Escapes de HTML/XSS no texto e nos atributos.
  const escaped = renderFeatureBand({ settings: { title: '<script>alert(1)</script>', body: '<b>x</b>', image: '" onerror="alert(1)' } });
  assert.doesNotMatch(escaped, /<script>|onerror=/);

  // Contrato de módulo: settings declarados e render(context) delegando.
  assert.equal(featureBandModule.name, 'mod_feature_band');
  assert.equal(typeof featureBandModule.render, 'function');
  assert.equal(featureBandModule.render({ settings: {}, article: null }), '');
  assert.match(featureBandModule.render({ settings: { title: 'Via contrato' }, article: null }), /Via contrato/);

  // MISSAO-01 (28/11/2026): actionIcon, igual ao hero — presente, vazio e
  // escapado. O padrão é "→"; vazio oculta o <span>.
  assert.equal(featureBandModule.settings.actionIcon, '→', 'default do actionIcon é a seta');
  const iconDefault = renderFeatureBand({ settings: { title: 'T', articleUrl: '#/article/nosso-time', actionLabel: 'Ir' } });
  assert.match(iconDefault, />Ir<span class="camap-v3-feature-band__icon" aria-hidden="true">→<\/span><\/a>/, 'sem actionIcon configurado usa o default');
  const iconEmpty = renderFeatureBand({ settings: { title: 'T', articleUrl: '#/article/nosso-time', actionLabel: 'Ir', actionIcon: '' } });
  assert.match(iconEmpty, />Ir<\/a>/, 'actionIcon vazio remove o span');
  assert.doesNotMatch(iconEmpty, /camap-v3-feature-band__icon|aria-hidden/, 'sem ícone não sobra span nem aria-hidden');
  const iconSpaces = renderFeatureBand({ settings: { title: 'T', articleUrl: '#/article/nosso-time', actionLabel: 'Ir', actionIcon: '   ' } });
  assert.match(iconSpaces, />Ir<\/a>/, 'actionIcon só com espaços é tratado como vazio');
  const iconEscaped = renderFeatureBand({ settings: { title: 'T', articleUrl: '#/article/nosso-time', actionLabel: 'Ir', actionIcon: '<img src=x onerror=alert(1)>"' } });
  assert.match(iconEscaped, /<span class="camap-v3-feature-band__icon" aria-hidden="true">&lt;img src=x onerror=alert\(1\)&gt;&quot;<\/span>/, 'ícone é escapado por completo');
  assert.doesNotMatch(iconEscaped, /<img src=x/, 'ícone nunca injeta markup');

  // Ordem da composição: eyebrow → título → texto → ação (desenho da seção
  // .mission do modelo, MISSAO-01).
  const ordered = renderFeatureBand({ settings: {
    eyebrow: 'Institucional', title: 'Quem somos?', body: 'Primeiro.\nSegundo.',
    image: REAL_IMAGE, articleUrl: '#/article/nosso-time', actionLabel: 'Conheça o nosso time'
  } });
  const orderPositions = [
    ordered.indexOf('camap-v3-feature-band__eyebrow'),
    ordered.indexOf('camap-v3-feature-band__heading'),
    ordered.indexOf('camap-v3-feature-band__text'),
    ordered.indexOf('camap-v3-feature-band__action')
  ];
  assert.ok(orderPositions.every((position) => position >= 0), 'eyebrow, título, texto e ação presentes');
  assert.deepEqual(orderPositions, [...orderPositions].sort((a, b) => a - b), 'ordem eyebrow → título → texto → ação');

  // Render com os settings REAIS da instância 17 de produção
  // (tmp/missao-01/instancias-producao.json, copiados aqui como contrato).
  const PROD_SETTINGS = {
    eyebrow: 'Institucional',
    title: 'Quem somos?',
    articleAlias: 'quem-somos',
    image: '/teams/camap-agp/SiteAssets/minijoomla/uploads/img-1795117758601-7.png',
    imageAlt: 'Estrutura da CAMAP-AGP',
    actionLabel: 'Conheça o nosso time',
    articleUrl: '#/article/nosso-time'
  };
  const prod = renderFeatureBand({ settings: PROD_SETTINGS, article: null, articles: [] });
  assert.match(prod, /^<section class="camap-v3-feature-band" style="--camap-v3-band-image-width:50fr;--camap-v3-band-text-width:50fr/, 'instância real mantém as duas colunas (imagem + texto)');
  assert.match(prod, /<span class="camap-v3-feature-band__eyebrow">Institucional<\/span>/);
  assert.match(prod, /<h2 class="camap-v3-feature-band__heading">Quem somos\?<\/h2>/);
  assert.match(prod, /src="\/teams\/camap-agp\/SiteAssets\/minijoomla\/uploads\/img-1795117758601-7\.png" alt="Estrutura da CAMAP-AGP"/);
  assert.match(prod, /<a class="camap-v3-feature-band__link" href="#\/article\/nosso-time">Conheça o nosso time<span class="camap-v3-feature-band__icon" aria-hidden="true">→<\/span><\/a>/);
  assert.doesNotMatch(prod, /camap-v3-template__button/);

  // MISSAO-01 + FAIXA-01: manifesto consistente com os parâmetros.
  const manifest = JSON.parse(await readFile(new URL('./manifest.original.json', import.meta.url), 'utf8'));
  assert.equal(manifest.key, 'camap-v3-feature-band');
  assert.equal(manifest.type, 'Module');
  assert.equal(manifest.entryPointUrl, './module.js');
  assert.equal(manifest.version, '0.6.0', 'PADRONIZACAO eleva a versão da extensão');
  assert.deepEqual(manifest.params.map((param) => param.name).sort(), featureBandModule.settingsSchema.map((param) => param.name).sort());
  assert.equal(manifest.params.find((param) => param.name === 'actionIcon').default, '→', 'default do actionIcon no manifesto');

  // CSS próprio da MISSAO-01: desenho da seção .mission do modelo e
  // NENHUM seletor do shell (isolamento de arquitetura).
  const css = await readFile(new URL('../../../../src/media/mod_feature_band/css/feature-band.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /camap-v3-template/, 'feature-band.css nunca menciona o shell camap-v3-template');
  const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(cssNoComments, /\.camap-v3-feature-band\{[^}]*grid-template-columns:minmax\(0,var\(--camap-v3-band-image-width,1fr\)\) minmax\(0,var\(--camap-v3-band-text-width,1fr\)\)[^}]*gap:var\(--camap-v3-band-gap,72px\)[^}]*align-items:stretch[^}]*min-height:var\(--camap-v3-band-min-height,auto\)[^}]*padding:var\(--camap-v3-band-margin-top,72px\) var\(--camap-v3-band-margin-right,72px\) var\(--camap-v3-band-margin-bottom,72px\) var\(--camap-v3-band-margin-left,72px\)[^}]*background:transparent\s*\}/, 'FAIXA-01: raiz estica as colunas e recebe geometria toda de params de instância');
  assert.match(cssNoComments, /\.camap-v3-feature-band__media\{[^}]*position:relative[^}]*margin:0[^}]*border:0[^}]*overflow:hidden\s*\}/, 'mídia esticada pela grade, sem moldura, referência da imagem absoluta');
  // Prévia FAIXA-01 na home real: com a imagem no fluxo, a altura natural dela definia a linha. Fora do fluxo, quem define é o texto.
  // (0,2,0): a regra geral de imagens do shell (height:auto, 0,1,1) vencia a da extensão.
  assert.match(cssNoComments, /\.camap-v3-feature-band \.camap-v3-feature-band__image\{[^}]*position:absolute[^}]*inset:0[^}]*display:block[^}]*width:100%[^}]*height:100%[^}]*object-fit:var\(--camap-v3-band-image-fit,cover\)\s*\}/, 'FAIXA-01: imagem fora do fluxo preenche exatamente a altura do bloco de texto');
  assert.match(cssNoComments, /\.camap-v3-feature-band__content\{[^}]*align-self:center[^}]*\}/, 'texto centralizado quando a altura mínima passa da altura do texto');
  assert.match(cssNoComments, /@media \(max-width:960px\)\{[\s\S]*\.camap-v3-feature-band \.camap-v3-feature-band__image\{\s*position:static;\s*height:auto\s*\}/, 'uma coluna: imagem volta ao fluxo na altura natural');
  assert.doesNotMatch(cssNoComments, /aspect-ratio/, 'o asset real tem texto e não pode ser recortado');
  assert.match(cssNoComments, /@media \(max-width:960px\)\{[^{]*\.camap-v3-feature-band\{[^}]*grid-template-columns:minmax\(0,1fr\)[^}]*gap:45px[^}]*min-height:0[^}]*padding-block:48px\s*\}/, 'empilhamento responsivo preservado (regra existente ≤960px)');
  assert.match(cssNoComments, /\.camap-v3-feature-band__heading\{[^}]*margin:16px 0 0[^}]*color:var\(--camap-navy,#003b52\)[^}]*font:600 clamp\(32px,4vw,48px\)\/1\.08 Manrope,Arial,sans-serif[^}]*letter-spacing:-\.035em\s*\}/, 'título grande do modelo');
  assert.match(cssNoComments, /\.camap-v3-feature-band__text\{[^}]*margin:26px 0 0[^}]*color:#234c58[^}]*font:400 20px\/1\.55 var\(--camap-font-body,'DM Sans',Arial,sans-serif\)\s*\}/, 'texto de abertura do modelo');
  assert.match(cssNoComments, /\.camap-v3-feature-band__text \+ \.camap-v3-feature-band__text\{[^}]*margin-top:16px[^}]*color:var\(--camap-muted,#627a82\)[^}]*font-size:16px[^}]*line-height:1\.7\s*\}/, 'segundo parágrafo em muted do modelo');
  assert.match(cssNoComments, /\.camap-v3-feature-band \.camap-v3-feature-band__link\{[^}]*display:inline-flex[^}]*gap:12px[^}]*background:var\(--mj-button-bg,none\)[^}]*color:var\(--mj-button-color,var\(--camap-green,#00866b\)\)[^}]*text-decoration:none\s*\}/, 'link verde com seta');
  assert.match(cssNoComments, /\.camap-v3-feature-band \.camap-v3-feature-band__link:hover\{[^}]*background:var\(--mj-button-hover-bg,none\)[^}]*color:var\(--mj-button-hover-color,var\(--camap-green-dark,#006f5a\)\)[^}]*text-decoration:underline\s*\}/, 'hover do link');

    await runArticleAliasTests();
    await runUrlHardeningTests();
    await runLegacyKeyTests();
    await runFaixa01ParamTests();
    await runFaixa01ProdTests();
  }

  /* Contexto REAL da Home: `context.article` é `null` (`moduleContext.article =
   * pendingArticle` — artigo da rota atual) e o artigo desejado só existe em
   * `context.articles`, a primeira página real (até 50 itens). */
  const HOME_CONTEXT = {
    article: null,
    articles: [
      { Id: 24, Title: 'Quem somos?', Alias: 'quem-somos', State: 1,
        Introtext: '<p>A CAMAP-AGP &eacute; uma ger&ecirc;ncia da &aacute;rea de Po&ccedil;os.</p>' },
      { Id: 25, Title: 'Nosso time', Alias: 'nosso-time', State: 1,
        Introtext: '<p>Conhe&ccedil;a as pessoas da CAMAP-AGP.</p>' }
    ]
  };

  async function runArticleAliasTests() {
    // O caso que estava quebrado: só `articleAlias`, sem `article` de rota.
    const home = renderFeatureBand({ settings: { articleAlias: 'quem-somos' }, ...HOME_CONTEXT });
    assert.match(home, /<h2 class="camap-v3-feature-band__heading">Quem somos\?<\/h2>/,
      'articleAlias resolves against context.articles on the Home route');
    assert.match(home, /gerência da área de Poços/);
    assert.doesNotMatch(home, /Nosso time/, 'Only the requested alias is used, never another article');

    // Correspondência exata e case-insensitive; alias inexistente NÃO cai para
    // outro artigo nem publica faixa vazia.
    assert.match(renderFeatureBand({ settings: { articleAlias: 'QUEM-SOMOS' }, ...HOME_CONTEXT }), /Quem somos\?/);
    assert.equal(renderFeatureBand({ settings: { articleAlias: 'nao-existe' }, ...HOME_CONTEXT }), '',
      'Missing alias never falls back to another article or an empty frame');
    assert.equal(renderFeatureBand({ settings: { articleAlias: 'quem-som' }, ...HOME_CONTEXT }), '',
      'Alias matching is exact, never a prefix match');

    // Com conteúdo próprio a faixa continua, e o link aponta para o alias real
    // mesmo quando o artigo não está na página de 50.
    const own = renderFeatureBand({
      settings: { articleAlias: 'nao-existe', title: 'Título próprio', actionLabel: 'Abrir' }, ...HOME_CONTEXT
    });
    assert.match(own, /Título próprio/);
    assert.match(own, /href="#\/article\/nao-existe"/);

    // Artigo despublicado não é usado como fonte.
    const draft = renderFeatureBand({
      settings: { articleAlias: 'rascunho' },
      article: null,
      articles: [{ Id: 99, Title: 'Rascunho', Alias: 'rascunho', State: 0, Introtext: '<p>Não publicado.</p>' }]
    });
    assert.doesNotMatch(draft, /Rascunho|Não publicado/, 'Unpublished articles are not a content source');

    // Contrato REAL do host: `context.articles` já vem de `listArticles`, que
    // filtra por publicação em `allArticles` e devolve o objeto de domínio de
    // `mapArticle` — com a propriedade booleana `published`, SEM `state`. O
    // `State` em texto (`'Published'`, o que a coluna real do SharePoint
    // devolve antes do mapeamento) também precisa ser aceito, conforme a
    // allowlist `published()` de `infrastructure/spmiddle-adapter.js`.
    const DOMAIN = [
      { id: 24, title: 'Quem somos?', alias: 'quem-somos', introtext: '<p>Domínio publicado.</p>', published: true },
      { id: 25, title: 'Rascunho', alias: 'rascunho', introtext: '<p>Não publicado.</p>', published: false },
      { id: 26, title: 'Sem estado', alias: 'sem-estado', introtext: '<p>Legado.</p>' }
    ];
    assert.match(
      renderFeatureBand({ settings: { articleAlias: 'quem-somos' }, article: null, articles: DOMAIN }),
      /Quem somos\?/,
      'The real domain object (boolean `published`, no `state`) is a valid source'
    );
    assert.equal(
      renderFeatureBand({ settings: { articleAlias: 'rascunho' }, article: null, articles: DOMAIN }),
      '',
      'published:false in the domain object is never a source'
    );
    assert.match(
      renderFeatureBand({ settings: { articleAlias: 'sem-estado' }, article: null, articles: DOMAIN }),
      /Sem estado/,
      'A record without `state`/`published` (legacy row) stays published'
    );

    // `State` em texto: a coluna real grava 'Published'. Antes o filtro só
    // aceitava 1/ausente e descartava TODOS os 45 publicados na Home.
    const TEXT_STATE = [
      { Id: 30, Title: 'Em texto', Alias: 'em-texto', State: 'Published', Introtext: '<p>Texto publicado.</p>' },
      { Id: 31, Title: 'Rascunho texto', Alias: 'rascunho-texto', State: 'Draft', Introtext: '<p>Rascunho.</p>' },
      { Id: 32, Title: 'Lixeira', Alias: 'lixeira', State: 'Trashed', Introtext: '<p>Lixeira.</p>' }
    ];
    assert.match(
      renderFeatureBand({ settings: { articleAlias: 'em-texto' }, article: null, articles: TEXT_STATE }),
      /Em texto/,
      "State 'Published' (the real SharePoint column value) must resolve"
    );
    for (const variant of ['published', 'Publicado', 'publicado']) {
      assert.match(
        renderFeatureBand({
          settings: { articleAlias: 'variante' }, article: null,
          articles: [{ Id: 33, Title: 'Variante', Alias: 'variante', State: variant, Introtext: '<p>OK.</p>' }]
        }),
        /Variante/,
        `State '${variant}' is in the host allowlist`
      );
    }
    assert.equal(
      renderFeatureBand({ settings: { articleAlias: 'rascunho-texto' }, article: null, articles: TEXT_STATE }), '',
      "State 'Draft' is never a source"
    );
    assert.equal(
      renderFeatureBand({ settings: { articleAlias: 'lixeira' }, article: null, articles: TEXT_STATE }), '',
      "State 'Trashed' is never a source"
    );

    // Sem alias configurado, o artigo da rota atual continua valendo como fonte.
    const routed = renderFeatureBand({ settings: {}, article: { Title: 'Da rota', Alias: 'da-rota', Introtext: '<p>Rota.</p>' } });
    assert.match(routed, /Da rota/);

    // `context` ausente/inválido nunca lança.
    assert.equal(renderFeatureBand({ settings: { articleAlias: 'x' }, articles: null }), '');
    assert.equal(renderFeatureBand({ settings: { articleAlias: 'x' }, articles: 'nope' }), '');
  }

  /* Endurecimento de URL: mesma implementação forte do host
   * (`security/sanitize.js`), que a versão 0.1.0 não tinha. */
  const ATTACKS = [
    ['/\\evil.example/x.png', 'Barra invertida é normalizada para / pelo browser e escapa da origem'],
    ['/\\/evil.example/x.png', 'Barras invertida+normal'],
    ['ftp://evil.example/x.png', 'Protocolo fora da allowlist'],
    ['gopher://evil.example/x.png', 'Protocolo fora da allowlist'],
    ['https://user:pass@evil.example/x.png', 'Userinfo'],
    ['//evil.example/x.png', 'Protocol-relative'],
    ['javascript:alert(1)', 'Esquema bloqueado'],
    ['vbscript:msgbox(1)', 'Esquema bloqueado'],
    ['data:image/svg+xml;base64,PHN2Zz4=', 'Esquema bloqueado'],
    ['file:///C:/Windows/win.ini', 'Esquema bloqueado'],
    ['java\nscript:alert(1)', 'Controle no meio do esquema'],
    ['\u0000javascript:alert(1)', 'NUL'],
    ['x.png" onerror="alert(1)', 'Quebra de atributo']
  ];

  async function runUrlHardeningTests() {
    for (const [attack, why] of ATTACKS) {
      const out = renderFeatureBand({ settings: { title: 'T', image: attack, imageAlt: 'a' } });
      assert.doesNotMatch(out, /<img /, `Imagem recusada (${why}): ${JSON.stringify(attack)}`);
      const url = renderFeatureBand({ settings: { title: 'T', articleUrl: attack, actionLabel: 'Ir' } });
      assert.doesNotMatch(url, /evil\.example|javascript:|vbscript:|data:|gopher:|file:|onerror=/,
        `URL recusada (${why}): ${JSON.stringify(attack)}`);
    }

    // URLs legítimas continuam passando, sem escape quebrador de atributo.
    const ok = renderFeatureBand({ settings: {
      title: 'T', image: REAL_IMAGE, articleUrl: '/teams/camap-agp/SiteAssets/x.png?a=1&b=2', actionLabel: 'Ir'
    } });
    assert.match(ok, /<img /, 'Caminho site-relativo real continua aceito');
    assert.match(ok, /href="\/teams\/camap-agp\/SiteAssets\/x\.png\?a=1&amp;b=2"/, 'URL válida é apenas escapada');
    // Espaço cru não passa (mesma regra do host): a URL precisa vir codificada.
    assert.doesNotMatch(renderFeatureBand({ settings: { title: 'T', articleUrl: '/x y.png', actionLabel: 'Ir' } }), /href="/,
      'Espaço cru é recusado, como no host');
    const mail = renderFeatureBand({ settings: { title: 'T', articleUrl: 'mailto:camap@petrobras.com.br', actionLabel: 'Fale' } });
    assert.match(mail, /href="mailto:camap@petrobras\.com\.br"/, 'mailto: continua permitido');

    // Sem imagem válida não sobra coluna de mídia: a faixa é só texto.
    const emptyMedia = renderFeatureBand({ settings: { title: 'T', image: '/\\evil.example/x.png' } });
    assert.match(emptyMedia, /camap-v3-feature-band--text-only/);
      }

      /*
       * Chave divergente não pode redirecionar o botão em silêncio (defeito
       * relatado na auditoria da instância 17): a instância gravava `actionUrl`
       * enquanto o esquema lia `articleUrl`, e o botão caía no link do alias.
       */
      async function runLegacyKeyTests() {
        const withLegacy = renderFeatureBand({ settings: {
          title: 'T', articleAlias: 'quem-somos', actionUrl: '#/article/nosso-time', actionLabel: 'Conheça o nosso time'
        } });
        assert.match(withLegacy, /href="#\/article\/nosso-time"/,
          'A grafia antiga `actionUrl` é lida e sobrepõe o link do alias');
        assert.doesNotMatch(withLegacy, /href="#\/article\/quem-somos"/, 'O alias não vence a URL configurada');

        const canonical = renderFeatureBand({ settings: {
          title: 'T', articleAlias: 'quem-somos', articleUrl: '#/article/nosso-time', actionLabel: 'Ir'
        } });
        assert.match(canonical, /href="#\/article\/nosso-time"/, 'A chave canônica continua valendo');

        const both = renderFeatureBand({ settings: {
          title: 'T', articleAlias: 'quem-somos', articleUrl: '#/article/nosso-time', actionUrl: '#/article/outro', actionLabel: 'Ir'
        } });
        assert.match(both, /href="#\/article\/nosso-time"/, 'A chave canônica tem precedência quando as duas existem');

        const none = renderFeatureBand({ settings: { title: 'T', articleAlias: 'quem-somos', actionLabel: 'Ir' } });
        assert.match(none, /href="#\/article\/quem-somos"/, 'Sem URL configurada o botão usa o alias resolvido');

                await runTextFallbackTests();
                await runEntityCaseTests();
              }

              /* O host entrega `fulltext: ''` (string vazia, NÃO nula — ver
               * `spmiddle-adapter.js`). Com `??` a corrente parava em `''` e o
               * `introtext` real do artigo nunca era alcançado, deixando a faixa sem
               * corpo. Vazio (ou só espaços) deve ser tratado como ausente. */
              async function runTextFallbackTests() {
                const hostShape = renderFeatureBand({
                  settings: { articleAlias: 'quem-somos' },
                  article: null,
                  articles: [{ Id: 24, Title: 'Quem somos?', Alias: 'quem-somos',
                    Fulltext: '', fulltext: '', Introtext: '<p>Corpo real vindo do introtext.</p>' }]
                });
                assert.match(hostShape, /Corpo real vindo do introtext\./,
                  'fulltext vazio não pode mascarar o introtext real');
                assert.match(hostShape, /camap-v3-feature-band__text">Corpo real vindo do introtext\./,
                  'O corpo real precisa virar parágrafo dentro da faixa');

                const whitespace = renderFeatureBand({
                  settings: { articleAlias: 'x' },
                  article: null,
                  articles: [{ Id: 25, Title: 'X', Alias: 'x', fulltext: '   ', introtext: '<p>Só espaços não conta como conteúdo.</p>' }]
                });
                assert.match(whitespace, /Só espaços não conta como conteúdo\./,
                  'fulltext só com espaços também cede lugar ao introtext');

                // O fulltext real continua tendo precedência quando existe de fato.
                const prefersFulltext = renderFeatureBand({
                  settings: { articleAlias: 'y' },
                  article: null,
                  articles: [{ Id: 26, Title: 'Y', Alias: 'y', fulltext: '<p>FULLTEXT REAL</p>', introtext: '<p>INTROTEXT</p>' }]
                });
                assert.match(prefersFulltext, /FULLTEXT REAL/, 'fulltext real vence o introtext');
                assert.doesNotMatch(prefersFulltext, /INTROTEXT/, 'O introtext não é somado ao fulltext');
              }

              /* Entidades nomeadas são CASE-EXATAS: `&Aacute;` é `Á`. Normalizar a
               * busca para minúsculas trocava maiúsculas acentuadas por minúsculas em
               * títulos e corpo. Pontos de código inválidos não podem lançar
               * `RangeError` (o render inteiro cairia). */
              async function runEntityCaseTests() {
                const upper = renderFeatureBand({
                  settings: { articleAlias: 'a' },
                  article: null,
                  articles: [{ Id: 27, Title: '&Aacute;gua &Oacute;rg&atilde;o', Alias: 'a',
                    fulltext: '<p>&Aacute;GUA &Eacute; &Ccedil;EDILHA</p>' }]
                });
                assert.match(upper, /Água Órgão/, 'Entidades maiúsculas preservam a caixa');
                assert.match(upper, /ÁGUA É ÇEDILHA/, 'Caixa preservada também em maiúsculas no corpo');
                assert.doesNotMatch(upper, /&Aacute;|&ccedil;|&atilde;/, 'Nenhuma entidade sobra no texto');

                const lower = renderFeatureBand({
                  settings: { articleAlias: 'b' },
                  article: null,
                  articles: [{ Id: 28, Title: '&aacute;gua', Alias: 'b', fulltext: '<p>&ccedil;edilha e &atilde;o</p>' }]
                });
                assert.match(lower, /água/, 'Entidades minúsculas continuam funcionando');
                assert.match(lower, /çedilha e ão/);

                // Entidades numéricas válidas (decimal e hexadecimal) e inválidas.
                const numeric = renderFeatureBand({
                  settings: { articleAlias: 'c' },
                  article: null,
                  articles: [{ Id: 29, Title: 'caf&#233;', Alias: 'c', fulltext: '<p>caf&#xE9; &#193;gua</p>' }]
                });
                assert.match(numeric, /café/);
                assert.match(numeric, /café Água/);
                assert.doesNotMatch(numeric, /&#/, 'Nenhuma entidade numérica válida sobra');

                const invalid = renderFeatureBand({
                  settings: { articleAlias: 'd' },
                  article: null,
                  articles: [{ Id: 30, Title: 'x&#99999999;y', Alias: 'd', fulltext: '<p>&#55296; e &#0; e &naoexiste;</p>' }]
                });
                assert.match(invalid, /x&#99999999;y|99999999/, 'Ponto de código fora do Unicode mantém o texto original');
                assert.doesNotMatch(invalid, /<script>/, 'A decodificação nunca reintroduz markup executável');
      }
      /*
       * FAIXA-01 (30/11/2026): imagem e texto SEMPRE na mesma altura.
       * Parâmetros numéricos limitados (contrato do `marginOf` da Missão:
       * ausente/vazio/inválido usa o default, valor válido vira inteiro
       * preso à faixa), dois modos de ajuste e custom properties inline na
       * raiz — o mesmo canal da Exceção de Instância do validador.
       */
      async function runFaixa01ParamTests() {
        const manifestFile = JSON.parse(await readFile(new URL('./manifest.original.json', import.meta.url), 'utf8'));

        // Defaults plenos: sem nenhum parâmetro novo, geometria igual à aprovada.
        const defaults = renderFeatureBand({ settings: { title: 'T', body: 'B', image: REAL_IMAGE } });
        assert.match(defaults, /<section class="camap-v3-feature-band" style="--camap-v3-band-image-width:50fr;--camap-v3-band-text-width:50fr;--camap-v3-band-margin-top:72px;--camap-v3-band-margin-right:72px;--camap-v3-band-margin-bottom:72px;--camap-v3-band-margin-left:72px;--camap-v3-band-gap:72px;--camap-v3-band-min-height:0px;--camap-v3-band-image-fit:cover">/,
          'defaults completos: 50%, margens 72, gap 72, minHeight 0, cover');

        // O modo só-texto recebe a MESMA geometria configurável.
        const textOnlyGeo = renderFeatureBand({ settings: { title: 'T', body: 'B', imageWidth: 30, marginTop: 10, gap: 20 } });
        assert.match(textOnlyGeo, /camap-v3-feature-band--text-only" style="--camap-v3-band-image-width:30fr;--camap-v3-band-text-width:70fr;--camap-v3-band-margin-top:10px/,
          'text-only também carrega as custom properties');

        // Revisão FAIXA-01: só imagem (sem rótulo, título, texto nem ação) ganha `--image-only`,
        // que devolve a imagem ao fluxo; com qualquer texto, a altura continua sendo a do texto.
        const imageOnly = renderFeatureBand({ settings: { image: REAL_IMAGE, imageAlt: 'x' } });
        assert.match(imageOnly, /^<section class="camap-v3-feature-band camap-v3-feature-band--image-only"/, 'só imagem: modifier --image-only');
        assert.doesNotMatch(renderFeatureBand({ settings: { title: 'T', image: REAL_IMAGE } }), /--image-only/, 'com título: sem --image-only');
        assert.doesNotMatch(renderFeatureBand({ settings: { eyebrow: 'E', image: REAL_IMAGE } }), /--image-only/, 'só com rótulo: sem --image-only');
        const imageOnlyCss = (await readFile(new URL('../../../../src/media/mod_feature_band/css/feature-band.css', import.meta.url), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '');
        assert.match(imageOnlyCss, /\.camap-v3-feature-band--image-only \.camap-v3-feature-band__image\{\s*position:static;\s*height:auto\s*\}/, 'só imagem: imagem no fluxo, altura natural');
        assert.ok(imageOnlyCss.indexOf('.camap-v3-feature-band--image-only .camap-v3-feature-band__image{') > imageOnlyCss.indexOf('.camap-v3-feature-band .camap-v3-feature-band__image{'), 'o modifier vem depois da regra base de mesma especificidade');

        // imageWidth: 20-80 com default 50; fora da faixa é preso, inválido volta ao default.
        const widthAt = (value) => (renderFeatureBand({ settings: { title: 'T', image: REAL_IMAGE, imageWidth: value } })
          .match(/--camap-v3-band-image-width:(\d+)fr/) ?? [])[1];
        assert.equal(widthAt(20), '20', 'imageWidth aceita o piso 20');
        assert.equal(widthAt(80), '80', 'imageWidth aceita o teto 80');
        assert.equal(widthAt(10), '20', 'imageWidth abaixo do piso é preso a 20');
        assert.equal(widthAt(95), '80', 'imageWidth acima do teto é preso a 80');
        assert.equal(widthAt(50.7), '51', 'imageWidth quebra para inteiro (round)');
        assert.equal(widthAt('abc'), '50', 'imageWidth inválido usa o default');
        assert.equal(widthAt('  '), '50', 'imageWidth vazio usa o default');
        assert.equal(widthAt(undefined), '50', 'imageWidth ausente usa o default');
        assert.equal(widthAt(null), '50', 'imageWidth nulo usa o default');

        // Margens e gap: 0-600 com default 72; fora é preso, inválido volta ao default.
        const spacing = (overrides) => renderFeatureBand({ settings: { title: 'T', image: REAL_IMAGE, ...overrides } })
          .match(/style="([^"]*)"/)[1];
        assert.match(spacing({ marginTop: 0 }), /--camap-v3-band-margin-top:0px/, 'marginTop aceita 0');
        assert.match(spacing({ marginRight: 600 }), /--camap-v3-band-margin-right:600px/, 'marginRight aceita o teto 600');
        assert.match(spacing({ marginBottom: -40 }), /--camap-v3-band-margin-bottom:0px/, 'marginBottom negativo é preso a 0');
        assert.match(spacing({ marginLeft: 999 }), /--camap-v3-band-margin-left:600px/, 'marginLeft acima do teto é preso a 600');
        assert.match(spacing({ gap: 33.9 }), /--camap-v3-band-gap:34px/, 'gap quebra para inteiro (round)');
        assert.match(spacing({ gap: 'x' }), /--camap-v3-band-gap:72px/, 'gap inválido usa o default');
        assert.match(spacing({ marginRight: '' }), /--camap-v3-band-margin-right:72px/, 'marginRight vazio usa o default');

        // minHeight: 0-2000 com default 0 (= altura do texto).
        assert.match(spacing({ minHeight: 2000 }), /--camap-v3-band-min-height:2000px/, 'minHeight aceita o teto 2000');
        assert.match(spacing({ minHeight: 3000 }), /--camap-v3-band-min-height:2000px/, 'minHeight acima do teto é preso a 2000');
        assert.match(spacing({ minHeight: -1 }), /--camap-v3-band-min-height:0px/, 'minHeight negativo é preso a 0');
        assert.match(spacing({ minHeight: 'abc' }), /--camap-v3-band-min-height:0px/, 'minHeight inválido usa o default');

        // Modos de ajuste: cover (default) e contain; grafia fora da lista cai no cover.
        const fitOf = (value) => (renderFeatureBand({ settings: { title: 'T', image: REAL_IMAGE, imageFit: value } })
          .match(/--camap-v3-band-image-fit:(cover|contain)/) ?? [])[1];
        assert.equal(fitOf(undefined), 'cover', 'imageFit ausente usa o default cover');
        assert.equal(fitOf('cover'), 'cover', 'imageFit cover explícito');
        assert.equal(fitOf('contain'), 'contain', 'imageFit contain mostra a imagem inteira');
        assert.equal(fitOf('CONTAIN'), 'cover', 'imageFit fora da lista (case errado) cai no cover');
        assert.equal(fitOf('fill'), 'cover', 'imageFit fora da lista cai no cover');
        const containMarkup = renderFeatureBand({ settings: { title: 'T', image: REAL_IMAGE, imageFit: 'contain' } });
        assert.match(containMarkup, /class="camap-v3-feature-band camap-v3-feature-band--contain"/, 'modo contain marca a raiz');
        const coverMarkup = renderFeatureBand({ settings: { title: 'T', image: REAL_IMAGE, imageFit: 'cover' } });
        assert.doesNotMatch(coverMarkup, /--contain/, 'modo cover não marca a raiz');

        // O style inline nunca quebra o atributo nem injeta markup.
        const malformed = renderFeatureBand({ settings: { title: 'T', image: REAL_IMAGE, imageWidth: '50"><script>' } });
        assert.doesNotMatch(malformed, /<script>/, 'parâmetro numérico nunca quebra o style');

        // Contrato: defaults iguais aos aprovados e chaves novas no schema E no manifest.
        assert.equal(featureBandModule.settings.imageWidth, 50);
        assert.equal(featureBandModule.settings.imageFit, 'cover');
        assert.equal(featureBandModule.settings.gap, 72);
        assert.equal(featureBandModule.settings.minHeight, 0);
        assert.equal(featureBandModule.settings.marginTop, 72);
        assert.equal(featureBandModule.settings.marginRight, 72);
        assert.equal(featureBandModule.settings.marginBottom, 72);
        assert.equal(featureBandModule.settings.marginLeft, 72);
        const schemaNames = featureBandModule.settingsSchema.map((param) => param.name);
        for (const name of ['imageWidth', 'imageFit', 'marginTop', 'marginRight', 'marginBottom', 'marginLeft', 'gap', 'minHeight']) {
          assert.ok(schemaNames.includes(name), `schema declara ${name}`);
          assert.ok(manifestFile.params.some((param) => param.name === name), `manifest declara ${name}`);
        }
        assert.equal(manifestFile.params.find((param) => param.name === 'imageWidth').default, 50);
        assert.equal(manifestFile.params.find((param) => param.name === 'imageFit').default, 'cover');
        assert.deepEqual(manifestFile.params.find((param) => param.name === 'imageFit').options,
          [{ value: 'cover', label: 'Preencher o bloco (pode cortar as bordas)' }, { value: 'contain', label: 'Mostrar a imagem inteira (sem cortar)' }]);
      }

      /* A instância 17 REAL com os dados fornecidos na ordem: sem os parâmetros
       * novos, o painel "Atualizar" mantém a faixa funcional e a geometria
       * aprovada (defaults), com a imagem na altura do texto. */
      async function runFaixa01ProdTests() {
        const PROD = {
          eyebrow: 'Institucional',
          title: 'Quem somos?',
          articleAlias: 'quem-somos',
          image: '/teams/camap-agp/SiteAssets/minijoomla/uploads/img-1795989056291-1.png',
          imageAlt: 'Estrutura da CAMAP-AGP',
          actionLabel: 'Conheça o nosso time',
          articleUrl: '#/article/nosso-time',
          body: '',
          actionIcon: '→'
        };
        const html = renderFeatureBand({ settings: PROD });
        assert.match(html, /^<section class="camap-v3-feature-band" style="/, 'instância 17: raiz duas colunas + geometria');
        assert.match(html, /--camap-v3-band-image-width:50fr;--camap-v3-band-text-width:50fr;--camap-v3-band-margin-top:72px;--camap-v3-band-margin-right:72px;--camap-v3-band-margin-bottom:72px;--camap-v3-band-margin-left:72px;--camap-v3-band-gap:72px;--camap-v3-band-min-height:0px;--camap-v3-band-image-fit:cover"/, 'instância 17: defaults plenos da FAIXA-01');
        assert.match(html, /<img class="camap-v3-feature-band__image" src="\/teams\/camap-agp\/SiteAssets\/minijoomla\/uploads\/img-1795989056291-1\.png" alt="Estrutura da CAMAP-AGP"/);
        assert.match(html, /<a class="camap-v3-feature-band__link" href="#\/article\/nosso-time">Conheça o nosso time<span class="camap-v3-feature-band__icon" aria-hidden="true">→<\/span><\/a>/);
        // Parâmetros legados intocados: a instância atual funciona como hoje.
        assert.match(html, /<span class="camap-v3-feature-band__eyebrow">Institucional<\/span>/);
        assert.match(html, /<h2 class="camap-v3-feature-band__heading">Quem somos\?<\/h2>/);
        // E o painel pode afinar a MESMA instância sem migrar nada.
        const tuned = renderFeatureBand({ settings: { ...PROD, imageWidth: 40, imageFit: 'contain', gap: 48, minHeight: 320, marginBottom: 40 } });
        assert.match(tuned, /--camap-v3-band-image-width:40fr;--camap-v3-band-text-width:60fr;[^"]*--camap-v3-band-gap:48px;--camap-v3-band-min-height:320px;--camap-v3-band-image-fit:contain"/, 'instância afinada usa os parâmetros novos');
        assert.match(tuned, /camap-v3-feature-band--contain/, 'modo contain marcado na raiz real');
      }
