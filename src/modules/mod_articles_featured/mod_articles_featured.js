import { renderDefault } from './tmpl/default.js';

export const articlesFeaturedModule = {
  name: 'mod_articles_featured', settingsSchema: { limit: 'number' },
  settings: { position: 'sidebar', limit: 3, state: 'ready' },
  render: renderDefault
};
