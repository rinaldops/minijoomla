/*
 * Módulo `camap-v3-feature-band` — faixa de apresentação em duas colunas.
 *
 * Composição pedida pelo Coordenador a partir da leitura óptica da referência
 * PNG-01: **imagem à esquerda, texto à direita**, antes da seção Gerências.
 *
 * O que este módulo NÃO faz, por decisão de escopo:
 * - não inventa imagem. O `src` sai exclusivamente de `settings.image`, que o
 *   editor aponta para um arquivo real já publicado em
 *   `SiteAssets/minijoomla/uploads`. Sem imagem configurada, o módulo renderiza
 *   apenas a coluna de texto — nunca um retângulo quebrado nem uma foto de
 *   exemplo;
 * - não inventa texto. Título e corpo saem de `settings.title`/`settings.body`
 *   ou, quando o editor prefere manter o conteúdo em Artigos (o fluxo que o
 *   usuário pediu em 14/11/2026), do artigo real indicado por
  *   `settings.articleAlias`.
  *
  * **Como `articleAlias` é resolvido (corrigido em 20/11/2026):** o host entrega
  * `context.article` = artigo da ROTA ATUAL (`moduleContext.article =
  * pendingArticle`, `MINIJOOMLA/src/libraries/minijoomla/index.js`), que é `null`
  * na Home. Depender dele deixava a faixa sem conteúdo na página inicial. O
  * módulo procura então o alias pedido, por igualdade exata e case-insensitive,
  * entre os artigos publicados de `context.articles` — a primeira página real
  * que o host também fornece (até 50 itens). Se o alias não está nessa página,
  * o módulo não substitui por outro artigo e não monta uma faixa vazia; quando
  * há título/corpo/imagem próprios, o link continua apontando para o alias real.
 * - não conhece GUID de lista nem faz fetch próprio, igual aos demais módulos
 *   do pacote.
 *
 * FAIXA-01 (30/11/2026): a imagem nunca mais governa a altura da faixa — o
 * bloco de texto define a altura e a imagem preenche exatamente essa altura
 * (grade com a coluna da imagem em largura parametrizada e a de texto em
 * `minmax(0,1fr)`, a mídia esticada de `0` a `100%`).
 * Largura da imagem (% da área interna, 20–80, default 50), as quatro margens
 * + o espaço entre os blocos (px 0–600, default 72), altura mínima opcional
 * (px 0–2000, default 0 = altura do texto) e o modo de ajuste da imagem
 * (`cover` = preencher cortando as bordas, default; `contain` = imagem inteira
 * sem cortar) viram custom properties inline na raiz, no mesmo padrão do
 * `marginOf` da Missão e do `--camap-v3-cards-margin` dos category-cards.
 * Só ACRÉSCIMOS de parâmetros: os já existentes permanecem intocados para o
 * "Atualizar" do painel aceitar a evolução sem migração.
 *
 * Sem QUALQUER conteúdo (nem texto configurado, nem artigo resolvido) o módulo
 * sai da composição por inteiro: estado vazio honesto, sem moldura vazia.
 */

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[character]));
}

const BLOCKED_URL = /^(?:javascript|data|vbscript|file):/i;

/* Mesma implementação forte de `security/sanitize.js`, `camap-v3-hero` e
 * `camap-v3-category-cards`: parseia com `new URL`, exige protocolo da
 * allowlist, recusa userinfo e barra invertida (que o browser normaliza para
 * `/` e usa para escapar da origem) e devolve `'#'` — nunca `''`. */
