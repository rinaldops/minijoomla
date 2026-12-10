import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const MODULE_URL = new URL('../../extensions/exemplos-spfx/modules/mod_mj_org_chart/module.js', import.meta.url);
const CSS_URL = new URL('../../extensions/exemplos-spfx/media/mod_mj_org_chart/css/org-chart.css', import.meta.url);
const XML_URL = new URL('../../extensions/exemplos-spfx/modules/mod_mj_org_chart/mod_mj_org_chart.xml', import.meta.url);
const PARSER_URL = new URL('../../src/libraries/minijoomla/application/joomla-manifest.js', import.meta.url);

const { parseJoomlaManifest } = await import(PARSER_URL.href);
const module = (await import(MODULE_URL.href)).default;
const pure = await import(MODULE_URL.href);

/* ---------- XML + defaults ---------- */

test('XML válido no parser real e defaults iguais ao settings', () => {
  const manifest = parseJoomlaManifest(readFileSync(XML_URL), {
    baseUrl: '/x/',
    manifestPath: 'modules/mod_mj_org_chart/mod_mj_org_chart.xml'
  });
  assert.equal(manifest.key, 'mod_mj_org_chart');
  assert.equal(manifest.version, '0.3.0');
  const xml = readFileSync(XML_URL, 'utf8');
  for (const match of xml.matchAll(/<field name="([^"]+)"[^>]*default="([^"]*)"/g)) {
    assert.ok(match[1] in module.settings, `settings deve ter ${match[1]}`);
    const expected = match[1] === 'showPhotos' ? true : match[2];
    assert.equal(String(module.settings[match[1]]), String(expected), `default de ${match[1]}`);
  }
  assert.deepEqual(module.settingsSchema, [
    { name: 'title', type: 'text', label: 'Título próprio da seção (vazio oculta)' },
    { name: 'showPhotos', type: 'boolean', label: 'Mostrar fotos' }
  ]);
});

/* ---------- render ---------- */

test('render: raiz com data-mj-module, título default e carregando', () => {
  const html = module.render({});
  assert.match(html, /class="mod-mj-org-chart"/);
  assert.match(html, /data-mj-module="mod_mj_org_chart"/);
  assert.match(html, /<h2 class="mod-mj-org-chart__title">Meu organograma<\/h2>/);
  assert.match(html, /data-role="content"/);
  assert.match(html, /Carregando/);
});

test('render com título vazio não mostra o próprio título', () => {
  const html = module.render({ settings: { title: '' } });
  assert.doesNotMatch(html, /__title/);
});

test('render escapa título com <script>', () => {
  const html = module.render({ settings: { title: '<script>alert(1)</script>' } });
  assert.ok(!/<script>/.test(html));
  assert.match(html, /&lt;script&gt;/);
});

test('render (M4b): data-show-photos reflete o parâmetro', () => {
  assert.match(module.render({}), /data-show-photos="1"/, 'padrão ligado');
  assert.match(module.render({ settings: { showPhotos: false } }), /data-show-photos="0"/);
  assert.match(module.render({ settings: { showPhotos: '0' } }), /data-show-photos="0"/, 'host antigo em string');
  assert.match(module.render({ settings: { showPhotos: '1' } }), /data-show-photos="1"/);
});

/* ---------- funções puras (fixtures fictícias) ---------- */

const user = { displayName: 'Pessoa Exemplo Eu', title: 'Cargo Eu', email: 'eu@exemplo.invalid', profileUrl: 'https://perfil.invalid/eu', account: 'i:0#.f|membership|eu@exemplo.invalid', pictureUrl: '' };
const manager = { displayName: 'Pessoa Exemplo Chefe', title: 'Cargo Chefe', email: 'chefe@exemplo.invalid', profileUrl: 'https://perfil.invalid/chefe', account: 'i:0#.f|membership|chefe@exemplo.invalid', pictureUrl: '' };
const report = { displayName: 'Pessoa Exemplo Neto', title: 'Cargo Neto', email: 'neto@exemplo.invalid', profileUrl: 'https://perfil.invalid/neto', account: 'i:0#.f|membership|neto@exemplo.invalid', pictureUrl: '' };

