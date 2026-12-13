import { renderDefault } from './tmpl/default.js';

export const articlesNewsModule = {
  name: 'mod_articles_news', settingsSchema: { limit: 'number' },
  settings: { position: 'sidebar', limit: 3, state: 'ready' },
  render: renderDefault
};