function safeUrl(value = '') {
  const url = String(value ?? '').trim();
  let parsed;
  try { parsed = new URL(url, 'https://minijoomla.invalid'); } catch { return '#'; }
  const protocol = parsed.protocol.toLowerCase();
  if (!url || BLOCKED_URL.test(url) || /[\u0000-\u0020\u007f]/.test(url) || parsed.username || parsed.password || url.startsWith('//') || url.includes('\\') || (!['http:', 'https:', 'mailto:'].includes(protocol) && !url.startsWith('/') && !url.startsWith('#'))) return '#';
  return escapeHtml(url);
}

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú',
  atilde: 'ã', otilde: 'õ', ccedil: 'ç', acirc: 'â', ecirc: 'ê',
  ocirc: 'ô',   agrave: 'à', ordm: 'º', ordf: 'ª',
    Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú',
    Atilde: 'Ã', Otilde: 'Õ', Ccedil: 'Ç', Acirc: 'Â', Ecirc: 'Ê', Ocirc: 'Ô', Agrave: 'À'
};

  /* Decodifica entidades HTML conhecidas. A busca é CASE-EXATA (`&Aacute;` é
   * `Á`, não `á`): normalizar para minúsculas trocava maiúsculas acentuadas por
   * minúsculas. Pontos de código fora do Unicode válido (ou surrogates) mantêm o
   * texto original em vez de lançar `RangeError`. Nada aqui reintroduz markup:
   * o resultado passa por `escapeHtml` antes de virar HTML. */
