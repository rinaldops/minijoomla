const BLOCKED_URL = /^(?:javascript|data|vbscript|file):/i;

export function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[character]));
}

export function safeUrl(value = '') {
  const url = String(value ?? '').trim();
  let parsed;
  try { parsed = new URL(url, 'https://minijoomla.invalid'); } catch { return '#'; }
  const protocol = parsed.protocol.toLowerCase();
  if (!url || BLOCKED_URL.test(url) || /[\u0000-\u0020\u007F]/.test(url) || parsed.username || parsed.password || url.startsWith('//') || url.includes('\\') || (!['http:', 'https:', 'mailto:'].includes(protocol) && !url.startsWith('/') && !url.startsWith('#'))) return '#';
  return escapeHtml(url);
}

// A narrow image-only CSS contract, not a general inline-style allowlist.
// TinyMCE image_advtab serializes hspace/vspace as paired pixel margins, and
// the image dialog's Width field / Advanced "Style" box as `width`/`float`.
// Each property below is validated against its own strict shape (enum for
// float, bounded px for width/margins) — nothing free-form like `position`,
// `background`, `calc()`, `var()` or `!important` can ever survive.
export function sanitizeImageMargins(value = '') {
  const margins = new Map();
  const sides = ['top', 'right', 'bottom', 'left'];
  const pixel = /^(?:0|(?:\d{1,3}(?:\.\d{1,2})?|\.\d{1,2})px)$/i;
  const widthPixel = /^(?:0|(?:\d{1,4}(?:\.\d{1,2})?|\.\d{1,2})px)$/i;
  let float = '';
  let width = '';
  for (const declaration of String(value).split(';')) {
    const trimmed = declaration.trim();

    const floatMatch = trimmed.match(/^float\s*:\s*(left|right|none)$/i);
    if (floatMatch) { float = floatMatch[1].toLowerCase(); continue; }

    const widthMatch = trimmed.match(/^width\s*:\s*(.+)$/i);
    if (widthMatch) {
      const token = widthMatch[1].trim();
      if (widthPixel.test(token) && parseFloat(token) <= 4000) width = `${parseFloat(token)}px`;
      continue;
    }

    const match = trimmed.match(/^(margin(?:-(?:top|right|bottom|left))?)\s*:\s*(.+)$/i);
    if (!match) continue;
    const name = match[1].toLowerCase();
    const tokens = match[2].trim().split(/\s+/);
    if (!tokens.length || tokens.length > (name === 'margin' ? 4 : 1)
      || tokens.some((token) => !pixel.test(token) || parseFloat(token) > 200)) continue;
    const normalized = tokens.map((token) => `${parseFloat(token)}px`);
    if (name === 'margin') {
      const [top, right = top, bottom = top, left = right] = normalized;
      [top, right, bottom, left].forEach((amount, index) => margins.set(sides[index], amount));
    } else margins.set(name.slice(7), normalized[0]);
  }
  const declarations = [];
  if (float) declarations.push(`float: ${float}`);
  if (width) declarations.push(`width: ${width}`);
  sides.filter((side) => margins.has(side)).forEach((side) => declarations.push(`margin-${side}: ${margins.get(side)}`));
  return declarations.join('; ');
}

