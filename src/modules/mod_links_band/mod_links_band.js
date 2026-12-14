/*
 * Módulo `camap-v3-links-band` — seção de links úteis da Home.
 *
 * Origem dos dados: `context.articles`, que o host entrega resolvido
 * (`moduleContext.articles = withCategoryAlias((await adapter.listArticles(
 * { pageSize: 50 })).items` — MINIJOOMLA src/libraries/minijoomla/index.js).
 * Cada item da lista é um ARTIGO REAL publicado da categoria configurada
 * (`categoryAlias`): o rótulo é o título do artigo e o destino é a rota real
 * do artigo (`#/article/<alias>`). Nada é inventado, não há exemplo fictício
 * nem cópia estática das listas do SharePoint.
 *
 * URL externa do próprio conteúdo: quando o editor escreve o artigo de link
 * com exatamente UMA URL no corpo (fulltext/introtext como texto puro ou âncora
 * simples), essa URL é usada como destino do item — mas só depois de passar
 * pela MESMA sanitização forte dos demais módulos (`safeUrl`, abaixo). Se o
 * artigo não declara URL alguma, ou declara mais de uma, ou a URL é inválida/
 * insegura, o item continua existindo apontando para a ROTA REAL do artigo —
 * nunca se fabrica um destino.
 *
 * Estado vazio honesto: sem nenhum artigo publicado na categoria configurada,
 * a seção inteira sai da composição — sem moldura vazia, sem placeholders.
 *
 * LIMITAÇÃO DOCUMENTADA (contrato do host): `context.articles` contém somente
 * a PRIMEIRA página de artigos (até 50 itens) de todo o site, já filtrada por
 * publicação pelo host e enriquecida com `categoryAlias`. A filtragem por
 * categoria aqui é uma defesa em profundidade sobre essa página. Se a categoria
 * `links` tiver mais artigos publicados do que cabem nos 50 primeiros do site,
 * os excedentes não aparecem — a paginação por categoria (adapter.listArticles
 * {category}) não é entregue ao módulo. Para a categoria `links` atual (2
 * artigos, ambos na lixeira) isso não é atingido; o limite aplica-se a sites
 * com muitos artigos publicados.
 *
 * Acessibilidade/semântica: a marcação usa `<section>` + `<h2>` + `<ul>`/`<li>`
 * com `<a>` — lista de navegação real, navegável por teclado. Desde a LINKS-01
 * cada `<a>` termina em `span.__label` (o rótulo) e, quando configurado, no
 * `span.__icon` decorativo (`actionIcon`, `aria-hidden`, igual ao category-cards).
 * O estilo e o comportamento responsivo vivem no CSS PRÓPRIO da extensão
 * (`media/css/links-band.css`), injetado pelo mapa `moduleStyles` do host.
 *
 * Como todo módulo do pacote, re-declara `escapeHtml`/`safeUrl` localmente de
 * propósito: um módulo é carregado isolado e não importa helpers de
  * `../../index.js`. O CSS próprio desta extensão vive no pacote, em
  * `media/css/links-band.css`, e é declarado pelo descritor do pacote
  * (`manifest.derived.json`), que é o único caminho aceito para um módulo
  * declarar CSS — `extension-manifest.js` descarta `styles` de módulos no
  * manifesto declarativo (só templates o aceitam).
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

/* Mesma implementação forte dos demais módulos do pacote: parseia com
 * `new URL`, exige protocolo da allowlist, recusa userinfo e barra invertida
 * (que o browser normaliza para `/` e usa para escapar da origem) e devolve
 * `'#'` — nunca `''`. */
function safeUrl(value = '') {
  const url = String(value ?? '').trim();
  let parsed;
  try { parsed = new URL(url, 'https://minijoomla.invalid'); } catch { return '#'; }
  const protocol = parsed.protocol.toLowerCase();
  if (!url || BLOCKED_URL.test(url) || /[\u0000-\u0020\u007f]/.test(url) || parsed.username || parsed.password || url.startsWith('//') || url.includes('\\') || (!['http:', 'https:', 'mailto:'].includes(protocol) && !url.startsWith('/') && !url.startsWith('#'))) return '#';
  return escapeHtml(url);
}

const MAX_ITEMS = 24; // 17 links reais do usuario (28/11/2026) + folga
const DEFAULT_LIMIT = 6;

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú',
  atilde: 'ã', otilde: 'õ', ccedil: 'ç', acirc: 'â', ecirc: 'ê',
  ocirc: 'ô', agrave: 'à', ordm: 'º', ordf: 'ª',
  /* Pares maiúscula/minúscula: a busca em decodeEntities é exata
   * (case-sensitive), então as grafias maiúsculas precisam das próprias
   * entradas — &Aacute; é Á, não á. */
  Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú',
  Atilde: 'Ã', Otilde: 'Õ', Ccedil: 'Ç', Acirc: 'Â', Ecirc: 'Ê',
  Ocirc: 'Ô', Agrave: 'À', OrdM: 'º', Ordf: 'ª'
};

