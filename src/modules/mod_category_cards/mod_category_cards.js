/*
 * Extensão `Module` — "Cards de categoria" (CAMAP V3).
 *
 * Resolve a dúvida levantada pelo usuário em 14/11/2026: Gerências e
 * Agenda/Avisos usavam instâncias `custom-html` com HTML fixo, exigindo
 * que o editor conhecesse HTML para mudar um texto. Esta extensão
 * substitui isso por artigos reais — exatamente a alternativa sugerida
 * pelo usuário ("um módulo que apresentasse como conteúdo o texto de
 * artigos de uma determinada categoria"). O editor cria/edita artigos
 * pela tela de Artigos do MINIJOOMLA (que já conhece), sem nenhum
 * conhecimento de HTML.
 *
 * CARDS-02 (03/12/2026): o introtext do artigo é exibido INTEGRAL no card,
 * com parágrafos e listas (`summaryBlocks`/`renderSummary` abaixo) — sem
 * corte e sem "…", qualquer que seja o tamanho do texto. O card cresce para
 * caber no texto e a grade alinha as alturas (CSS `grid-auto-rows:1fr`).
 *
 * Dois modos, conforme a forma de conteúdo de cada seção do mockup:
 * - **Modo lista** (`settings.category`, 1 categoria): cada artigo
 *   publicado na categoria é 1 card, ordenados pelos parâmetros
 *   `orderField`/`orderDirection` (CARDS-ORDEM-01, 08/12/2026; padrão
 *   `publishUp` descendente — o comportamento anterior), cortados em
 *   `settings.limit` DEPOIS da ordenação. Útil quando a
 *   quantidade de itens varia (ex. uma lista de notícias).
 * - **Modo vitrine** (`settings.categories`, lista de aliases separados
 *   por vírgula): 1 card por categoria listada, usando o artigo mais
 *   recente publicado nela (categoria sem artigo é omitida, não gera
 *   card vazio). Resolve o caso de Gerências (5 categorias já criadas na
 *   Frente F, cada uma = 1 card) e Agenda/Avisos (categoria "agenda" = 1
 *   card teaser, categoria "avisos" = outro, com destaque visual via
 *   `settings.highlightCategories`).
 * `settings.categories` tem precedência sobre `settings.category` quando
 * ambos estão presentes (nunca os dois modos simultâneos).
 *
 * **Autocontenção deliberada (mesmo padrão do pacote `camap-v3` — ver
 * `../../index.js`):** `escapeHtml`/`safeUrl` duplicados aqui, não
 * importados de `web-devs/MINIJOOMLA/src/`, pelo mesmo motivo (nenhuma
 * garantia de caminho relativo estável entre pacote publicado e
 * MINIJOOMLA publicado).
 *
 * Contrato de módulo: `{ name, settings, settingsSchema, render(context) }`
 * — mesmo shape de `mod_custom`/`mod_articles`. `context.articles` chega
 * populado pelo runtime do MINIJOOMLA (já com `categoryAlias` resolvido).
 */

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[character]));
}

const BLOCKED_URL = /^(?:javascript|data|vbscript|file):/i;

function safeUrl(value = '') {
  const url = String(value ?? '').trim();
  let parsed;
  try { parsed = new URL(url, 'https://minijoomla.invalid'); } catch { return '#'; }
  const protocol = parsed.protocol.toLowerCase();
  if (!url || BLOCKED_URL.test(url) || /[\u0000- \u007f]/.test(url) || parsed.username || parsed.password || url.startsWith('//') || url.includes('\\') || (!['http:', 'https:', 'mailto:'].includes(protocol) && !url.startsWith('/') && !url.startsWith('#'))) return '#';
  return escapeHtml(url);
}

const MAX_ITEMS = 12;
const DEFAULT_LIMIT = 5;

function parseAliasList(value) {
  return String(value ?? '').split(',').map((item) => item.trim()).filter(Boolean);
}

