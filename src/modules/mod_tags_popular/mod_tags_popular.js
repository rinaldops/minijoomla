import { renderDefault } from './tmpl/default.js';

export const tagsPopularModule = {
  name: 'mod_tags_popular', settingsSchema: {},
  settings: { position: 'sidebar', state: 'ready' },
  render: renderDefault
};
