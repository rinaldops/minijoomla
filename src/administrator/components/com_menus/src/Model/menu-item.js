/*
 * Seletor de tipo de item de menu (com_menus): em vez de digitar o `path`
 * à mão, o administrador escolhe um tipo e um alvo e o caminho existente
 * (/category/<alias>, /article/<alias> ...) é gerado. Caminhos já
 * persistidos que não correspondem a nenhum tipo continuam editáveis como
 * "custom" e são preservados byte a byte.
 */
import { ValidationError } from '../../../../../libraries/minijoomla/core/contracts.js';
import { findComponentOptions } from '../../../../../libraries/minijoomla/application/component-options.js';
// parseMenuPath/buildMenuPath vivem na biblioteca pública do site (menu-path.js):
// o runtime do site usa o caminho do item de menu e não pode depender do painel.
import { ARTICLE_ORDER_KEYS, buildMenuPath, normalizeViewLayoutName, parseMenuPath } from '../../../../../libraries/minijoomla/application/menu-path.js';
import { VIEW_LAYOUT_TARGET_BY_ROUTE } from '../../../../../libraries/minijoomla/application/template-layouts.js';

export { ARTICLE_ORDER_KEYS, buildMenuPath, normalizeViewLayoutName, parseMenuPath };

/** Rotulagem canônica da ordem por item de menu, derivada das opções reais de `com_content` (orderBy). */
export function articleOrderOptions() {
  const options = findComponentOptions('content').params.find((param) => param.name === 'orderBy').options;
  return ARTICLE_ORDER_KEYS.map((key) => ({ value: key, ...(options.find((option) => option.value === key) ?? {}) }));
}

export const FILTER_FIELD_KEYS = Object.freeze(['show']);
const FILTER_FIELD_LABELS = Object.freeze({ show: 'Mostrar' });

/** Rotulagem canônica do campo de filtro por item de menu, no mesmo estilo de articleOrderOptions. */
export function filterFieldOptions() {
  return FILTER_FIELD_KEYS.map((key) => ({ value: key, label: FILTER_FIELD_LABELS[key] }));
}

// Lista de artigos (0.17.39): formato Blog ou Tabela escolhido por item de menu; '' é Nenhum.
export const ARTICLE_LIST_KEYS = Object.freeze(['blog', 'table']);
const ARTICLE_LIST_LABELS = Object.freeze({ blog: 'Blog', table: 'Tabela' });

/** Rotulagem canônica da lista de artigos por item de menu, no mesmo estilo de filterFieldOptions. */
export function articleListOptions() {
  return ARTICLE_LIST_KEYS.map((key) => ({ value: key, label: ARTICLE_LIST_LABELS[key] }));
}

/*
 * R-01 (PLANO-R-01 §2.3): seletor **Layout** do item de menu. As opções vêm do
 * catálogo declarativo `layouts` do template ativo exposto por
 * `templateStyles.list().catalog` (admin-extensions-service), filtrado pelo
 * ALVO da view do tipo escolhido (`VIEW_LAYOUT_TARGET_BY_ROUTE`); tipos sem
 * view (`url`, `custom`) não têm seletor. Primeira opção fixa
 * "Padrão do template" (value ''). A escolha ÓRFÃ (persistida no path mas fora
 * do catálogo atual — template trocado ou catálogo removido) NÃO é descartada:
 * entra como opção com rótulo `(atual — fora do catálogo)`, visível e
 * removível escolhendo o padrão. Uma escolha fora do catálogo só é gravada se
 * JÁ estava no registro (órfã preservada); escolha NOVA precisa constar no
 * catálogo — quem a recusa é buildMenuPath, que só aceita o nome
 * `^[a-z][a-z0-9-]{0,39}$` canônico, e o fluxo de UI nunca oferece nomes que
 * não vieram do catálogo.
 */
export const MENU_LAYOUT_FIELD_LABEL = 'Padrão do template';

