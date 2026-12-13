import { renderDefault } from './tmpl/default.js';

export const tagsSimilarModule = {
  name: 'mod_tags_similar', settingsSchema: { limit: 'number' },
  settings: { position: 'sidebar', limit: 5, state: 'ready' },
  render: renderDefault
};