/*
 * `sideMargin` — margem lateral do BLOCO INTEIRO de uma instância.
 *
 * Pedido do usuário (21/11/2026): "um campo de margem esquerda e direita
 * exatamente iguais, por instância". O valor vale para o bloco todo (o módulo
 * é visto como uma coisa só), NUNCA para o espaço entre os cards — `gap` do
 * grid continua intocado e aprovado.
 *
 * Validação estrita (nunca aceitar valor arbitrário no CSS): só passa um
 * número decimal positivo com unidade explícita entre `px`, `rem`, `em` ou `%`.
 * Qualquer outra coisa (vazio, `auto`, `calc()`, `var()`, `;`, `}`, `url(`,
 * unidade desconhecida, valor negativo/zero) resulta em `null`, e o módulo
 * cai no padrão responsivo do CSS. Isso impede injeção de CSS pelo painel
 * sem precisar remover a funcionalidade. O teto de 3 dígitos + limite de
 * unidade evita `999999999px` quebrar o layout.
 */
const SIDE_MARGIN = /^(\d{1,3}(?:\.\d{1,2})?)(px|rem|em|%)$/;
const SIDE_MARGIN_MAX = { px: 240, rem: 15, em: 15, '%': 25 };

function parseSideMargin(value) {
  const raw = String(value ?? '').trim().toLowerCase();
  if (!raw) return null;
  const match = SIDE_MARGIN.exec(raw);
  if (!match) return null;
  const amount = Number.parseFloat(match[1]);
  const unit = match[2];
  if (!Number.isFinite(amount) || amount <= 0 || amount > SIDE_MARGIN_MAX[unit]) return null;
  return `${match[1]}${unit}`;
}

