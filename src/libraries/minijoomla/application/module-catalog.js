/*
 * Catálogo administrativo dos tipos de módulo (equivalente funcional à
 * tela "Selecionar um tipo de módulo" do com_modules). Metadados e
 * parâmetros declarados são dados puros; o código de renderização dos
 * módulos continua em src/modules/ e não é importado pelo painel.
 */
import { BUILTIN_MODULE_KEYS } from './extension-input.js';
import { canonicalModuleKey } from './module-keys.js';
import { ValidationError } from '../core/contracts.js';
import { normalizeParamDefinitions, parseJsonObject } from './declared-params.js';

const limit = (fallback) => ({ name: 'limit', type: 'number', label: 'Quantidade de itens', min: 1, max: 50, default: fallback });

export const BUILTIN_MODULE_TYPES = Object.freeze([
  { key: 'mod_articles_latest', title: 'Artigos — Mais recentes', description: 'Lista os artigos publicados mais recentes.', params: [limit(5)] },
  { key: 'mod_articles_category', title: 'Artigos — Categoria', description: 'Lista artigos de uma categoria.', params: [limit(5), { name: 'category', type: 'text', label: 'Alias da categoria', default: '' }] },
  { key: 'mod_articles_news', title: 'Artigos — Destaques', description: 'Exibe artigos em destaque.', params: [limit(3)] },
  { key: 'mod_articles_featured', title: 'Artigos — Destaque com imagem', description: 'Exibe artigos em destaque com imagem e resumo.', params: [limit(3)] },
  { key: 'mod_tags_similar', title: 'Tags — Similares', description: 'Artigos relacionados pelas tags do artigo atual.', params: [limit(5)] },
  { key: 'mod_tags_popular', title: 'Tags — Populares', description: 'Nuvem/lista das tags mais usadas.', params: [] },
  { key: 'mod_articles_archive', title: 'Artigos — Arquivados', description: 'Lista de meses com artigos publicados.', params: [limit(12)] },
  { key: 'mod_custom', title: 'HTML personalizado', description: 'Bloco de HTML sanitizado definido pelo administrador.', params: [{ name: 'title', type: 'text', label: 'Título exibido (se ausente, usa o título do módulo)', default: '' }, { name: 'html', type: 'textarea', label: 'Conteúdo HTML', default: '' }] },
  { key: 'mod_login', title: 'Login / sessão', description: 'Mostra o usuário da sessão do host ou um link de entrada; nunca coleta senha.', params: [{ name: 'loginUrl', type: 'text', label: 'URL de entrada', default: '' }, { name: 'loginText', type: 'text', label: 'Texto do link', default: 'Entrar' }, { name: 'greeting', type: 'text', label: 'Saudação', default: 'Olá' }] },
  { key: 'mod_articles_categories', title: 'Artigos — Categorias', description: 'Lista de categorias (mod_articles_categories).', params: [{ name: 'parent', type: 'text', label: 'ID da categoria pai (vazio = raiz)', default: '' }, { name: 'maxLevel', type: 'number', label: 'Níveis', min: 1, max: 10, default: 1 }, { name: 'showCount', type: 'checkbox', label: 'Mostrar contagem', default: false }] },
  { key: 'mod_related_items', title: 'Artigos — Relacionados', description: 'Artigos com tags ou palavras-chave em comum com o artigo atual.', params: [limit(5), { name: 'showDate', type: 'checkbox', label: 'Mostrar data', default: false }] },
  { key: 'mod_footer', title: 'Rodapé — Direitos autorais', description: 'Copyright com ano e nome do site.', params: [{ name: 'siteName', type: 'text', label: 'Nome do site', default: '' }, { name: 'text', type: 'text', label: 'Texto adicional', default: '' }] },
  { key: 'mod_articles', title: 'Artigos', description: 'Lista genérica de artigos por categoria e ordenação.', params: [limit(5), { name: 'category', type: 'text', label: 'Alias da categoria', default: '' }, { name: 'ordering', type: 'select', label: 'Ordenação', options: ['recent', 'oldest', 'title'], default: 'recent' }, { name: 'showDate', type: 'checkbox', label: 'Mostrar data', default: false }] },
  { key: 'mod_search', title: 'Busca', description: 'Formulário de busca do site.', params: [{ name: 'label', type: 'text', label: 'Rótulo do campo', default: 'Buscar' }, { name: 'buttonText', type: 'text', label: 'Texto do botão', default: 'Buscar' }] },
  // 0.22.0: o menu principal vira tipo selecionável, como o mod_menu do
  // Joomla. Os parâmetros são os mesmos do pacote mod_menu de sempre.
  { key: 'mod_menu', title: 'Menu', description: 'Menu hierárquico do site (itens do gerenciador de menus)', params: [
    { name: 'startLevel', type: 'number', label: 'Nível inicial', min: 1, default: 1 },
    { name: 'endLevel', type: 'number', label: 'Nível final', min: 0, default: 0 },
    { name: 'showAllChildren', type: 'checkbox', label: 'Mostrar todos os filhos', default: true }
  ] },
  // 0.24.0: os breadcrumbs viram tipo selecionável, com o mesmo desenho que
  // o menu ganhou na 0.22.0. Os parâmetros são os mesmos do pacote
  // mod_breadcrumbs de sempre.
  { key: 'mod_breadcrumbs', title: 'Breadcrumbs', description: 'Trilha de navegação do site.', params: [
    { name: 'showHome', type: 'checkbox', label: 'Mostrar início', default: true },
    { name: 'showLast', type: 'checkbox', label: 'Mostrar último item', default: true },
    { name: 'separator', type: 'text', label: 'Separador', default: '' }
  ] },
  // Linha de colunas (0.21.0): divide a posição em 2 a 4 colunas iguais; cada coluna vira uma posição
  // com o nome escolhido. Contrato em ../modules/layout-row.js e docs/PLANO-LINHA-DE-COLUNAS.md.
  { key: 'mod_layout_row', title: 'Linha de colunas', description: 'Divide a largura da posição em 2 a 4 colunas iguais; cada coluna vira uma posição nova, com o nome escolhido, onde outros módulos podem ser publicados.', params: [
    { name: 'columns', type: 'number', label: 'Número de colunas (2 a 4)', min: 2, max: 4, default: 3 },
    { name: 'column1', type: 'text', label: 'Nome da coluna 1', default: '' },
    { name: 'column2', type: 'text', label: 'Nome da coluna 2', default: '' },
    { name: 'column3', type: 'text', label: 'Nome da coluna 3 (usado com 3 ou 4 colunas)', default: '' },
    { name: 'column4', type: 'text', label: 'Nome da coluna 4 (usado com 4 colunas)', default: '' },
    { name: 'gap', type: 'number', label: 'Espaço entre colunas (px)', min: 0, max: 80, default: 24 }
  ] }
].map((type) => Object.freeze({ ...type, builtin: true, params: normalizeParamDefinitions(type.params) })));

