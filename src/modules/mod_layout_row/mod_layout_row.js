import { renderDefault } from './tmpl/default.js';
export const layoutRowModule = { name: 'mod_layout_row', settingsSchema: { columns: 'number', column1: 'string', column2: 'string', column3: 'string', column4: 'string', gap: 'number' }, settings: { position: 'main-bottom', columns: 3, column1: '', column2: '', column3: '', column4: '', gap: 24, state: 'ready' }, render: renderDefault };
