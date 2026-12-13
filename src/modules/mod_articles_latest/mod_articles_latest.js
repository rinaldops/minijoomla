import { renderDefault } from './tmpl/default.js';

export const articlesLatestModule = {
  name: 'mod_articles_latest', settingsSchema: { limit: 'number' },
  settings: { position: 'sidebar', limit: 5, state: 'ready' },
  render: renderDefault
};