// A chave canônica (docs/PLANO-PADRONIZACAO-NOMES.md, seção 3.1) é o nome da
// pasta do Joomla: a própria chave é a pasta em NATIVE_MODULE_PACKAGES.
// Menu (0.22.0) and breadcrumbs (0.24.0) are selectable admin types AND
// packages here — the entries come from BUILTIN_MODULE_TYPES now; the number
// of generated native manifests does not change. Histórico: as chaves
// persistidas antigas (kebab) continuam válidas pela tabela de
// correspondência (module-keys.js), aplicada em todas as entradas de dados.
export const NATIVE_MODULE_PACKAGES = Object.freeze([
  ...BUILTIN_MODULE_TYPES.map((type) => Object.freeze({ ...type, folder: type.key }))
]);

/*
 * Allowlist alinhada às 9 tags realmente aceitas pela validação do
 * serviço (admin-service.js, linha `headerTag inválida`) e pelo runtime
 * público (HEADER_TAGS em src/libraries/minijoomla/modules/dynamic-modules.js e
 * src/libraries/minijoomla/modules/content-runtime.js).
 *
 * Posicionamento do módulo (0.20.0): margens, alinhamento e largura dentro
 * da posição. Tudo opcional — vazio em tudo significa "sem invólucro", com
 * HTML idêntico ao das versões anteriores. As margens e a largura são
 * números validados (nunca texto livre no style inline); o alinhamento é
 * enumeração fechada.
 */