function decodeEntities(value = '') {
  return String(value).replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, entity) => {
    if (entity[0] === '#') {
      const code = entity[1] === 'x' || entity[1] === 'X'
        ? Number.parseInt(entity.slice(2), 16)
        : Number.parseInt(entity.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return match;
      try { return String.fromCodePoint(code); } catch { return match; }
    }
    /* Entidades nomeadas são case-sensitive em HTML: &Aacute; e &aacute; são
     * caracteres DIFERENTES (Á vs á). Normalizar por toLowerCase() rebaixaria
     * maiúsculas acentuadas — o mesmo defeito já corrigido em category-cards.
     * A tabela cobre os pares maiúscula/minúscula (NAMED_ENTITIES). */
    const named = NAMED_ENTITIES[entity];
    return named === undefined ? match : named;
  });
}

/* O host já filtra por publicação em `allArticles` e o objeto de domínio
 * carrega a propriedade booleana `published` (a allowlist de `state` cru é
 * defesa em profundidade, igual ao `camap-v3-feature-band`). */
function isPublishedArticle(item) {
  if (!item || typeof item !== 'object') return false;
  if (item.trashed === true || item.Trashed === true) return false;
  if (item.published === false || item.published === 0 || item.published === '0') return false;
  if (item.published === true || item.published === 1 || item.published === '1') {
    const state = item.state ?? item.State;
    return state !== 'Draft' && state !== 'Trashed' && state !== 'Archived';
  }
  const state = item.state ?? item.State;
  if (state === undefined || state === null || state === '') return true;
  return state === 1 || state === '1' || state === true
    || state === 'Published' || state === 'published'
    || state === 'Publicado' || state === 'publicado';
}

function parseLimit(value) {
  const limit = Number.parseInt(String(value ?? '').trim(), 10);
  if (!Number.isFinite(limit) || limit < 1) return DEFAULT_LIMIT;
  return Math.min(limit, MAX_ITEMS);
}

/* LINKS-01: mesma regra do `camap-v3-category-cards` (CARDS-01) e do
 * `camap-v3-feature-band` (MISSAO-01): chave AUSENTE (undefined/null) usa o
 * default "↗"; string VAZIA (ou so espacos) esconde o icone — "com o valor
 * vazio, sem o <span>". */
function resolveActionIcon(settings) {
  return String(settings.actionIcon ?? '↗').trim();
}

function matchesCategory(item, alias) {
  const wanted = String(alias ?? '').trim().toLowerCase();
  const value = String(item.categoryAlias ?? item.CategoryAlias ?? item.category ?? '').trim().toLowerCase();
  return wanted !== '' && value === wanted;
}