const ALLOWED_TAGS = new Set([
  'p', 'strong', 'em', 'b', 'i', 'u', 's', 'del', 'ins', 'sub', 'sup', 'small', 'mark', 'abbr', 'cite', 'q', 'kbd', 'code', 'pre',
  'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'br', 'hr', 'a', 'img', 'figure', 'figcaption', 'blockquote', 'div', 'span',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'caption', 'colgroup', 'col', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  /* Revisão F2-c1 (Luna): módulos nativos citados por {loadmodule} desenhados
   * pelo núcleo (ex. o diagrama Mermaid com <section> raiz e controles
   * <button>) passam por este sanitizador na saída do plugin — tags
   * ESTRUTURAIS sem risco de execução entram na lista (sem handlers, sem
   * conteúdo embutido: section/button não carregam nem executam nada por
   * conta própria). */
  'section', 'button'
]);
const VOID_TAGS = new Set(['br', 'hr', 'img', 'col']);
const ALIGNABLE_TAGS = new Set(['p', 'div', 'section', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'th', 'td']);
const TAG = /<\/?([a-z][a-z0-9-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/gi;
const ATTRIBUTE = /([a-z][a-z0-9-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
const escapeText = (text) => text.replace(/</g, '&lt;').replace(/>/g, '&gt;');
// Preserva entidades já escritas; aspas e sinais nunca saem crus de um atributo.
const escapeAttribute = (text) => text.replace(/&(?!#?\w+;)/g, '&amp;').replace(/["'<>]/g, (character) => escapeHtml(character));

// safeUrl já escapa a saída: decodifica o &amp; do HTML de origem para não escapá-lo duas vezes.
const unescapeAmp = (text) => text.replace(/&amp;/g, '&');

function sanitizeAttribute(tag, attribute, value) {
  if (attribute === 'class') return /^[\w -]{1,200}$/.test(value) ? value : null;
  if (attribute === 'title') return escapeAttribute(value);
  if (attribute === 'href') return tag === 'a' ? safeUrl(unescapeAmp(value)) : null;
  if (attribute === 'target') return tag === 'a' && value === '_blank' ? value : null;
  /* Revisão F2-c1 (Luna): atributos INERTES de módulos nativos na saída do
   * {loadmodule} — nunca executam nem carregam recursos: ganchos data
   * (ex. data-mj-module, data-mermaid-target), acessibilidade
   * (aria-label, role, tabindex) e estados (hidden). Os valores de
   * ganchos data e de aria-label saem ESCAPADOS como texto de atributo;
   * role, tabindex, hidden e type vêm de enumeração fechada. */
  if (/^data-[a-z0-9-]+$/.test(attribute)) return escapeAttribute(value);
  if (attribute === 'aria-label') return escapeAttribute(value);
  if (attribute === 'role') return /^[a-z]{1,40}$/.test(value) ? value : null;
  if (attribute === 'tabindex') return /^-?[0-9]{1,3}$/.test(value) ? value : null;
  if (attribute === 'hidden') return value.trim().toLowerCase() === 'hidden' || value === '' ? 'hidden' : null;
  if (attribute === 'type' && tag === 'button') return ['button', 'submit', 'reset'].includes(value.toLowerCase()) ? value.toLowerCase() : null;
  if (tag === 'img') {
    if (attribute === 'src') return safeUrl(unescapeAmp(value));
    if (attribute === 'alt') return escapeAttribute(value);
    if (attribute === 'width' || attribute === 'height') return /^\d{1,4}$/.test(value) ? value : null;
  }
  if (tag === 'th' || tag === 'td') {
    if (attribute === 'colspan' || attribute === 'rowspan') return /^\d{1,3}$/.test(value) ? value : null;
    if (attribute === 'scope') return ['col', 'row', 'colgroup', 'rowgroup'].includes(value) ? value : null;
  }
  if (attribute === 'style') {
    if (tag === 'img') return escapeHtml(sanitizeImageMargins(value)) || null;
    if (ALIGNABLE_TAGS.has(tag)) {
      /* Revisão F2-c1: além do text-align histórico, o LARGURA porcentual
       * dos contêineres de módulo (ex. width:90% do diagrama) é declaração
       * inerte (não carrega nada, não posiciona a fixed); aceita apenas o
       * valor percentual puro. */
      const declarations = [];
      const align = value.match(/(?:^|;)\s*(text-align\s*:\s*(?:left|right|center|justify))\s*(?:;|$)/i)?.[1].replace(/\s*:\s*/, ': ').toLowerCase();
      if (align) declarations.push(align);
      const width = value.match(/(?:^|;)\s*(width\s*:\s*([0-9]{1,3})%)\s*(?:;|$)/i)?.[1].replace(/\s*:\s*/, ': ').toLowerCase();
      if (width) declarations.push(width);
      return declarations.join('; ') || null;
    }
  }
  return null;
}

function sanitizeTag(whole, rawName, rawAttributes) {
  const name = rawName.toLowerCase();
  if (!ALLOWED_TAGS.has(name)) return '';
  if (whole.startsWith('</')) return VOID_TAGS.has(name) ? '' : `</${name}>`;
  const attributes = [];
  /* Revisão F2-c1: atributos BOOLEANOS (sem '=', ex. `hidden` e os ganchos
   * `data-mermaid-*` do diagrama) não casam o regex com valor; o laço extra
   * abaixo captura o formulário solto nas tags permitidas, repetindo o
   * MESMO veredito do sanitizeAttribute (enumeração fechada/gancho data). */
  const valued = new Set([...rawAttributes.matchAll(ATTRIBUTE)].map((match) => match[1].toLowerCase()));
  for (const loose of rawAttributes.matchAll(/(?:^|\s)([a-z][a-z0-9-]*)(?=\s|$|\/?>)/gi)) {
    const attribute = loose[1].toLowerCase();
    if (valued.has(attribute)) continue;
    if (attribute === 'hidden' || /^data-[a-z0-9-]+$/.test(attribute) || attribute === 'aria-label' || attribute === 'role' || attribute === 'tabindex') attributes.push(`${attribute}=""`);
  }
  for (const match of rawAttributes.matchAll(ATTRIBUTE)) {
    const attribute = match[1].toLowerCase();
    const value = sanitizeAttribute(name, attribute, match[2] ?? match[3] ?? match[4] ?? '');
    if (value !== null) attributes.push(`${attribute}="${value}"`);
  }
  if (attributes.some((item) => item.startsWith('target='))) attributes.push('rel="noopener noreferrer"');
  /* Um atributo aparecendo NOS DOIS formulários (solto e com valor) fica só
   * com o com-valor; repetidos por reconstrução saem uma única vez. */
  const unique = [...new Set(attributes)];
  return `<${name}${unique.length ? ` ${unique.join(' ')}` : ''}>`;
}

// Percorre a marcação; `sanitizeOne` decide cada tag (sanitizeTag no
// sanitizeHtml, sanitizeEditorTag no sanitizeEditorHtml).
function sanitizeMarkup(value, sanitizeOne = sanitizeTag) {
  const source = String(value)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|iframe|object|embed|form)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  let output = '';
  let cursor = 0;
  const open = [];
  for (const match of source.matchAll(TAG)) {
    output += escapeText(source.slice(cursor, match.index));
    cursor = match.index + match[0].length;
    const name = match[1].toLowerCase();
    if (match[0].startsWith('</') && ALLOWED_TAGS.has(name) && !VOID_TAGS.has(name)) {
      // Fechamento sem abertura correspondente é descartado; o que ficou aberto entre os dois fecha junto.
      const index = open.lastIndexOf(name);
      if (index >= 0) output += open.splice(index).reverse().map((item) => `</${item}>`).join('');
      continue;
    }
    const tag = sanitizeOne(match[0], match[1], match[2]);
    if (tag && !VOID_TAGS.has(name)) open.push(name);
    output += tag;
  }
  return output + escapeText(source.slice(cursor)) + open.reverse().map((item) => `</${item}>`).join('');
}

// Só sanitizeTag emite marcação; todo o resto vira texto escapado, de modo que
// remover uma tag nunca recompõe outra (`<<x>img onerror=...>`).
export function sanitizeHtml(value = '') {
  return sanitizeMarkup(value);
}

/*
 * Contrato do parâmetro `editor` (type="editor" do Joomla, painel de módulos).
 * Igual ao sanitizeHtml em tags, atributos e URLs; a única diferença é o
 * `style` inline: em qualquer tag permitida EXCETO `img` (que mantém o
 * contrato exclusivo de float/width/margens), aceita declaração por
 * declaração da lista abaixo — tudo o mais (position, behavior,
 * background-image, url(), expression(), !important…) é descartado.
 * Declaração inválida cai sozinha; as válidas saem normalizadas
 * (`propriedade: valor`, separadas por `; `) e escapadas por escapeHtml.
 */
const EDITOR_STYLE_PROPERTIES = {
  'text-align': (value) => ['left', 'right', 'center', 'justify'].includes(value.toLowerCase()) ? value.toLowerCase() : null,
  'font-size': cssLength({ px: [1, 400], pt: [1, 300], em: [0.1, 20], rem: [0.1, 20], '%': [10, 2000] }, 3),
  'font-family': cssFontFamily,
  'font-weight': (value) => ['normal', 'bold', 'bolder', 'lighter'].includes(value.toLowerCase()) || /^[1-9]00$/.test(value) ? value.toLowerCase() : null,
  'font-style': (value) => ['normal', 'italic', 'oblique'].includes(value.toLowerCase()) ? value.toLowerCase() : null,
  'text-decoration': cssTextDecoration,
  'text-decoration-line': cssTextDecoration,
  'color': cssColor,
  'background-color': cssColor,
  'line-height': cssLength({ px: [1, 400], pt: [1, 300], em: [0.1, 20], '%': [10, 500] }, 3, [0.5, 5]),
  'padding-left': cssLength({ px: [0, 400] }, 3),
  'margin-left': cssLength({ px: [0, 400] }, 3)
};

function cssLength(ranges, decimals, unitlessRange = null) {
  return (value) => {
    const match = value.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(px|pt|em|rem|%)$/i);
    if (match) {
      const [, amount, unit] = match;
      // Unidade valida em CSS, mas nao permitida para esta propriedade (ex.: line-height em rem): cai so esta declaracao.
      const range = ranges[unit.toLowerCase()];
      if (!range || !inRange(amount, range)) return null;
      return `${normalizeNumber(amount, decimals)}${unit.toLowerCase()}`;
    }
    if (!unitlessRange) return null;
    if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(value)) return null;
    return inRange(value, unitlessRange) ? String(normalizeNumber(value, decimals)) : null;
  };
}

function inRange(amount, [minimum, maximum]) {
  const parsed = Number(amount);
  return Number.isFinite(parsed) && parsed >= minimum && parsed <= maximum;
}

// Número com até `decimals` casas decimais, sem zeros à direita nem `+`.
function normalizeNumber(amount, decimals) {
  const normalized = String(Number(amount));
  const match = normalized.match(/^(?:-)?(\d+)(?:\.(\d+))?$/);
  if (!match) return String(Math.trunc(Number(amount)));
  const integer = Number(amount) < 0 ? `-${match[1]}` : match[1];
  const fractional = (match[2] ?? '').replace(/0+$/, '').slice(0, decimals);
  return fractional ? `${integer}.${fractional}` : integer;
}


/*
 * Lista de famílias separada por vírgulas. Cada nome aceita só [A-Za-z0-9 -],
 * opcionalmente entre ' ou " (TinyMCE grava nomes com espaço assim, ex.:
 * font-family: 'times new roman', times, serif). As entidades de aspas já
 * foram decodificadas antes (ver sanitizeEditorStyle). Até 200 caracteres.
 */
function cssFontFamily(value) {
  if (value.length > 200) return null;
  const names = [];
  for (const part of value.split(',')) {
    const name = part.trim().replace(/^(["'])(.*)\1$/, '$2').trim();
    if (!name || !/^[A-Za-z0-9 -]+$/.test(name)) return null;
    // Nome com espaço/aspas sai sempre entre aspas simples, como o TinyMCE grava.
    names.push(/^[A-Za-z0-9-]+$/.test(name) ? name : `'${name.replace(/'/g, '')}'`);
  }
  return names.join(', ');
}

/* 1 a 3 tokens distintos de none, underline, line-through, overline. */
function cssTextDecoration(value) {
  const tokens = value.trim().toLowerCase().split(/\s+/);
  if (!tokens.length || tokens.length > 3 || new Set(tokens).size !== tokens.length) return null;
  if (tokens.some((token) => !['none', 'underline', 'line-through', 'overline'].includes(token))) return null;
  return tokens.join(' ');
}

/*
 * #rgb, #rgba, #rrggbb, #rrggbbaa; rgb()/rgba() com 3 ou 4 argumentos
 * numéricos (0-255 ou %, alfa 0-1); palavra-chave [a-z]{3,20}.
 * Minúsculas; rgba sem 4º argumento vira rgb.
 */
function cssColor(value) {
  const token = value.trim().toLowerCase();
  if (/^#[0-9a-f]{3,4}$/.test(token) || /^#[0-9a-f]{6}$/.test(token) || /^#[0-9a-f]{8}$/.test(token)) return token;
  if (/^[a-z]{3,20}$/.test(token)) return token;
  const match = token.match(/^(rgba?)\(([^)]*)\)$/);
  if (!match) return null;
  const args = match[2].split(',').map((part) => part.trim());
  if (args.length !== 3 && args.length !== 4) return null;
  const channels = [];
  for (const part of args.slice(0, 3)) {
    const percent = part.match(/^(\d{1,3}(?:\.\d+)?)%$/);
    if (percent) {
      if (!inRange(percent[1], [0, 100])) return null;
      channels.push(`${normalizeNumber(String(Number(percent[1]) * 2.55), 2)}`);
      continue;
    }
    if (!/^\d{1,3}(?:\.\d+)?$/.test(part) || !inRange(part, [0, 255])) return null;
    channels.push(String(Math.round(Number(part))));
  }
  if (args.length === 4) {
    if (!/^(?:0(?:\.\d+)?|1(?:\.0+)?)$/.test(args[3])) return null;
    if (Number(args[3]) === 0) return `rgba(${channels.join(', ')}, 0)`;
    return `rgba(${channels.join(', ')}, ${normalizeNumber(String(Number(args[3])), 3)})`;
  }
  return `rgb(${channels.join(', ')})`;
}

/*
 * Rejeita caractere/sequência perigosa em QUALQUER lugar do valor da
 * declaração: contrabarra, comentário CSS, <>, !important, url(, expression(.
 * Parênteses só são aceitos na forma rgb(...)/rgba(...) fechada, validada
 * adiante por cssColor; qualquer outro parêntese (sozinho, em url(x),
 * expression(...) etc.) reprova a declaração inteira.
 */
function declarationIsSafe(value) {
  if (value.includes('\\') || value.includes('<') || value.includes('>') || value.includes('/*') || /!important/i.test(value) || /url\s*\(/i.test(value) || /expression\s*\(/i.test(value)) return false;
  const withoutFunctions = value.replace(/rgba?\([^()]*\)/gi, '');
  return !withoutFunctions.includes('(') && !withoutFunctions.includes(')');
}

/*
 * Limpa o `style` inline de uma tag permitida (exceto img) para o contrato do
 * editor: uma declaração inválida é descartada sozinha; as válidas saem
 * normalizadas (`propriedade: valor`, separadas por `; `) e escapadas.
 * `&quot;`/`&#39;` são decodificados ANTES de dividir as declarações — o
 * próprio `&quot;` contém `;` e quebraria o split no meio de um valor.
 */
function sanitizeEditorStyle(value) {
  const decoded = String(value).replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  const declarations = [];
  const seen = new Set();
  for (const declaration of decoded.split(';')) {
    // `[\s\S]` aceita quebra de linha dentro do valor (ex.: argumentos de rgb() em varias linhas).
    const match = declaration.match(/^\s*([a-z-]+)\s*:\s*([\s\S]*?)\s*$/i);
    if (!match) continue;
    const name = match[1].toLowerCase();
    if (!Object.hasOwn(EDITOR_STYLE_PROPERTIES, name)) continue;
    const safe = declarationIsSafe(match[2]);
    const normalized = safe ? EDITOR_STYLE_PROPERTIES[name](match[2]) : null;
    if (normalized === null) continue;
    if (seen.has(name)) continue;
    seen.add(name);
    declarations.push(`${name}: ${normalized}`);
  }
  return declarations.length ? declarations.join('; ') : null;
}

/*
 * Mesmas tags, atributos e URLs do sanitizeHtml; a diferença é só o `style`:
 * em qualquer tag permitida EXCETO img (que mantém o contrato de margens/
 * float/width), aceita as propriedades de formatação de texto acima.
 */
function sanitizeEditorTag(whole, rawName, rawAttributes) {
  const name = rawName.toLowerCase();
  if (!ALLOWED_TAGS.has(name)) return '';
  if (whole.startsWith('</')) return VOID_TAGS.has(name) ? '' : `</${name}>`;
  const attributes = [];
  for (const match of rawAttributes.matchAll(ATTRIBUTE)) {
    const attribute = match[1].toLowerCase();
    const raw = match[2] ?? match[3] ?? match[4] ?? '';
    let value;
    if (attribute === 'style') {
      const styled = name === 'img' ? sanitizeImageMargins(raw) : sanitizeEditorStyle(raw);
      value = styled ? escapeHtml(styled) : null;
    } else value = sanitizeAttribute(name, attribute, raw);
    if (value !== null) attributes.push(`${attribute}="${value}"`);
  }
  if (attributes.some((item) => item.startsWith('target='))) attributes.push('rel="noopener noreferrer"');
  return `<${name}${attributes.length ? ` ${attributes.join(' ')}` : ''}>`;
}

/*
 * Sanitiza o valor de um parâmetro `editor` para EXIBIÇÃO pública.
 * `sanitizeHtml` NÃO muda: artigos, categorias e mod_custom seguem
 * exatamente como hoje. O sanitizeEditorHtml aceita, adicionalmente, o
 * estilo de formatação do editor (tamanho, fonte, cor, recuo...) que o
 * TinyMCE grava em <span style="...">; `img` mantém o contrato atual.
 */
export function sanitizeEditorHtml(value = '') {
  return sanitizeMarkup(value, sanitizeEditorTag);
}
