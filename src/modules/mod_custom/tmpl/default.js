import { sanitizeEditorHtml } from '../../../libraries/minijoomla/security/sanitize.js';
import { heading, stateMessage } from '../../../libraries/minijoomla/modules/content-runtime.js';

/* `mod_custom`: o HTML administrativo vem do editor TinyMCE (campo richtext
 * customHtmlBody da configuração do site) — 0.17.31b: a formatação feita no
 * editor precisa aparecer no site, então passa pelo sanitizeEditorHtml, que
 * aceita as propriedades de formatação de texto e mantém o contrato exclusivo
 * de imagens (float/width/margens). */
export const customHtmlModule = {
  name: 'custom-html', settingsSchema: { title: 'string', html: 'string' },
  settings: { position: 'sidebar', state: 'ready', html: '' },
  render({ state = 'ready', settings = {}, message, ...chrome } = {}) {
    const status = stateMessage(state, message); if (status) return status;
    const html = sanitizeEditorHtml(settings?.html ?? '');
    if (!html.trim()) return '<p class="module-empty" role="status">Nenhum conteúdo configurado.</p>';
    const displayedTitle = settings?.title === '' ? '' : settings?.title || chrome.moduleTitle;
    const title = displayedTitle ? heading(displayedTitle, { ...chrome, moduleTitle: displayedTitle }) : '';
    return `<section class="module module-custom-html">${title}<div class="custom-html">${html}</div></section>`;
  }
};

export default customHtmlModule;
