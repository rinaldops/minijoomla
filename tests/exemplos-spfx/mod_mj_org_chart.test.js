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
  assert.equal(manifest.version, '0.1.1');
  const xml = readFileSync(XML_URL, 'utf8');
  for (const match of xml.matchAll(/<field name="([^"]+)"[^>]*default="([^"]*)"/g)) {
    assert.ok(match[1] in module.settings, `settings deve ter ${match[1]}`);
    assert.equal(String(module.settings[match[1]]), match[2], `default de ${match[1]}`);
  }
  assert.deepEqual(module.settingsSchema, [{ name: 'title', type: 'text', label: 'Título próprio da seção (vazio oculta)' }]);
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

test('personPhotoUrl: PictureUrl do perfil vence; senão userphoto.aspx codificado; senão vazio', () => {
  assert.equal(pure.personPhotoUrl('/sites/x', { ...user, pictureUrl: 'https://foto.invalid/p.jpg' }), 'https://foto.invalid/p.jpg');
  assert.equal(pure.personPhotoUrl('/sites/x', user), '/sites/x/_layouts/15/userphoto.aspx?size=M&accountname=eu%40exemplo.invalid');
  assert.equal(pure.personPhotoUrl('/', user), '/_layouts/15/userphoto.aspx?size=M&accountname=eu%40exemplo.invalid');
  assert.equal(pure.personPhotoUrl('/', { displayName: 'Sem conta' }), '');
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