// introtext/fulltext são HTML real (ver nota em com_content/tmpl/article/default.js
// do MINIJOOMLA). CARDS-02 (03/12/2026): o texto do introtext é exibido
// INTEGRAL no card, com parágrafos e listas — sem corte e sem "…". O HTML do
// artigo nunca vai direto para a saída: `summaryBlocks` extrai só o TEXTO e a
// estrutura de blocos, e a renderização recria toda a marcação escapada (ver
// abaixo).
//
// **Correção de causa raiz (17/11/2026):** o TinyMCE do painel administrativo
// (`administrator/components/com_minijoomla/editor.js`) usa a codificação de
// entidades padrão do TinyMCE — acentos gravados como entidades HTML nomeadas
// (`ç` -> `&ccedil;`, `ã` -> `&atilde;`, etc.), não como bytes UTF-8 diretos.
// O texto do card passa por `decodeEntities` (mesma allowlist de acentos do
// português que o decodificador de `security/sanitize.js` do MINIJOOMLA
// trataria como texto real) ANTES do `escapeHtml` final — nunca um
// decodificador genérico (sem risco de reintroduzir `&lt;script&gt;`-style
// markup como HTML real).
const NAMED_ENTITIES = {
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú',
  Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú',
  atilde: 'ã', otilde: 'õ', Atilde: 'Ã', Otilde: 'Õ',
  acirc: 'â', ecirc: 'ê', ocirc: 'ô', Acirc: 'Â', Ecirc: 'Ê', Ocirc: 'Ô',
  agrave: 'à', egrave: 'è', Agrave: 'À', Egrave: 'È',
  ccedil: 'ç', Ccedil: 'Ç', uuml: 'ü', Uuml: 'Ü',
  ordm: 'º', ordf: 'ª', nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'"
};
function decodeEntities(value) {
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

/*
 * Colapsa sequências de espaços (o `\s` do JS já inclui U+00A0; a classe
 * explícita documenta a exigência) num espaço único.
 */
function collapseSpaces(value) {
  return String(value ?? '').replace(/[\s\u00a0]+/g, ' ');
}

/*
 * CARDS-02 (03/12/2026): conversão do introtext em blocos. `summaryBlocks`
 * é uma função PURA que devolve uma lista de blocos:
 *   { type: 'p', lines: ['...', ...] }
 *   { type: 'ul' | 'ol', items: [['...'], ...] }   (cada item = linhas)
 *
 * SCANNER de passagem única, por índice (ordem 06, achados 1-6 do Revisor):
 * nenhuma regex varre de novo um sufixo, o custo é O(n) no tamanho da
 * entrada. Regras:
 * - só é tag quando o `<` vem seguido de `[A-Za-z]`, `/[A-Za-z]`, `!` ou
 *   `?`; `<` solto é TEXTO literal (`3 < 5` fica intacto — o TinyMCE grava
 *   `&lt;`, mas introtexts legados podem ter `<` direto). `>` solto é texto.
 * - `<!--` consome até `-->` ou até o fim da entrada; `<!…>` e `<?…>`
 *   consomem até `>` ou até o fim;
 * - tag lê o nome (letras, dígitos, `-`) e consome até o `>` de fechamento
 *   RESPEITANDO aspas `"`/`'` nos atributos (`title="a>b"` não vaza texto);
 *   tag sem `>` até o fim é descartada até o fim, nada do resto vira texto;
 * - depois de `<script…>`/`<style…>` (rawtext), procura `</script` ou
 *   `</style` com comparação ASCII case-insensitive NA PRÓPRIA FONTE
 *   (sem `toLowerCase()` inteiro: `İ` U+0130 expande e desalinha índices —
 *   R06-2) e só fecha com delimitador válido: `>`, espaço HTML, `/` ou fim
 *   (R06-3: `</scriptx>` NÃO fecha); consome até o `>` do fechamento ou até
 *   o fim; texto interno não é exibido; SEM fechamento, tudo até o fim é
 *   descartado; candidato inválido: a busca continua DEPOIS dele;
 * - `li` fora de lista abre uma lista IMPLÍCITA uma única vez; `</li>` só
 *   fecha o item; aberturas seguintes reusam a mesma lista (R06-1); tag de
 *   BLOCO encerra a implícita e a SALVA; lista EXPLÍCITA depois de
 *   implícita salva a implícita antes de abrir;
 * - as tags de BLOCO (`p`, `div`, `h1`–`h6`, `blockquote`, `section`,
 *   `article`, `header`, `footer`, `pre`, `table`, `tr`, `figure`,
 *   `figcaption`), na abertura OU no fechamento, ENCERRAM o parágrafo
 *   corrente — e ENCERRAM também a lista IMPLÍCITA (a criada por um `li`
 *   fora de lista; ordem 06, achado 2: `<li>A</li><p>D</p>` gera ul+p, e
 *   não li+li). A lista EXPLÍCITA (`ul`/`ol`) segue a semântica da ordem 01;
 * - `br` gera uma nova linha no parágrafo/item corrente;
 * - `ul`/`ol` encerram o parágrafo e abrem contexto de lista; lista
 *   ANINHADA é achatada na lista corrente; `li` abre item novo e `</li>`
 *   fecha o item;
 * - qualquer OUTRA tag (`strong`, `em`, `span`, `a`, `img`, `b`, `i`, `u`…
 *   com atributos inclusive) é DESCARTADA, mas o texto interno fica — `img`
 *   não produz texto;
 * - o texto passa por `decodeEntities` (allowlist acima) e tem os espaços
 *   colapsados (inclui U+00A0);
 * - linhas, itens e parágrafos vazios depois do trim são descartados; texto
 *   solto fora de bloco vira parágrafo.
 *
 * SEGURANÇA: nenhuma tag, atributo ou URL do artigo chega à saída — o
 * scanner só coleta texto, e a renderização passa cada linha por
 * `escapeHtml`. Toda a marcação do card é gerada pelo módulo.
 */
const SUMMARY_BLOCK_TAGS = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'section', 'article', 'header', 'footer', 'pre', 'table', 'tr', 'figure', 'figcaption']);

