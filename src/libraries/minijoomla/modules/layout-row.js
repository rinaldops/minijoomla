/*
 * Linha de colunas (MiniJoomla 0.21.0) — contrato compartilhado entre o site
 * (dynamic-modules.js, index.js, mod_layout_row) e o painel (admin-service,
 * admin-extensions-service). Funções puras, sem dependência do painel, para
 * que o pacote "somente site" continue independente.
 *
 * Uma Linha de colunas é um módulo nativo (`layout-row`) publicado numa
 * posição do template; cada uma das suas 2 a 4 colunas vira uma posição nova,
 * com o nome escolhido no painel. Ver docs/PLANO-LINHA-DE-COLUNAS.md e
 * docs/CONTRATOS.md ("Linha de colunas e posições dinâmicas").
 */
export const LAYOUT_ROW_KEY = 'layout-row';
export const LAYOUT_ROW_MIN_COLUMNS = 2;
export const LAYOUT_ROW_MAX_COLUMNS = 4;
export const LAYOUT_ROW_DEFAULT_GAP = 24;
export const LAYOUT_ROW_MAX_GAP = 80;
export const LAYOUT_ROW_RESERVED_NAMES = Object.freeze(['sidebar', 'content', 'component']);

const COLUMN_NAME = /^[a-z][a-z0-9-]{1,39}$/;
const UNSAFE_NAMES = new Set(['constructor', 'prototype']);

/* Nome de coluna: minúsculas, dígitos e hífen, começa com letra, 2 a 40
 * caracteres. Seguro em atributo HTML e seletor CSS sem escape. */
export function isLayoutRowColumnName(value) {
  return typeof value === 'string' && COLUMN_NAME.test(value)
    && !UNSAFE_NAMES.has(value) && !LAYOUT_ROW_RESERVED_NAMES.includes(value);
}

/* Número de colunas: inteiro de 2 a 4; 0 quando inválido. */
export function layoutRowColumnCount(settings) {
  const count = Number(settings?.columns);
  return Number.isInteger(count) && count >= LAYOUT_ROW_MIN_COLUMNS && count <= LAYOUT_ROW_MAX_COLUMNS ? count : 0;
}

/* Os N primeiros nomes declarados (`column1`..`column4`), aparados; '' quando ausente. */
export function layoutRowDeclaredNames(settings) {
  const count = layoutRowColumnCount(settings);
  return Array.from({ length: count }, (_, index) => {
    const value = settings?.[`column${index + 1}`];
    return typeof value === 'string' ? value.trim() : '';
  });
}

/* Nomes para o site: o inválido vira null (célula vazia que mantém o espaço). */
export function layoutRowColumns(settings) {
  return layoutRowDeclaredNames(settings).map((name) => (isLayoutRowColumnName(name) ? name : null));
}

/*
 * Colunas válidas a partir do `settingsJson` gravado, SEM lançar: JSON inválido
 * ou que não seja objeto = nenhuma coluna. Para os caminhos de LEITURA do painel
 * (catálogo de posições, lista, pré-visualização, unicidade contra OUTRAS linhas):
 * uma linha corrompida por gravação externa não pode derrubar as telas dos
 * outros módulos — a mesma tolerância do site (`safeParseSettings`). As
 * gravações da própria linha continuam estritas.
 */
export function layoutRowColumnsFromJson(settingsJson) {
  let settings = settingsJson;
  if (typeof settingsJson === 'string') {
    try { settings = JSON.parse(settingsJson); } catch { return []; }
  }
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return [];
  return layoutRowColumns(settings).filter((name) => name !== null);
}

/* Espaço entre colunas em px: inteiro de 0 a 80; padrão 24. */
export function layoutRowGap(settings) {
  const raw = settings?.gap;
  const gap = raw === '' || raw === null || raw === undefined ? NaN : Number(raw);
  return Number.isFinite(gap) && gap >= 0 && gap <= LAYOUT_ROW_MAX_GAP ? Math.round(gap) : LAYOUT_ROW_DEFAULT_GAP;
}

/* Estilo inline da grade, gerado só a partir de números validados. */
export function layoutRowGridStyle(count, gap) {
  const columns = Number.isInteger(count) && count >= LAYOUT_ROW_MIN_COLUMNS && count <= LAYOUT_ROW_MAX_COLUMNS ? count : LAYOUT_ROW_MIN_COLUMNS;
  const space = Number.isInteger(gap) && gap >= 0 && gap <= LAYOUT_ROW_MAX_GAP ? gap : LAYOUT_ROW_DEFAULT_GAP;
  return `display:grid;grid-template-columns:repeat(${columns},minmax(0,1fr));column-gap:${space}px`;
}

/*
 * Problemas de configuração de uma linha, para o painel. Lista vazia = válida.
 * `templatePositions`: posições do núcleo e de todos os templates registrados.
 * `otherRowNames`: colunas de todas as OUTRAS linhas (qualquer estado).
 */
export function layoutRowSettingsProblems(settings, { templatePositions = [], otherRowNames = [] } = {}) {
  const count = layoutRowColumnCount(settings);
  if (!count) return [`Escolha de ${LAYOUT_ROW_MIN_COLUMNS} a ${LAYOUT_ROW_MAX_COLUMNS} colunas.`];
  const template = new Set(templatePositions);
  const others = new Set(otherRowNames);
  const seen = new Set();
  const problems = [];
  layoutRowDeclaredNames(settings).forEach((name, index) => {
    const label = `coluna ${index + 1}`;
    if (!name) problems.push(`Informe o nome da ${label}.`);
    else if (LAYOUT_ROW_RESERVED_NAMES.includes(name)) problems.push(`O nome "${name}" (${label}) é reservado pelo MiniJoomla.`);
    else if (template.has(name)) problems.push(`O nome "${name}" (${label}) já é uma posição do template.`);
    else if (!isLayoutRowColumnName(name)) problems.push(`Nome da ${label} inválido: use letras minúsculas, dígitos e hífen, começando com letra (2 a 40 caracteres).`);
    else if (seen.has(name)) problems.push(`O nome "${name}" está repetido nesta linha.`);
    else if (others.has(name)) problems.push(`O nome "${name}" já é usado por outra Linha de colunas.`);
    if (name) seen.add(name);
  });
  return problems;
}