/* Extrai o texto puro do corpo (entidades decodificadas, sem marcação). */
function plainText(html) {
  return decodeEntities(String(html ?? '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/* Coleta URLs candidatas do CONTEÚDO do artigo como texto puro e como âncoras
 * simples (<a href="...">). Retorna a lista de URLs cruas encontradas — a
 * decisão de usar uma única URL externa é do chamador, e a sanitização é a
 * porta de entrada única (`safeUrl`).
 *
 * Dois detalhes de dados editoriais reais:
 * - `<a href="https://x">https://x</a>` (âncora cujo TEXTO é a própria URL)
 *   produz a MESMA candidata duas vezes (href + texto puro). Candidatas
 *    idênticas, após decodificação de `&amp;` do atributo, são UMA só — não
 *   ambiguidade.
 * - `&amp;` dentro do href é a forma ESCAPADA do `&` real em HTML
 *   (`href="https://x?a=1&amp;b=2"`). Decodificar ANTES de validar evita tanto
 *   a dupla codificação quanto a rejeição indevida de URLs legítimas; a
 *   volta para o HTML acontece uma única vez, no escape final do valor
 *   sanitizado. */
function collectUrls(content) {
  const raw = String(content ?? '');
  const seen = new Set();
  const urls = [];
  const push = (url) => {
    const value = String(url ?? '').trim();
    if (!value) return;
    if (seen.has(value)) return;
    seen.add(value);
    urls.push(value);
  };
  const anchorRe = /<a\s[^>]*href\s*=\s*(['"])(.*?)\1[^>]*>/gi;
  let match;
  while ((match = anchorRe.exec(raw)) !== null) {
    push(decodeEntities(match[2]));
  }
  const textRe = /\bhttps?:\/\/[^\s<>"')]+/gi;
  while ((match = textRe.exec(plainText(raw))) !== null) {
    push(match[0].replace(/[.,;:]+$/, ''));
  }
  return urls;
}

/* O artigo "declara" uma URL externa quando o conteúdo contém UMA única
 * candidata e ela é aceita por `safeUrl`. Só aceitamos http/https/mailto
 * absolutos (a mesma allowlist do `safeUrl` já recusa os demais protocolos e
 * caminhos relativos — caminhos relativos não fazem sentido como destino
 * externo de um "link útil"). */
function declaredExternalUrl(content) {
  const urls = collectUrls(content);
  if (urls.length !== 1) return '';
  const candidate = urls[0];
  if (!/^(?:https?:\/\/|mailto:)/i.test(candidate)) return '';
  const safe = safeUrl(candidate);
  return safe === '#' ? '' : safe;
}

/* Rota real do artigo — o mesmo formato do host e dos demais módulos. */
function articleRoute(alias) {
  const clean = String(alias ?? '').trim();
  if (!clean) return '#';
  return `#/article/${encodeURIComponent(clean)}`;
}

function articleFullText(article) {
  const fulltext = article.fulltext ?? article.Fulltext;
  if (fulltext !== undefined && fulltext !== null && String(fulltext).trim()) return String(fulltext);
  const introtext = article.introtext ?? article.Introtext;
  return introtext === undefined || introtext === null ? '' : String(introtext);
}

function resolveItems(settings, articles) {
  const alias = String(settings.categoryAlias ?? '').trim();
  if (!alias) return [];
  const list = Array.isArray(articles) ? articles : [];
  return list
    .filter((item) => item && typeof item === 'object' && isPublishedArticle(item) && matchesCategory(item, alias))
    .sort((left, right) => {
      const order = (item) => {
        const value = item?.ordering ?? item?.Ordering;
        const number = Number(value);
        return Number.isFinite(number) ? number : Number.MAX_SAFE_INTEGER;
      };
      const leftId = Number(left.id ?? left.Id);
      const rightId = Number(right.id ?? right.Id);
      return order(left) - order(right) || Number(leftId) - Number(rightId);
    })
    .map((article) => {
      const title = String(article.title ?? article.Title ?? '').trim();
      const external = declaredExternalUrl(articleFullText(article));
      return {
        title,
        href: external || safeUrl(articleRoute(article.alias ?? article.Alias ?? '')),
        external: Boolean(external)
      };
    })
    .filter((item) => item.title && item.href !== '#');
}

export function renderLinksBand({ settings = {}, articles = [] } = {}) {
  const eyebrow = String(settings.eyebrow ?? '').trim();
  const heading = String(settings.heading ?? '').trim();
  const actionIcon = resolveActionIcon(settings);
  const items = resolveItems(settings, articles).slice(0, parseLimit(settings.limit));
  // A seção Links faz parte do layout mesmo enquanto a categoria está vazia:
  // a moldura e o título configurados são publicados, com um estado vazio
  // honesto no corpo — nunca itens inventados, nunca exemplo fictício.
  // A única saída da composição é não haver NADA configurado a publicar
  // (sem título e sem itens e sem mensagem possível).
  const eyebrowMarkup = eyebrow ? `<span class="camap-v3-links-band__eyebrow">${escapeHtml(eyebrow)}</span>` : '';
  const headingMarkup = heading ? `<h2 class="camap-v3-links-band__heading">${escapeHtml(heading)}</h2>` : '';
  const headMarkup = `${eyebrowMarkup}${headingMarkup}`;
  if (!items.length) {
    if (!heading && !eyebrow) return '';
    return `<section class="camap-v3-links-band">${headMarkup ? `<div class="camap-v3-links-band__head">${headMarkup}</div>` : ''}<p class="camap-v3-links-band__empty">Nenhum link publicado no momento.</p></section>`;
  }
  const links = items.map((item) => {
    const externalAttr = item.external ? ' target="_blank" rel="noopener noreferrer"' : '';
    /* LINKS-01: o rotulo ganha o wrapper `__label` para nao colar no icone,
     * e o icone decorativo (actionIcon, igual ao category-cards) fecha a
     * linha — vazio (ou so espacos) omite o span inteiro. */
    const iconMarkup = actionIcon ? `<span class="camap-v3-links-band__icon" aria-hidden="true">${escapeHtml(actionIcon)}</span>` : '';
    return `<li class="camap-v3-links-band__item"><a class="camap-v3-links-band__link" href="${item.href}"${externalAttr}><span class="camap-v3-links-band__label">${escapeHtml(decodeEntities(item.title))}</span>${iconMarkup}</a></li>`;
  }).join('');
  return `<section class="camap-v3-links-band">${headMarkup ? `<div class="camap-v3-links-band__head">${headMarkup}</div>` : ''}<ul class="camap-v3-links-band__list">${links}</ul></section>`;
}

export const linksBandModule = {
  name: 'mod_links_band',
  settings: {
    eyebrow: '',
    heading: '',
    categoryAlias: 'links',
    limit: String(DEFAULT_LIMIT),
    actionIcon: '↗'
  },
  settingsSchema: [
    { name: 'eyebrow', type: 'text', label: 'Linha superior (rótulo pequeno)' },
    { name: 'heading', type: 'text', label: 'Título da seção' },
    { name: 'categoryAlias', type: 'text', label: 'Alias da categoria real que fornece os artigos (ex.: links)' },
    { name: 'limit', type: 'text', label: `Quantidade máxima de itens (1 a ${MAX_ITEMS})` },
    { name: 'actionIcon', type: 'text', label: 'Ícone ao fim de cada link (vazio oculta a seta)' }
  ],
  render(context = {}) {
    const { settings = {}, articles = [] } = context;
    return renderLinksBand({ settings, articles });
  }
};

export default linksBandModule;