function summaryBlocks(html) {
  const blocks = [];
  let paragraph = null;
  let list = null;
  let item = null;
  let listDepth = 0;        /* profundidade de ul/ol EXPLÍCITAS aninhadas */
  let implicitList = false; /* lista sintética aberta por li fora de lista */
  let text = '';

  const flushLine = () => {
    const line = collapseSpaces(decodeEntities(text)).trim();
    text = '';
    if (!line) return;
    if (list) {
      (item ?? (item = [])).push(line);
      return;
    }
    paragraph = paragraph ?? { type: 'p', lines: [] };
    paragraph.lines.push(line);
  };
  const endParagraph = () => {
    flushLine();
    if (paragraph && paragraph.lines.length > 0) blocks.push(paragraph);
    paragraph = null;
  };
  const endItem = () => {
    flushLine();
    if (item && item.length > 0 && list) list.items.push(item);
    item = null;
  };
  const endList = () => {
    endItem();
    if (list && list.items.length > 0) blocks.push(list);
    list = null;
    listDepth = 0;
    implicitList = false;
  };

  const source = String(html ?? '');
  const length = source.length;
  let index = 0;

  /* Consome uma tag a partir de `index` (que aponta para o `<` de abertura
   * de nome válido). Devolve o nome da tag em minúsculas e se é fechamento,
   * avançando `index` para depois do `>` (ou até o fim se não houver `>`). */
  const consumeTag = () => {
    let cursor = index + 1;
    const closing = source[cursor] === '/';
    if (closing) cursor += 1;
    const nameStart = cursor;
    while (cursor < length && /[a-z0-9-]/i.test(source[cursor])) cursor += 1;
    const name = nameStart < cursor ? source.slice(nameStart, cursor).toLowerCase() : '';
    let quote = null;
    while (cursor < length) {
      const character = source[cursor];
      if (quote) {
        if (character === quote) quote = null;
      } else if (character === '"' || character === "'") {
        quote = character;
      } else if (character === '>') {
        cursor += 1;
        break;
      }
      cursor += 1;
    }
    index = cursor; /* sem `>`: consome até o fim e NADA do resto vira texto */
    return { name, closing };
  };

  /*
   * Rawtext (script/style), ordem 07 / R06-2 + R06-3:
   * - busca ASCII case-insensitive NA PRÓPRIA FONTE (sem `toLowerCase()`
   *   inteiro: `İ` U+0130 vira `i`+U+0307 e desalinha TODOS os índices, o
   *   que apagava texto legítimo depois de um rawtext fechado);
   * - `</script`/`</style` só fecha com delimitador válido: `>`, espaço
   *   HTML (`\t`, `\n`, `\f`, `\r`, espaço), `/`, ou fim da entrada;
   * - candidato inválido: a busca continua DEPOIS dele, sem voltar e sem
   *   varrer o mesmo sufixo duas vezes — custo linear.
   */
  const RAWTEXT_CLOSER_CHARS = { script: '/script', style: '/style' };
  /* Comparação ASCII case-insensitive que PRESERVA índices: fold só de A-Z
   * (+32), na própria fonte — `İ` (U+0130) tem <script>/<style> como nomes
   * ASCII, então o fold restrito nunca muda o comprimento (R06-2). */
  const isAsciiEqual = (word, at) => {
    for (let i = 0; i < word.length; i += 1) {
      if (at + i >= length) return false;
      let character = source.charCodeAt(at + i);
      if (character >= 65 && character <= 90) character += 32; /* A-Z -> a-z */
      if (character !== word.charCodeAt(i)) return false;
    }
    return true;
  };
  const consumeRawText = (tagName) => {
    const opener = '</' + tagName; /* ex.: '</script' */
    let searchFrom = index;
    for (;;) {
      const candidate = source.indexOf('<', searchFrom);
      if (candidate === -1) { index = length; return; }
      if (isAsciiEqual(RAWTEXT_CLOSER_CHARS[tagName], candidate + 1)) {
        const after = candidate + 1 + RAWTEXT_CLOSER_CHARS[tagName].length;
        if (after >= length) { index = length; return; }
        const code = source.charCodeAt(after);
        const valid = code === 0x3e /* > */ || code === 0x2f /* / */ || code === 0x09 || code === 0x0a || code === 0x0c || code === 0x0d || code === 0x20;
        if (valid) {
          const gt = source.indexOf('>', after);
          index = gt === -1 ? length : gt + 1;
          return;
        }
      }
      searchFrom = candidate + 1; /* candidato descartado: continua DEPOIS dele */
    }
  };

  while (index < length) {
    const lt = source.indexOf('<', index);
    if (lt === -1) {
      text += source.slice(index);
      break;
    }
    if (lt > index) text += source.slice(index, lt);
    index = lt;
    const next = source[index + 1];
    const isComment = source.startsWith('<!--', index);
    const isBang = next === '!';
    const isPi = next === '?';
    const isClosing = next === '/' && /[a-z]/i.test(source[index + 2] ?? '');
    if (!isComment && !isBang && !isPi && !isClosing && !/[a-z]/i.test(next ?? '')) {
      /* `<` solto: texto literal (`3 < 5`, `Antes < depois`). */
      text += '<';
      index += 1;
      continue;
    }
    if (isComment) {
      const end = source.indexOf('-->', index + 4);
      index = end === -1 ? length : end + 3;
      continue;
    }
    if (isBang || isPi) {
      const gt = source.indexOf('>', index + 2);
      index = gt === -1 ? length : gt + 1;
      continue;
    }
    const tag = consumeTag();
    if (!tag.name) continue; /* `<>` ou lixo: descartado, nada vira texto */
    if (tag.name === 'script' || tag.name === 'style') {
      if (!tag.closing) consumeRawText(tag.name);
      continue;
    }
    if (tag.name === 'br' && !tag.closing) {
      flushLine();
      continue;
    }
    if (tag.name === 'ul' || tag.name === 'ol') {
      if (tag.closing) {
        if (implicitList) {
          /* `</ul>` sem abertura correspondente, com implícita aberta:
           * fecha a implícita (item a item, sem perder nada). */
          endList();
        } else if (listDepth > 0) {
          listDepth -= 1;
          if (listDepth === 0) endList();
        } else {
          endParagraph();
        }
      } else if (implicitList) {
        /* R06-1: explícita depois de implícita — SALVA a implícita antes. */
        endList();
        list = { type: tag.name, items: [] };
        listDepth = 1;
      } else if (listDepth > 0) {
        endItem(); /* aninhada: achatada na lista corrente */
        listDepth += 1;
      } else {
        endParagraph();
        list = { type: tag.name, items: [] };
        listDepth = 1;
      }
      continue;
    }
    if (tag.name === 'li') {
      if (!list) {
        /* R06-1: `li` fora de lista abre a implícita UMA vez; aberturas
         * seguintes reusam a mesma lista. */
        endParagraph();
        list = { type: 'ul', items: [] };
        implicitList = true;
      }
      if (tag.closing) {
        endItem(); /* `</li>` só fecha o item, nunca descarta a lista */
      } else {
        endItem();
        item = [];
      }
      continue;
    }
    if (SUMMARY_BLOCK_TAGS.has(tag.name)) {
      if (implicitList) {
        endList(); /* bloco encerra a lista implícita (ordem 06, achado 2) */
        continue;
      }
      endParagraph();
      continue;
    }
    /* tag inline (strong/em/span/a/img/b/i/u…): descartada, texto fica. */
  }
  if (list) endList();
  endParagraph();
  return blocks;
}