/** Opções do seletor Layout para o tipo/alvo escolhido. `templates` é o `templateStyles.list().catalog`; `activeKey` (opcional) é o template ativo. */
export function menuLayoutOptions({ menuType, viewLayout = '', templates = [], activeKey } = {}) {
  const target = VIEW_LAYOUT_TARGET_BY_ROUTE[menuType];
  if (!target) return [];
  const key = activeKey ?? activeKeyOf(templates);
  const active = templates.find((template) => template.key === key) ?? templates[0];
  const entries = (active && Array.isArray(active.layouts) ? active.layouts : []).filter((entry) => entry && entry.target === target);
  const options = [{ value: '', label: MENU_LAYOUT_FIELD_LABEL }];
  for (const entry of entries) options.push({ value: entry.name, label: entry.label || entry.name });
  const current = viewLayout ?? '';
  if (current && !options.some((option) => String(option.value) === String(current))) {
    options.push({ value: current, label: `${current} (atual — fora do catálogo)` });
  }
  return options;
}

/* O template ativo é marcado por quem monta a tela (`isDefault`); sem marca,
 * vale o primeiro do catálogo — comportamento de só leitura, nunca gravação. */
function activeKeyOf(templates) {
  const active = templates.find((template) => template.isDefault === true);
  return active ? active.key : undefined;
}

/*
 * `templates` aqui é o catálogo com `layouts` por template; o ALVO do tipo
 * escolhido decide quais opções aparecem. Trocar de tipo no formulário NÃO
 * carrega o layout do alvo anterior: a escolha pertence ao alvo e o select é
 * reabastecido com as opções do novo alvo (a persistência entre tipos é
 * responsabilidade de prepareMenuFormValues, que já descarta o layout ao
 * trocar de tipo — ver r01-menu-preservacao.test.js).
 */
export function isMenuTypeWithLayout(menuType) {
  return Object.hasOwn(VIEW_LAYOUT_TARGET_BY_ROUTE, menuType);
}

export const MENU_TYPES = Object.freeze([
  { key: 'home', label: 'Início (página inicial)' },
  { key: 'category', label: 'Categoria', target: 'category' },
  { key: 'article', label: 'Artigo', target: 'article' },
  { key: 'tag', label: 'Tag', target: 'tag' },
  { key: 'tags', label: 'Lista de tags' },
  { key: 'search', label: 'Busca' },
  { key: 'archive', label: 'Arquivo de artigos' },
  { key: 'url', label: 'URL externa', target: 'url' },
  { key: 'component', label: 'Componente externo', target: 'component' }
]);

export function toMenuFormValues(record = {}) {
  const parsed = parseMenuPath(record.path ?? '/category/noticias');
  const type = record.path === undefined ? 'category' : parsed.type;
  return { ...record, menuType: type, targetCategory: parsed.category ?? '', targetArticle: parsed.article ?? '', targetTag: parsed.tag ?? '', targetUrl: parsed.url ?? '', componentPath: parsed.componentPath ?? '', articleOrder: parsed.articleOrder ?? '', articleList: parsed.articleList ?? '', filterField: parsed.filterField ?? '', viewLayout: parsed.viewLayout ?? '' };
}

export function menuTypeOptions(values, componentEntries = []) {
  const options = MENU_TYPES.filter((type) => type.key !== 'component' || componentEntries.length > 0 || values.menuType === 'component').map((type) => ({ value: type.key, label: type.label }));
  if (values.menuType === 'custom') options.push({ value: 'custom', label: `Caminho existente (preservado): ${values.path}` });
  return options;
}

/*
 * Component externo (CONTRATO §3): alvos do tipo `component` vindos dos
 * componentes HABILITADOS — rotas declaradas com menu="true" (dados puros
 * do ManifestJson, sem importar código). O valor é o path canônico
 * LITERAL; o rótulo preserva component/route para o administrador
 * entender o destino.
 */
export function componentMenuTargets(componentEntries = [], currentPath = '') {
  const options = (Array.isArray(componentEntries) ? componentEntries : []).map((entry) => ({
    value: `/c/${entry.element}/${entry.path}`,
    label: `${entry.title} — /${entry.path}`
  }));
  const current = typeof currentPath === 'string' ? parseMenuPath(currentPath) : null;
  if (current?.type === 'component' && !options.some((option) => option.value === current.componentPath)) {
    options.push({ value: current.componentPath, label: `${current.componentPath} (atual — componente indisponível)` });
  }
  return options;
}

