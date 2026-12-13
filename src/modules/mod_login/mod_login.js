import { renderDefault } from './tmpl/default.js';
export const loginModule = { name: 'mod_login', settingsSchema: { loginUrl: 'string', loginText: 'string', greeting: 'string', session: 'object' }, settings: { position: 'sidebar', loginText: 'Entrar', greeting: 'Olá', state: 'ready' }, render: renderDefault };