/*
 * CARDS-02: render do texto INTEGRAL em `<div class="…__summary">`. Parágrafos
 * saem como `<p>` (linhas unidas por `<br>`), listas como `<ul>`/`<ol>` com
 * `<li>` — todo texto por `escapeHtml`, marcação gerada só aqui. Sem blocos,
 * não emite o elemento (card sem introtext não ganha resumo).
 */
function renderSummary(html) {
  const blocks = summaryBlocks(html);
  if (blocks.length === 0) return '';
  const parts = blocks.map((block) => {
    if (block.type === 'p') return `<p>${block.lines.map((line) => escapeHtml(line)).join('<br>')}</p>`;
    const items = block.items.map((lines) => `<li>${lines.map((line) => escapeHtml(line)).join('<br>')}</li>`);
    return `<${block.type}>${items.join('')}</${block.type}>`;
  });
  return `<div class="camap-v3-category-cards__summary">${parts.join('')}</div>`;
}

/*
 * CARDS-LINK-01 (08/12/2026): destino do cartão. Quando o artigo tem o
 * "Link A" preenchido (painel → Artigo → Imagens e links, gravado em
 * `attribsJson.urls.urla`, chave do Joomla), o cartão leva a ele. Ex.: os
 * artigos da Estrutura apontam para a página da gerência
 * (`#/category/<alias>`). Link A vazio, inválido ou bloqueado por `safeUrl`
 * (ex.: `javascript:`) mantém o destino anterior: o próprio artigo.
 */