/*
 * R-01 (PLANO-R-01 §2.3): a escolha `viewLayout` reconhecida no `path` do
 * item deve sobreviver ao abrir (`toMenuFormValues`) e salvar
 * (`prepareMenuFormValues`) sem mudar nenhum outro parâmetro. A preservação
 * vale só para o caminho CANÔNICO do registro: links externos, caminhos
 * custom e formas legadas (`layout=list`) continuam intocados byte a byte,
 * porque um item desses tipos segue o mesmo fluxo de sempre (`custom` retorna
 * o `path` do registro como está; o tipo `url` é RECONSTRUÍDO de `targetUrl`
 * por `buildMenuPath`, que valida http(s): só o `custom` não tem um alvo
 * editável). O seletor Layout do formulário envia `viewLayout`
 * explicitamente (nome do catálogo, `''` para remover); VINDO do seletor ou
 * não, a chave tem precedência sobre o valor do registro, e inválido/vazio
 * não vira parâmetro.
 */
export function prepareMenuFormValues(rawValues, record = {}) {
  const { menuType, targetCategory, targetArticle, targetTag, targetUrl, componentPath, articleOrder, articleList, filterField, viewLayout, ...input } = rawValues;
  if (articleOrder !== undefined && articleOrder !== '' && !ARTICLE_ORDER_KEYS.includes(articleOrder)) throw new ValidationError('Ordem dos artigos inválida.');
  if (articleList !== undefined && articleList !== '' && !ARTICLE_LIST_KEYS.includes(articleList)) throw new ValidationError('Lista de artigos inválida.');
  if (filterField !== undefined && filterField !== '' && !FILTER_FIELD_KEYS.includes(filterField)) throw new ValidationError('Campo de filtro inválido.');
  if (viewLayout !== undefined && viewLayout !== '' && !normalizeViewLayoutName(viewLayout)) throw new ValidationError('Layout da view inválido.');
  // Sem a chave no envio (ex.: payload sem o seletor), o valor atual vem do
  // próprio registro canônico (toMenuFormValues o devolve) — mas só quando o
  // tipo enviado é o mesmo do registro: trocar de tipo não carrega o layout do
  // alvo anterior (a escolha pertence ao alvo; o catálogo é por alvo). O envio
  // explícito do seletor tem precedência, inclusive `''` para remover a
  // escolha.
  const recordLayout = record && record.path !== undefined ? (parseMenuPath(record.path) || {}).viewLayout ?? '' : '';
  const recordType = record && record.path !== undefined ? (parseMenuPath(record.path) || {}).type : undefined;
  const savedLayout = menuType === 'custom' || menuType === 'url'
    ? ''
    : (viewLayout !== undefined ? viewLayout : (recordType === menuType ? recordLayout : ''));
  // `url` NÃO preserva `record.path`: o alvo é editável e `buildMenuPath` valida
  // a URL http(s) — criar um item novo (record sem path) e editar a URL de um
  // existente dependem da reconstrução. Só o `custom` preserva byte a byte.
  // Component (CONTRATO §3): `componentPath` do seletor tem precedência;
  // sem a chave no envio, o path atual do registro canônico é reusado
  // (toMenuFormValues devolve `componentPath`) — o path declarado é
  // reconstruído LITERALMENTE, nunca por coincidência com a view.
  const path = menuType === 'custom'
    ? record.path
    : buildMenuPath({ type: menuType, category: targetCategory, article: targetArticle, tag: targetTag, url: targetUrl, componentPath: componentPath !== undefined ? componentPath : menuType === 'component' ? (parseMenuPath(record.path ?? '') ?? {}).componentPath ?? '' : undefined, articleOrder, articleList, filterField, viewLayout: savedLayout });
  if (!path) throw new ValidationError('Escolha o destino do item de menu (categoria, artigo, tag, componente ou URL http/https).');
  return { ...input, path };
}
