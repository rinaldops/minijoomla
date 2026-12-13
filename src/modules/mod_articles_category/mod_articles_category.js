import { renderDefault } from './tmpl/default.js';

export const articlesCategoryModule = {
  name: 'mod_articles_category', settingsSchema: { limit: 'number', category: 'string' },
  settings: { position: 'content', limit: 5, state: 'ready' },
  render: renderDefault
};