function linkA(article) {
  let attribs = article?.attribsJson;
  if (typeof attribs === 'string') {
    try { attribs = JSON.parse(attribs || '{}'); } catch { return ''; }
  }
  const value = attribs && typeof attribs === 'object' ? attribs.urls?.urla : undefined;
  return typeof value === 'string' ? value.trim() : '';
}

function cardHref(article, articleLink) {
  const custom = linkA(article);
  const safeCustom = custom ? safeUrl(custom) : '#';
  return safeCustom !== '#' ? safeCustom : safeUrl(articleLink(article.alias ?? ''));
}

function card(article, { number, highlighted, articleLink, actionIcon }) {
  const classAttr = highlighted ? ' camap-v3-category-cards__card--highlight' : '';
  const numberMarkup = number ? `<span class="camap-v3-category-cards__number">${number}</span>` : '';
  const href = cardHref(article, articleLink);
  const summaryMarkup = renderSummary(article.introtext);
  /*
   * CARDS-01: seta do rodape de cada cartao, igual ao modelo e ao
   * `camap-v3-feature-band` (mesmo padrao do actionIcon de lá). Texto vem do
   * parametro `actionIcon` da INSTANCIA (vazio = sem seta), sempre escapado,
   * e `aria-hidden` porque e decorativa: o cartao inteiro e o <a>.
   */
  const arrowMarkup = actionIcon ? `<span class="camap-v3-category-cards__arrow" aria-hidden="true">${escapeHtml(actionIcon)}</span>` : '';
  return `<a class="camap-v3-category-cards__card${classAttr}" href="${href}">${numberMarkup}<strong>${escapeHtml(article.title ?? '')}</strong>${summaryMarkup}${arrowMarkup}</a>`;
}

function resolveActionIcon(settings) {
  /*
   * Mesma regra do `camap-v3-feature-band` (MISSAO-01): chave AUSENTE
   * (undefined/null) usa o default "→"; string VAZIA (ou so espacos)
   * esconde a seta — "com actionIcon vazio, sem o <span>" (CARDS-01).
   */
  return String(settings.actionIcon ?? '→').trim();
}

