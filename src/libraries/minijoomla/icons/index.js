/*
 * Biblioteca de ícones do MiniJoomla (0.19.0): Fluent UI System Icons
 * (variante regular, 24px, MIT — Microsoft), com curadoria gerada por
 * scripts/generate-icons-library.js em `icons/icons.js`.
 *
 * `renderIcon` é a ÚNICA forma de materializar um ícone: devolve o SVG
 * pronto para `<svg … fill="currentColor">` e nada mais. Nome fora da
 * biblioteca ⇒ string vazia — nenhum dado vindo do usuário entra no SVG
 * além da escolha do nome (nunca paths, atributos ou HTML arbitrários).
 * Esse é o mesmo contrato exposto aos módulos como `context.icon`
 * (docs/EXTENSOES.md, seção "Ícones (0.19.0)").
 */
import { ICONS, ICONS_VERSION } from './icons.js';
import { escapeHtml } from '../security/sanitize.js';

const ICONS_BY_NAME = new Map(ICONS.map((icon) => [icon.name, icon]));

export { ICONS, ICONS_VERSION };

/* Catálogo plano para o seletor do painel: { name, label, keywords }. */
export function iconCatalog() {
  return ICONS.map(({ name, label, keywords }) => ({ name, label, keywords }));
}

/* Nome existe na biblioteca? (validação de parâmetros/attribs, nunca renderiza). */
export function isKnownIcon(name) {
  return typeof name === 'string' && ICONS_BY_NAME.has(name);
}

function sizeAttribute(size) {
  if (size === undefined || size === null) return '';
  const number = Number(size);
  if (!Number.isFinite(number) || number <= 0 || number > 512) return '';
  return ` width="${escapeHtml(String(number))}" height="${escapeHtml(String(number))}"`;
}

/*
 * SVG seguro do ícone `name` (24px, viewBox 0 0 24 24, fill
 * currentColor). `title` (texto alternativo) quando informado vira
 * `<title>` + `role="img"`; sem título o SVG é decorativo
 * (`aria-hidden="true"`), herdando a cor do texto ao redor.
 * Nome desconhecido ⇒ ''.
 */
export function renderIcon(name, { size, title } = {}) {
  const icon = ICONS_BY_NAME.get(String(name ?? ''));
  if (!icon) return '';
  const paths = icon.paths.map((path) => `<path d="${escapeHtml(path)}"/>`).join('');
  if (title !== undefined && title !== null && String(title).trim() !== '') {
    return `<svg viewBox="0 0 24 24"${sizeAttribute(size)} fill="currentColor" role="img" focusable="false"><title>${escapeHtml(String(title))}</title>${paths}</svg>`;
  }
  return `<svg viewBox="0 0 24 24"${sizeAttribute(size)} fill="currentColor" aria-hidden="true" focusable="false">${paths}</svg>`;
}