test('buildTree monta gerentes acima, usuário e subordinados abaixo', () => {
  const tree = pure.buildTree(user, [manager], [report]);
  assert.equal(tree.total, 3);
  assert.equal(tree.managers.length, 1);
  assert.equal(tree.managers[0].displayName, 'Pessoa Exemplo Chefe');
  assert.equal(tree.user.displayName, 'Pessoa Exemplo Eu');
  assert.equal(tree.reports.length, 1);
  assert.equal(tree.reports[0].displayName, 'Pessoa Exemplo Neto');
});

test('buildTree sem usuário devolve null; perfis sem nome são ignorados', () => {
  assert.equal(pure.buildTree(null, [], []), null);
  assert.equal(pure.buildTree({ title: 'sem nome' }, [], []), null);
  const tree = pure.buildTree(user, [{ displayName: '' }, manager], [report]);
  assert.equal(tree.managers.length, 1);
});

test('buildTree limita a 50 pessoas no total', () => {
  const manyManagers = Array.from({ length: 60 }, (_, index) => ({ displayName: `Gerente ${index}`, email: `g${index}@exemplo.invalid` }));
  const manyReports = Array.from({ length: 60 }, (_, index) => ({ displayName: `Report ${index}`, email: `r${index}@exemplo.invalid` }));
  const tree = pure.buildTree(user, manyManagers, manyReports);
  assert.ok(tree.total <= 50, `total ${tree.total} deve ser <= 50`);
  assert.equal(tree.total, 50);
});

test('accountsToFetch corta as contas para caber em 50 sem gastar requisições', () => {
  const fortyManagers = Array.from({ length: 40 }, (_, index) => `i:0#.f|membership|g${index}@exemplo.invalid`);
  const thirtyReports = Array.from({ length: 30 }, (_, index) => `i:0#.f|membership|r${index}@exemplo.invalid`);
  const plan = pure.accountsToFetch(fortyManagers, thirtyReports);
  assert.equal(plan.managers.length, 40);
  assert.equal(plan.reports.length, 9, '50 - 1 usuário - 40 gerentes = 9 subordinados');
  const tiny = pure.accountsToFetch(['a'], []);
  assert.deepEqual(tiny, { managers: ['a'], reports: [] });
});

test('profileProps achata UserProfileProperties e mapProfile lê o REST', () => {
  const props = pure.profileProps([
    { Key: 'DisplayName', Value: 'Pessoa Exemplo Props' },
    { Key: 'Title', Value: 'Cargo Props' },
    { Key: 'PictureUrl', Value: 'https://foto.invalid/p.jpg' }
  ]);
  assert.equal(props.DisplayName, 'Pessoa Exemplo Props');
  const profile = pure.mapProfile({
    AccountName: 'i:0#.f|membership|p@exemplo.invalid',
    DisplayName: 'Pessoa Exemplo 1',
    Title: 'Cargo 1',
    Email: 'p@exemplo.invalid',
    PersonalUrl: 'https://perfil.invalid/p',
    PictureUrl: '',
    ExtendedManagers: ['i:0#.f|membership|g@exemplo.invalid'],
    DirectReports: []
  });
  assert.equal(profile.displayName, 'Pessoa Exemplo 1');
  assert.equal(profile.title, 'Cargo 1');
  assert.equal(profile.profileUrl, 'https://perfil.invalid/p');
  assert.deepEqual(profile.extendedManagers, ['i:0#.f|membership|g@exemplo.invalid']);
  assert.deepEqual(profile.directReports, []);
  const fromProps = pure.mapProfile({ UserProfileProperties: [{ Key: 'DisplayName', Value: 'Pessoa Exemplo Props' }] });
  assert.equal(fromProps.displayName, 'Pessoa Exemplo Props');
});