/*
 * CARDS-ORDEM-01 (08/12/2026): ordenação configurável dos artigos do MODO
 * LISTA pelos parâmetros `orderField`/`orderDirection` (o modo vitrine NÃO
 * os usa: em cada categoria continua valendo o mais recente por `publishUp`).
 *
 * Função PURA: devolve uma cópia ordenada, nunca muta a lista recebida.
 * Regras do contrato:
 * - campos válidos: `publishUp`, `title`, `id`, `created`, `modified`;
 *   qualquer OUTRO valor (ausente, vazio, caixa diferente, espaço,
 *   `ordering`, HTML…) vale `publishUp` — instâncias sem as chaves seguem
 *   idênticas à 0.4.0;
 * - direções válidas: `asc` e `desc`; qualquer outro valor vale `desc`;
 * - datas comparadas como strings (`String(a).localeCompare(String(b))`,
 *   igual ao código anterior); título por `localeCompare` `pt-BR`
 *   (sensibilidade base, numérico); `id` numérico;
 * - valor ausente (`null`, `undefined`, `''`) ou `id` não numérico vai
 *   SEMPRE para o fim, nas duas direções;
 * - a direção é aplicada pelo SINAL do comparador, nunca invertendo o
 *   array depois de ordenar: empates mantêm a ordem de entrada em `asc` e
 *   em `desc` (inverter o array inverteria também os empates).
 */
const LIST_ORDER_FIELDS = ['publishUp', 'title', 'id', 'created', 'modified'];

function sortListArticles(articles, settings) {
  const field = LIST_ORDER_FIELDS.includes(settings?.orderField) ? settings.orderField : 'publishUp';
  const descending = settings?.orderDirection !== 'asc';
  const isMissing = (article) => {
    const value = article[field];
    if (value === null || value === undefined || value === '') return true;
    return field === 'id' && Number.isNaN(Number(value));
  };
  const compare = (left, right) => {
    if (field === 'title') return String(left.title ?? '').localeCompare(String(right.title ?? ''), 'pt-BR', { sensitivity: 'base', numeric: true });
    if (field === 'id') return Number(left.id) - Number(right.id);
    return String(left[field] ?? '').localeCompare(String(right[field] ?? ''));
  };
  return [...articles].sort((left, right) => {
    const leftMissing = isMissing(left);
    const rightMissing = isMissing(right);
    if (leftMissing && rightMissing) return 0;
    if (leftMissing) return 1;
    if (rightMissing) return -1;
    const result = compare(left, right);
    return descending ? -result : result;
  });
}

function renderListMode(settings, articles, articleLink) {
  const category = typeof settings.category === 'string' ? settings.category.trim() : '';
  const limit = Math.min(MAX_ITEMS, Math.max(1, Number(settings.limit) || DEFAULT_LIMIT));
  const actionIcon = resolveActionIcon(settings);
  const items = sortListArticles(
    articles.filter((article) => article && article.alias && (!category || (article.categoryAlias ?? article.category) === category)),
    settings
  ).slice(0, limit);
  return items.map((article, index) => card(article, { number: settings.numbered ? String(index + 1).padStart(2, '0') : '', highlighted: false, articleLink, actionIcon }));
}

function renderShowcaseMode(settings, articles, articleLink) {
  const categories = parseAliasList(settings.categories);
  const highlighted = new Set(parseAliasList(settings.highlightCategories));
  const actionIcon = resolveActionIcon(settings);
  return categories.flatMap((categoryAlias, index) => {
    const candidates = articles
      .filter((article) => article && article.alias && (article.categoryAlias ?? article.category) === categoryAlias)
      .sort((left, right) => String(right.publishUp ?? '').localeCompare(String(left.publishUp ?? '')));
    const chosen = candidates[0];
    if (!chosen) return [];
    return [card(chosen, { number: settings.numbered ? String(index + 1).padStart(2, '0') : '', highlighted: highlighted.has(categoryAlias), articleLink, actionIcon })];
  });
}