function decodeEntities(value = '') {
    const decodeCodePoint = (match, digits, radix) => {
      const code = Number.parseInt(digits, radix);
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
        ? String.fromCodePoint(code) : match;
    };
    return String(value ?? '')
      .replace(/&([a-zA-Z]+);/g, (match, name) => NAMED_ENTITIES[name] ?? match)
      .replace(/&#(\d+);/g, (match, digits) => decodeCodePoint(match, digits, 10))
      .replace(/&#[xX]([0-9a-fA-F]+);/g, (match, digits) => decodeCodePoint(match, digits, 16));
}

/* Título em texto puro. Os títulos reais do host chegam com entidades
 * (`&Aacute;gua`) e antes iam direto para `escapeHtml`, aparecendo como
 * `&amp;aacute;gua` na página. Decodifica uma vez; o `escapeHtml` do render
 * converte `<`, `>` e `&` em texto seguro — nunca em markup. */
function plainText(value) {
  return decodeEntities(String(value ?? '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/* Primeiro valor de texto NÃO VAZIO entre as chaves dadas.
 * `??` não serve aqui: o host entrega `fulltext: ''` (string vazia, não nula —
 * ver `spmiddle-adapter.js`), e `'' ?? x` devolve `''`. O `??` cortava a
 * corrente e o `introtext` real do artigo nunca era alcançado, deixando a
 * faixa sem corpo. Vazio/espacos em branco contam como ausente. */
function firstText(source, keys) {
  for (const key of keys) {
    const value = source?.[key];
    if (String(value ?? '').trim()) return value;
  }
  return '';
}

/* Parágrafos em texto puro. O `fulltext` real chega como HTML do TinyMCE
 * (acentos como entidades nomeadas — mesmo caso documentado em
 * `camap-v3-category-cards/module.js`), então as entidades são decodificadas
 * ANTES do escape final para não virar mojibake visível. O texto é dividido em
 * parágrafos por bloco de tag ou linha em branco, nunca inserindo HTML cru. */
function paragraphs(html, maxParagraphs = 4) {
  const text = String(html ?? '')
    .replace(/<\/(?:p|div|li|h[1-6])>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, ' ');
  return decodeEntities(text)
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, maxParagraphs);
}

/* O host entrega `context.article` = artigo da ROTA ATUAL
 * (`moduleContext.article = pendingArticle`, `MINIJOOMLA/src/libraries/
 * minijoomla/index.js`), que é `null` na Home. Um módulo que precisa de um
 * artigo específico não pode depender disso: procura o alias pedido em
 * `context.articles` — a primeira página real (até 50 itens) que o host também
 * fornece. A busca é exata, em artigo publicado, e nunca cai para o artigo de
 * outra rota. */
const ARTICLE_PAGE_LIMIT = 50;

/*
 * FAIXA-01 (30/11/2026): a imagem passa a preencher SEMPRE a altura do bloco
 * de texto ao lado, em vez de competir com ele pela altura da faixa. Tudo vira
 * parametro numérico limitado da INSTANCIA — mesmo contrato do `marginOf` da
 * Missão: ausente, vazio ou inválido usa o default; valor válido vira inteiro
 * preso à faixa min–max.
 */
const IMAGE_FITS = new Set(['cover', 'contain']);

const NUMBER_PARAMS = {
  imageWidth: { min: 20, max: 80, default: 50 },
  marginTop: { min: 0, max: 600, default: 72 },
  marginRight: { min: 0, max: 600, default: 72 },
  marginBottom: { min: 0, max: 600, default: 72 },
  marginLeft: { min: 0, max: 600, default: 72 },
  gap: { min: 0, max: 600, default: 72 },
  minHeight: { min: 0, max: 2000, default: 0 }
};

function numberOf(settings, name) {
  const spec = NUMBER_PARAMS[name];
  const raw = settings[name];
  if (raw === undefined || raw === null) return spec.default;
  const trimmed = String(raw).trim();
  if (!trimmed) return spec.default;
  const value = Number(trimmed);
  if (!Number.isFinite(value)) return spec.default;
  return Math.min(spec.max, Math.max(spec.min, Math.round(value)));
}

function imageFitOf(settings) {
  return IMAGE_FITS.has(settings.imageFit) ? settings.imageFit : 'cover';
}

/* O host já filtra por publicação em `allArticles` antes de montar
 * `context.articles`, e `mapArticle` expõe o resultado como a propriedade
 * booleana `published` (nunca `state`) — o mapeamento interno usa `state`,
 * mas o objeto de domínio publicado não o carrega. A lista aqui é portanto
 * uma defesa em profundidade: quando `published` vier presente e for falso o
 * artigo não serve; quando a propriedade estiver ausente (registro legado)
 * aceitamos, e quando vier `state` cru aplicamos a mesma allowlist do host
 * (`published()` em `infrastructure/spmiddle-adapter.js`). */
function isPublishedArticle(item) {
  if (item.published === false || item.published === 0 || item.published === '0') return false;
  if (item.published === true || item.published === 1 || item.published === '1') return true;
  const state = item.state ?? item.State;
  if (state === undefined || state === null || state === '') return true;
  return state === 1 || state === '1' || state === true
    || state === 'Published' || state === 'published'
    || state === 'Publicado' || state === 'publicado';
}

function publishedArticles(context) {
  const list = Array.isArray(context.articles) ? context.articles : [];
  return list.filter((item) => item && typeof item === 'object' && isPublishedArticle(item));
}

function findByAlias(context, alias) {
  const wanted = String(alias ?? '').trim();
  if (!wanted) return null;
  const norm = (value) => String(value ?? '').trim().toLowerCase();
  const target = norm(wanted);
  return publishedArticles(context).find((item) => norm(item.alias ?? item.Alias) === target) ?? null;
}

function resolveContent(settings, article, context) {
  const configuredAlias = String(settings.articleAlias ?? '').trim();
  // Alias configurado manda: procura esse artigo na página real do contexto.
  // Só quando não há alias configurado o artigo da rota atual serve de fonte.
  const source = configuredAlias
    ? (findByAlias(context, configuredAlias) ?? {})
    : (article && typeof article === 'object' ? article : {});
  const aliasFound = configuredAlias ? Object.keys(source).length > 0 : true;
  const title = plainText(settings.title) || plainText(source.title ?? source.Title ?? '');
  const body = String(settings.body ?? '').trim()
    ? paragraphs(settings.body)
    : paragraphs(firstText(source, ['fulltext', 'Fulltext', 'introtext', 'Introtext']));
  const rawAlias = source.alias ?? source.Alias ?? '';
  // Link: URL configurada > alias do artigo resolvido > alias configurado
  // (mesmo sem o artigo na página, o link real continua sendo o do alias).
  const linkAlias = rawAlias || configuredAlias;
    // `actionUrl` é o nome usado por instâncias gravadas pelo painel antes de o
    // esquema declarar `articleUrl`; aceitamos os dois para que uma chave
    // divergente nunca caia silenciosamente no link do alias.
    const configuredUrl = safeUrl(settings.articleUrl ?? settings.actionUrl);
    const rawImage = safeUrl(settings.image);
  return {
      title, body, aliasFound,
      // `safeUrl` devolve `'#'` para entrada inválida: aqui isso significa
      // "sem imagem", nunca um `<img src="#">` quebrado.
      image: rawImage === '#' ? '' : rawImage,
      imageAlt: String(settings.imageAlt ?? '').trim(),
      href: (configuredUrl !== '#' ? configuredUrl : '') || (linkAlias ? `#/article/${encodeURIComponent(linkAlias)}` : '')
  };
}

export function renderFeatureBand({ settings = {}, article = null, articles = [], articleLink } = {}) {
  const content = resolveContent(settings, article, { articles });
    // Estado vazio honesto: se o alias configurado não está na página real de
    // artigos (o host só entrega até 50) e não há título/corpo/imagem próprios,
    // a faixa sai da composição em vez de publicar moldura vazia.
    if (settings.articleAlias && !content.aliasFound && !String(settings.title ?? '').trim() && !String(settings.body ?? '').trim() && !content.image) return '';
  if (!content.title && !content.body.length && !content.image) return '';

  const mediaMarkup = content.image
    ? `<figure class="camap-v3-feature-band__media"><img class="camap-v3-feature-band__image" src="${content.image}" alt="${escapeHtml(content.imageAlt)}" loading="lazy" decoding="async"></figure>`
    : '';
  /* FAIXA-01: os parametros de geometria viram custom properties inline na
   * raiz — o único canal que a Exceção de Instância do validador de tokens
   * aceita (mesmo padrão do `--camap-v3-cards-margin` dos category-cards).
   * Com imagem, a área interna MENOS o espaço entre os blocos é repartida em
   * frações: imageWidth para a imagem e (100 - imageWidth) para o texto, que
   * governa a altura. Assim 50 dá 50/50 de verdade e 30 dá 30/70 (prévia na
   * home real: com porcentagem, o espaço saía só do texto e 50 virava 834/762). */
  const fit = imageFitOf(settings);
  const fitClass = fit === 'contain' ? ' camap-v3-feature-band--contain' : '';
  const width = numberOf(settings, 'imageWidth');
  const top = numberOf(settings, 'marginTop');
  const right = numberOf(settings, 'marginRight');
  const bottom = numberOf(settings, 'marginBottom');
  const left = numberOf(settings, 'marginLeft');
  const gap = numberOf(settings, 'gap');
  const minHeight = numberOf(settings, 'minHeight');
  const styleAttr = ` style="--camap-v3-band-image-width:${width}fr;--camap-v3-band-text-width:${100 - width}fr;--camap-v3-band-margin-top:${top}px;--camap-v3-band-margin-right:${right}px;--camap-v3-band-margin-bottom:${bottom}px;--camap-v3-band-margin-left:${left}px;--camap-v3-band-gap:${gap}px;--camap-v3-band-min-height:${minHeight}px;--camap-v3-band-image-fit:${fit}"`;
  const eyebrow = settings.eyebrow
    ? `<span class="camap-v3-feature-band__eyebrow">${escapeHtml(settings.eyebrow)}</span>`
    : '';
  const heading = content.title ? `<h2 class="camap-v3-feature-band__heading">${escapeHtml(content.title)}</h2>` : '';
  const bodyMarkup = content.body.map((line) => `<p class="camap-v3-feature-band__text">${escapeHtml(line)}</p>`).join('');
  const actionLabel = String(settings.actionLabel ?? '').trim();
  const actionIcon = String(settings.actionIcon ?? '→').trim();
  const actionIconMarkup = content.href && actionLabel && actionIcon
    ? `<span class="camap-v3-feature-band__icon" aria-hidden="true">${escapeHtml(actionIcon)}</span>`
    : '';
  const action = content.href && actionLabel
    ? `<p class="camap-v3-feature-band__action"><a class="camap-v3-feature-band__link" href="${content.href}">${escapeHtml(actionLabel)}${actionIconMarkup}</a></p>`
    : '';
  // A coluna de mídia só entra quando existe imagem real; assim o texto ocupa a
  // largura toda em vez de deixar um vão vazio ao lado.
  // Revisão FAIXA-01: só imagem, sem nenhum texto, não tem quem dê a altura da
  // linha à imagem fora do fluxo; o modifier `--image-only` a devolve ao fluxo.
  const hasText = Boolean(eyebrow || heading || bodyMarkup || action);
  const imageOnlyClass = content.image && !hasText ? ' camap-v3-feature-band--image-only' : '';
  const rootClass = content.image
    ? `camap-v3-feature-band${fitClass}${imageOnlyClass}`
    : 'camap-v3-feature-band camap-v3-feature-band--text-only';
  return `<section class="${rootClass}"${styleAttr}>${mediaMarkup}<div class="camap-v3-feature-band__content">${eyebrow}${heading}${bodyMarkup}${action}</div></section>`;
}

export const featureBandModule = {
  name: 'mod_feature_band',
  settings: {
    eyebrow: '',
    title: '',
    body: '',
    articleAlias: '',
    articleUrl: '',
    image: '',
    imageAlt: '',
    actionLabel: '',
    actionIcon: '→',
    imageWidth: 50,
    imageFit: 'cover',
    marginTop: 72,
    marginRight: 72,
    marginBottom: 72,
    marginLeft: 72,
    gap: 72,
    minHeight: 0
  },
  settingsSchema: [
    { name: 'eyebrow', type: 'text', label: 'Linha superior (rótulo pequeno)' },
    { name: 'title', type: 'text', label: 'Título (vazio usa o título do artigo)' },
    { name: 'body', type: 'textarea', label: 'Texto (vazio usa o conteúdo do artigo)' },
    { name: 'articleAlias', type: 'text', label: 'Alias do artigo real que fornece título, texto e link' },
    { name: 'articleUrl', type: 'text', label: 'URL do link (opcional, sobrepõe o alias; aceita também a grafia antiga "actionUrl")' },
    { name: 'image', type: 'text', label: 'URL da imagem real (ex.: /teams/camap-agp/SiteAssets/minijoomla/uploads/arquivo.png)' },
    { name: 'imageAlt', type: 'text', label: 'Texto alternativo da imagem' },
    { name: 'actionLabel', type: 'text', label: 'Rótulo do botão de ação (vazio oculta o botão)' },
    { name: 'actionIcon', type: 'text', label: 'Ícone do link (opcional, vazio oculta o ícone)' },
    { name: 'imageWidth', type: 'number', label: 'Largura da imagem (% da área interna, 20 a 80)', min: 20, max: 80, default: 50 },
    { name: 'imageFit', type: 'select', label: 'Ajuste da imagem', default: 'cover', options: [
      { value: 'cover', label: 'Preencher o bloco (pode cortar as bordas)' },
      { value: 'contain', label: 'Mostrar a imagem inteira (sem cortar)' }
    ] },
    { name: 'marginTop', type: 'number', label: 'Espaço interno superior (px)', min: 0, max: 600, default: 72 },
    { name: 'marginRight', type: 'number', label: 'Espaço interno direito (px)', min: 0, max: 600, default: 72 },
    { name: 'marginBottom', type: 'number', label: 'Espaço interno inferior (px)', min: 0, max: 600, default: 72 },
    { name: 'marginLeft', type: 'number', label: 'Espaço interno esquerdo (px)', min: 0, max: 600, default: 72 },
    { name: 'gap', type: 'number', label: 'Espaço entre a imagem e o texto (px)', min: 0, max: 600, default: 72 },
    { name: 'minHeight', type: 'number', label: 'Altura mínima da faixa (px, 0 = altura do texto)', min: 0, max: 2000, default: 0 }
  ],
  render(context = {}) {
      const { settings = {}, article = null, articles = [] } = context;
      return renderFeatureBand({ settings, article, articles });
  }
};

export default featureBandModule;