test('mapProfile SEM segundo argumento nunca herda dados de outro perfil (bloqueante da revisão)', () => {
  /* Payload de gerente que só traz os dados em UserProfileProperties,
   * como o PeopleManager/odata=nometadata costuma devolver. */
  const managerPayload = {
    AccountName: 'i:0#.f|membership|chefe@exemplo.invalid',
    UserProfileProperties: [
      { Key: 'DisplayName', Value: 'Pessoa Exemplo Chefe' },
      { Key: 'Title', Value: 'Cargo Chefe' },
      { Key: 'Email', Value: 'chefe@exemplo.invalid' }
    ]
  };
  const mapped = pure.mapProfile(managerPayload);
  assert.equal(mapped.displayName, 'Pessoa Exemplo Chefe');
  assert.equal(mapped.title, 'Cargo Chefe');
  assert.equal(mapped.email, 'chefe@exemplo.invalid');
  /* O mapa do usuário atual NÃO pode vazar para o card do gerente. */
  const currentUserProps = pure.profileProps([
    { Key: 'DisplayName', Value: 'Pessoa Exemplo Eu' },
    { Key: 'Title', Value: 'Cargo Eu' },
    { Key: 'Email', Value: 'eu@exemplo.invalid' }
  ]);
  assert.equal(mapped.displayName, 'Pessoa Exemplo Chefe');
  assert.notEqual(mapped.displayName, currentUserProps.DisplayName);
  assert.notEqual(mapped.email, currentUserProps.Email);
  /* Payload vazio não mostra nada do usuário atual: sem nome, o buildTree
   * simplesmente ignora a pessoa. */
  const empty = pure.mapProfile({ UserProfileProperties: [] });
  assert.equal(empty.displayName, '');
  const tree = pure.buildTree(user, [empty, pure.mapProfile(managerPayload)], [report]);
  assert.equal(tree.managers.length, 1, 'perfil sem nome é ignorado, não substituído pelo usuário');
  assert.equal(tree.managers[0].displayName, 'Pessoa Exemplo Chefe');
});

test('personPhotoUrl: showPhotos desligado devolve vazia; PictureUrl vence; senão userphoto.aspx codificado; senão vazio', () => {
  assert.equal(pure.personPhotoUrl('/sites/x', user, { showPhotos: false }), '', 'showPhotos=0 nunca devolve foto');
  assert.equal(pure.personPhotoUrl('/sites/x', { ...user, pictureUrl: 'https://foto.invalid/p.jpg' }), 'https://foto.invalid/p.jpg');
  assert.equal(pure.personPhotoUrl('/sites/x', user), '/sites/x/_layouts/15/userphoto.aspx?size=M&accountname=eu%40exemplo.invalid');
  assert.equal(pure.personPhotoUrl('/', user), '/_layouts/15/userphoto.aspx?size=M&accountname=eu%40exemplo.invalid');
  assert.equal(pure.personPhotoUrl('/', { displayName: 'Sem conta' }), '');
  /* codificação: e-mail com caracteres reservados (mesma validação do mod_mj_birthdays) */
  assert.equal(pure.personPhotoUrl('/', { displayName: 'X', email: 'a.b+c@exemplo.invalid' }), '/_layouts/15/userphoto.aspx?size=M&accountname=a.b%2Bc%40exemplo.invalid');
  assert.equal(pure.personPhotoUrl('/', { displayName: 'X', email: "o'neil@exemplo.invalid" }), "/_layouts/15/userphoto.aspx?size=M&accountname=o'neil%40exemplo.invalid", 'encodeURIComponent não escapa apóstrofo, igual ao birthdays');
});