export function renderCategoryCards({ settings = {}, articles = [], articleLink = (alias) => `#/article/${encodeURIComponent(alias)}`, ...chrome } = {}) {
  const source = Array.isArray(articles) ? articles : [];
  const showcase = typeof settings.categories === 'string' && settings.categories.trim();
  const cards = showcase ? renderShowcaseMode(settings, source, articleLink) : renderListMode(settings, source, articleLink);
  if (!cards.length) return '<p class="module-empty" role="status">Nenhum artigo nesta categoria.</p>';
  const eyebrow = settings.eyebrow ? `<span class="camap-v3-category-cards__eyebrow">${escapeHtml(settings.eyebrow)}</span>` : '';
  const heading = settings.heading ? `<h2 class="camap-v3-category-cards__heading">${escapeHtml(settings.heading)}</h2>` : '';
  /*
   * Cabecalho de secao da referencia (`.section-heading`, prototipo linhas
   * 139-140): titulos a esquerda e texto de apoio a direita, separados por
   * 50px. Sem eyebrow, heading e intro nao existe cabecalho; sem `intro` nao
   * existe o paragrafo. `intro` passa por `escapeHtml` como qualquer outro
   * texto de instancia.
   */
  const intro = settings.intro ? `<p class="camap-v3-category-cards__intro">${escapeHtml(settings.intro)}</p>` : '';
  const titles = eyebrow || heading ? `<div class="camap-v3-category-cards__titles">${eyebrow}${heading}</div>` : '';
  const header = titles || intro ? `<div class="camap-v3-category-cards__header">${titles}${intro}</div>` : '';
  /*
   * A Agenda/Avisos é a mesma extensão em modo vitrine, mas com tratamento
   * visual próprio na referência (`06 Agenda e Avisos.png`: bordas ESQUERDAS
   * de 10px, verde-água no Calendário e amarelo nos Avisos). O host só
   * envolve o módulo numa classe própria se a INSTÂNCIA declarar
   * `moduleClass` em settingsJson (`MINIJOOMLA/src/.../registry.js:20`), o que
   * exigiria configuração de instância fora do pacote. Como
   * `highlightCategories` é usado exclusivamente pela Agenda (é o que marca
   * os Avisos em amarelo), ele serve de discriminador confiável e mantém a
   * correção inteiramente dentro do pacote.
   */
  const isAgenda = Boolean(parseAliasList(settings.highlightCategories).length);
  /*
   * `sideMargin` aplica-se ao BLOCO desta instância (borda externa do módulo),
   * nunca ao `gap` do grid. Vai como custom property inline — nunca como
   * `margin-inline` direto — para que o CSS decida onde consumir e mantenha o
   * fallback responsivo quando o valor for inválido ou ausente. O valor já
   * passou pela allowlist de `parseSideMargin`, então não carrega caracteres
   * capazes de escapar do atributo.
   *
   * A classe `camap-v3-cards--margined` só entra quando há valor VÁLIDO: sem
   * ela o CSS mantém o comportamento responsivo original, e a regra de margem
   * (que depende dela) nunca é ativada por engano.
   */
  const sideMargin = parseSideMargin(settings.sideMargin);
  const baseClass = isAgenda ? 'camap-v3-category-cards camap-v3-agenda' : 'camap-v3-category-cards';
  const rootClass = sideMargin ? `${baseClass} camap-v3-cards--margined` : baseClass;
  const styleAttr = sideMargin ? ` style="--camap-v3-cards-margin:${sideMargin}"` : '';
  return `<div class="${rootClass}"${styleAttr}>${header}<div class="camap-v3-category-cards__grid">${cards.join('')}</div></div>`;
}

export const categoryCardsModule = {
  name: 'mod_category_cards',
  settings: { position: 'main-top', category: '', categories: '', highlightCategories: '', limit: DEFAULT_LIMIT, orderField: 'publishUp', orderDirection: 'desc', eyebrow: '', heading: '', intro: '', numbered: false, sideMargin: '', actionIcon: '→' },
  settingsSchema: { category: 'string', categories: 'string', highlightCategories: 'string', limit: 'number', orderField: 'string', orderDirection: 'string', eyebrow: 'string', heading: 'string', intro: 'string', numbered: 'boolean', sideMargin: 'string', actionIcon: 'string' },
  render: renderCategoryCards
};

export default categoryCardsModule;