export const MODULE_ADVANCED_PARAMS = normalizeParamDefinitions([
  { name: 'moduleClass', type: 'text', label: 'Classe CSS do módulo', default: '' },
  { name: 'headerTag', type: 'select', label: 'Tag do título', options: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'div', 'span', 'p'], default: 'h2' },
  { name: 'headerClass', type: 'text', label: 'Classe CSS do título', default: '' },
  { name: 'moduleMarginTop', type: 'number', label: 'Margem superior (px)', min: 0, max: 400 },
  { name: 'moduleMarginRight', type: 'number', label: 'Margem direita (px)', min: 0, max: 400 },
  { name: 'moduleMarginBottom', type: 'number', label: 'Margem inferior (px)', min: 0, max: 400 },
  { name: 'moduleMarginLeft', type: 'number', label: 'Margem esquerda (px)', min: 0, max: 400 },
  { name: 'moduleAlign', type: 'select', label: 'Alinhamento na posição', options: [
    { value: '', label: 'Padrão' },
    { value: 'left', label: 'Esquerda' },
    { value: 'center', label: 'Centralizado' },
    { value: 'right', label: 'Direita' }
  ] },
  { name: 'moduleWidth', type: 'number', label: 'Largura na posição (%)', min: 10, max: 100 },
  // Grupo "Botões" (0.22.0, seção 4.1 da Padronização): cores, letra e borda
  // dos botões do módulo, como variáveis CSS no invólucro. Sem `default` —
  // vazio é "usar o padrão do módulo ou do template" e nunca uma cor fixa.
  { name: 'moduleButtonBackground', type: 'color', label: 'Botões — cor de fundo' },
  { name: 'moduleButtonText', type: 'color', label: 'Botões — cor do texto' },
  { name: 'moduleButtonHoverBackground', type: 'color', label: 'Botões — fundo ao passar o mouse' },
  { name: 'moduleButtonHoverText', type: 'color', label: 'Botões — texto ao passar o mouse' },
  { name: 'moduleButtonActiveBackground', type: 'color', label: 'Botões — fundo do botão ativo ou selecionado' },
  { name: 'moduleButtonActiveText', type: 'color', label: 'Botões — texto do botão ativo ou selecionado' },
  { name: 'moduleButtonBorderColor', type: 'color', label: 'Botões — cor da borda' },
  { name: 'moduleButtonRadius', type: 'number', label: 'Botões — raio dos cantos (px)', min: 0, max: 40 },
  { name: 'moduleButtonFontSize', type: 'number', label: 'Botões — tamanho da letra (px)', min: 10, max: 32 },
  { name: 'moduleButtonFontWeight', type: 'select', label: 'Botões — peso da letra', options: [
    { value: '', label: 'Padrão' },
    { value: 'normal', label: 'Normal' },
    { value: 'bold', label: 'Negrito' }
  ] },
  { name: 'moduleButtonTextTransform', type: 'select', label: 'Botões — caixa da letra', options: [
    { value: '', label: 'Padrão' },
    { value: 'none', label: 'Normal' },
    { value: 'uppercase', label: 'MAIÚSCULAS' }
  ] }
]);

export const MODULE_CLASS_PATTERN = /^[a-zA-Z0-9_ -]{0,120}$/;

if (BUILTIN_MODULE_TYPES.length !== BUILTIN_MODULE_KEYS.length) throw new Error('Catálogo de módulos nativos desatualizado.');

/* Junta tipos nativos com módulos registrados (`type === 'Module'`), cujos
 * parâmetros vêm do manifesto persistido. A chave antiga `articles-featured`
 * pode existir como extensão registrada legada: o nome de exibição dela
 * prevalece sobre o nativo `mod_articles_featured`, mantendo o contrato
 * anterior de posse do tipo. */
export function moduleTypeCatalog(extensions = []) {
  if (!Array.isArray(extensions)) throw new ValidationError('Catálogo de módulos deve ser uma lista.');
  const registered = extensions.filter((row) => row?.type === 'Module').map((row) => {
    const manifest = parseJsonObject(row.manifestJson, { strict: true, field: 'manifestJson' });
    const params = normalizeParamDefinitions(manifest.params);
    return Object.freeze({ key: row.key, title: row.title || row.key, description: String(manifest.description ?? ''), params, builtin: false, enabled: row.enabled !== false, version: String(manifest.version ?? '') });
  });
  const legacyFeatured=registered.some(row=>row.key==='articles-featured');
  return [...BUILTIN_MODULE_TYPES.filter(row=>row.key!=='mod_articles_featured'||!legacyFeatured), ...registered.filter((row) => !BUILTIN_MODULE_KEYS.includes(row.key)||row.key==='articles-featured')];
}

export function findModuleType(catalog, key) {
  const canonical = canonicalModuleKey(key);
  return catalog.find((type) => type.key === canonical || type.key === key) ?? null;
}