test('treeHtml (fotos, M4b): <img> com userphoto.aspx codificado, alt = nome, loading=lazy', () => {
  const tree = pure.buildTree(user, [manager], [report]);
  const html = pure.treeHtml(tree, '/sites/x');
  assert.match(html, /class="mod-mj-org-chart__photo" src="\/sites\/x\/_layouts\/15\/userphoto\.aspx\?size=M&amp;accountname=eu%40exemplo\.invalid" alt="Pessoa Exemplo Eu" data-role="photo" loading="lazy"/);
  assert.match(html, /accountname=chefe%40exemplo\.invalid/, 'gerente com foto própria');
  assert.match(html, /accountname=neto%40exemplo\.invalid/, 'subordinado com foto própria');
  assert.ok(html.includes('__photo--initials') === false, 'todos com e-mail: sem avatar de iniciais');
  /* alt escapa nome hostil */
  const hostileName = pure.treeHtml(pure.buildTree({ ...user, displayName: '<script>x</script>' }, [], []), '/');
  assert.match(hostileName, /alt="&lt;script&gt;x&lt;\/script&gt;"/);
});

test('treeHtml: pessoa sem e-mail/conta mostra avatar de iniciais', () => {
  const noEmailUser = { displayName: 'Sem Conta Mesmo', title: 'Cargo' };
  const tree = pure.buildTree(noEmailUser, [], [report]);
  const html = pure.treeHtml(tree, '/sites/x');
  assert.match(html, /mod-mj-org-chart__photo--initials[^>]*>SC</, 'usuário sem e-mail ⇒ iniciais');
  assert.match(html, /accountname=neto%40exemplo\.invalid/, 'subordinado com e-mail continua com foto');
  const onlyAvatars = pure.treeHtml(pure.buildTree(noEmailUser, [], [{ displayName: 'Outra Sem Conta' }]), '/sites/x');
  assert.ok(!/userphoto\.aspx/.test(onlyAvatars), 'ninguém com e-mail ⇒ nenhuma <img> de foto');
});

test('treeHtml com showPhotos=false: nenhuma <img>, todos com avatar de iniciais', () => {
  const tree = pure.buildTree(user, [manager], [report]);
  const html = pure.treeHtml(tree, '/sites/x', { showPhotos: false });
  assert.ok(!/<img/.test(html), 'sem <img> de foto');
  assert.ok(!/userphoto\.aspx/.test(html), 'sem URL de userphoto');
  assert.equal((html.match(/mod-mj-org-chart__photo--initials/g) ?? []).length, 3, 'três pessoas, três avatares');
  assert.ok(html.includes('>PE</span>'), 'iniciais derivadas do nome');
});

test('treeHtml: cadeia, destaque do usuário, contagem e links do perfil', () => {
  const tree = pure.buildTree(user, [manager], [report]);
  const html = pure.treeHtml(tree, '/');
  assert.match(html, /mod-mj-org-chart__chain/);
  assert.match(html, /Pessoa Exemplo Chefe/);
  assert.match(html, /mod-mj-org-chart__person--current/);
  assert.match(html, /Subordinados diretos \(1\)/);
  assert.match(html, /href="https:\/\/perfil.invalid\/eu"/);
  assert.match(html, /mod-mj-org-chart__reports/);
  assert.doesNotMatch(html, /<script/);
});

test('treeHtml sem árvore devolve vazio', () => {
  assert.equal(pure.treeHtml(null, '/'), '');
});

test('treeHtml escapa nomes hostis e bloqueia profileUrl javascript:', () => {
  const hostile = { ...user, displayName: '<script>x</script>', profileUrl: 'javascript:alert(1)' };
  const tree = pure.buildTree(hostile, [], []);
  const html = pure.treeHtml(tree, '/');
  assert.ok(!/<script>/.test(html));
  assert.doesNotMatch(html, /href="javascript/);
  assert.match(html, /&lt;script&gt;/);
});

/* ---------- bind com DOM falso (M4b) ---------- */

test('bind (M4b): foto que falha vira avatar de iniciais; limpeza remove o listener', async () => {
  const element = {
    attributes: { 'data-show-photos': '1' },
    listeners: {},
    photos: [],
    getAttribute(name) { return this.attributes[name] ?? null; },
    addEventListener(type, handler) { this.listeners[type] = handler; },
    removeEventListener(type) { delete this.listeners[type]; },
    querySelector(selector) { return selector === '[data-role="content"]' ? content : null; }
  };
  /* <img> de foto com replaceWith artificial e o <span class="__name"> */
  const img = {
    attributes: { 'data-role': 'photo' },
    getAttribute(name) { return this.attributes[name] ?? null; },
    replaceWith(node) { element.photos.push(node); }
  };
  const nameSpan = { textContent: 'Pessoa Exemplo Eu' };
  const content = { innerHTML: '', children: [img], inserted: [] };
  const person = {
    listeners: {},
    querySelector() { return nameSpan; },
    /* o handler usa closest/ownerDocument falsos */
  };
  img.closest = (selector) => (selector === '.mod-mj-org-chart__person' ? person : null);
  person.ownerDocument = {
    createElement(tag) {
      const node = { tagName: tag, attributes: {}, className: '', textContent: '' };
      node.setAttribute = (name, value) => { node.attributes[name] = value; };
      return node;
    }
  };
  const root = { querySelectorAll: () => [element] };
  const cleanup = pure.bindOrgChart(root, { webUrl: '/sites/x' });
  assert.equal(typeof cleanup, 'function');
  assert.ok(element.listeners.error, 'listener error delegado no container');
  assert.equal(element.listeners.error, element.listeners.error);
  /* foto falha ⇒ evento error (capture) troca a <img> pelo avatar */
  element.listeners.error({ target: img });
  assert.equal(element.photos.length, 1, 'img substituída pelo avatar');
  const fallback = element.photos[0];
  assert.equal(fallback.className, 'mod-mj-org-chart__photo mod-mj-org-chart__photo--initials');
  assert.equal(fallback.attributes['aria-hidden'], 'true');
  assert.equal(fallback.textContent, 'PE', 'iniciais do nome do card');
  /* eventName alvo errado é ignorado */
  const other = { attributes: {}, getAttribute: () => null, replaceWith() { throw new Error('não deve'); } };
  element.listeners.error({ target: other });
  /* cleanup remove o listener */
  cleanup();
  assert.equal(element.listeners.error, undefined, 'limpeza remove o listener de error');
});

/* ---------- CSS ---------- */

test('CSS sem url(), @import ou !important; seletores raiz', () => {
  const css = readFileSync(CSS_URL, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!/url\(/i.test(css));
  assert.ok(!/@import/.test(css));
  assert.ok(!/!important/.test(css));
  for (const selector of css.matchAll(/(^|\})\s*([^{}@]+)\{/g)) {
    const names = selector[2].split(',').map((part) => part.trim()).filter(Boolean);
    for (const name of names) assert.ok(name.startsWith('.mod-mj-org-chart'), `seletor ${name} deve começar pela raiz`);
  }
});

/* Regra 2 do lote 4: o organograma não tem <button>/<summary> nem link com
 * visual de botão — só <a> de navegação para o perfil —, portanto não há
 * regra de botão para elevar. Este teste registra a ausência e garante que
 * nenhuma surja com uma classe só. */
test('CSS (M4b): sem regra de botão de classe única (regra 2)', () => {
  const css = readFileSync(CSS_URL, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!/<button|button\s*\{|summary/.test(css), 'sem elemento de botão no CSS do organograma');
  for (const block of css.matchAll(/(^|\})\s*([^{}@]+)\{([^}]*)\}/g)) {
    const selector = block[2].trim();
    if (!/button/i.test(selector)) continue;
    const classCount = selector.split('.').filter((part) => part.trim()).length;
    assert.ok(classCount >= 2, `seletor ${selector} precisaria de ≥ 2 classes`);
  }
});
