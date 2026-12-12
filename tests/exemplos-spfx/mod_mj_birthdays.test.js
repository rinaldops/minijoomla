import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const MODULE_URL = new URL('../../extensions/exemplos-spfx/modules/mod_mj_birthdays/module.js', import.meta.url);
const CSS_URL = new URL('../../extensions/exemplos-spfx/media/mod_mj_birthdays/css/birthdays.css', import.meta.url);
const XML_URL = new URL('../../extensions/exemplos-spfx/modules/mod_mj_birthdays/mod_mj_birthdays.xml', import.meta.url);
const PARSER_URL = new URL('../../src/libraries/minijoomla/application/joomla-manifest.js', import.meta.url);

const { parseJoomlaManifest } = await import(PARSER_URL.href);
const module = (await import(MODULE_URL.href)).default;
const pure = await import(MODULE_URL.href);

/* ---------- XML válido no parser real + defaults = settings ---------- */

test('XML válido no parser real e defaults iguais ao settings', () => {
  const manifest = parseJoomlaManifest(readFileSync(XML_URL), {
    baseUrl: '/x/',
    manifestPath: 'modules/mod_mj_birthdays/mod_mj_birthdays.xml'
  });
  assert.equal(manifest.key, 'mod_mj_birthdays');
  assert.equal(manifest.version, '0.4.0');
  for (const [name, value] of Object.entries(defaultsFromManifest())) {
    assert.ok(name in module.settings, `settings deve ter ${name}`);
    assert.equal(String(module.settings[name]), value, `default de ${name}`);
  }
  assert.ok(module.settingsSchema.length >= 16);
  for (const definition of module.settingsSchema) {
    assert.ok(definition.name && definition.type && definition.label, `schema de ${definition.name}`);
  }
});

function defaultsFromManifest() {
  const xml = readFileSync(XML_URL, 'utf8');
  const map = {};
  for (const match of xml.matchAll(/<field name="([^"]+)"[^>]*default="([^"]*)"/g)) map[match[1]] = match[2];
  return map;
}

/* ---------- render ---------- */

test('render cards: raiz com data-mj-module, título e carregando', () => {
  const html = module.render({ settings: { title: 'Aniversários', layout: 'cards' } });
  assert.match(html, /class="mod-mj-birthdays mod-mj-birthdays--cards"/);
  assert.match(html, /data-mj-module="mod_mj_birthdays"/);
  assert.match(html, /<h2 class="mod-mj-birthdays__title">Aniversários<\/h2>/);
  assert.match(html, /data-role="content"/);
  assert.match(html, /Carregando/);
  assert.match(html, /data-list-title="Birthdays"/);
  assert.match(html, /data-number-days="30"/);
  assert.match(html, /data-page-size="6"/);
  assert.match(html, /data-grid-height="600"/);
});

test('render timeline: modificador de layout e defaults do timeline', () => {
  const html = module.render({ settings: { layout: 'timeline' } });
  assert.match(html, /mod-mj-birthdays--timeline/);
  assert.doesNotMatch(html, /mod-mj-birthdays--cards/);
  assert.match(html, /data-today-message="Congratulations !"/);
  assert.match(html, /data-no-message="No Upcoming Birthdays"/);
});

test('render sem título: título próprio omitido', () => {
  const html = module.render({ settings: { layout: 'cards' } });
  assert.ok(!html.includes('__title'), 'sem default de título');
});

/* ---------- escape e XSS ---------- */

test('render escapa título com <script>', () => {
  const html = module.render({ settings: { title: '<script>alert(1)</script>' } });
  assert.ok(!/<script>/.test(html));
  assert.match(html, /&lt;script&gt;/);
});

test('render bloqueia URL javascript: nos parâmetros de imagem', () => {
  const html = module.render({ settings: { todayImage: 'javascript:alert(1)', upcomingImage: 'javascript:alert(2)' } });
  assert.doesNotMatch(html, /data-today-image="javascript/);
  assert.doesNotMatch(html, /data-upcoming-image="javascript/);
  assert.match(html, /data-today-image="#"/);
  assert.match(html, /data-upcoming-image="#"/);
});

test('safeColor aceita apenas formatos válidos', () => {
  assert.equal(pure.safeColor('#abc'), '#abc');
  assert.equal(pure.safeColor('#aabbcc'), '#aabbcc');
  assert.equal(pure.safeColor('rgb(1, 2, 3)'), 'rgb(1, 2, 3)');
  assert.equal(pure.safeColor('rgba(10, 20, 30, 0.5)'), 'rgba(10, 20, 30, 0.5)');
  assert.equal(pure.safeColor('rgba(10, 20, 300, 0.5)'), '', 'fora da faixa');
  assert.equal(pure.safeColor('javascript:alert(1)'), '');
  assert.equal(pure.safeColor('red'), '', 'nome de cor não aceito');
  assert.equal(pure.safeColor('expression(alert(1))'), '');
});

/* ---------- funções puras de data (peculiaridades do original) ---------- */

test('buildBirthdays: janela, virada de ano e ordenação', () => {
  /* hoje fixo em 2026-12-09 (UTC) para o teste ser determinístico */
  const today = new Date('2026-12-09T00:00:00Z');
  const people = [
    { name: 'Pessoa Exemplo 3', email: 'pessoa3@exemplo.invalid', jobTitle: 'Cargo 3', birthdayIso: '1990-12-24T12:00:00Z' },
    { name: 'Pessoa Exemplo 1', email: 'pessoa1@exemplo.invalid', jobTitle: 'Cargo 1', birthdayIso: '1985-12-09T12:00:00Z' },
    { name: 'Pessoa Exemplo 2', email: 'pessoa2@exemplo.invalid', jobTitle: '', birthdayIso: '2000-01-02T12:00:00Z' },
    { name: 'Pessoa Exemplo 9', email: 'pessoa9@exemplo.invalid', jobTitle: '', birthdayIso: '2000-01-20T12:00:00Z' }
  ];
  const rows = pure.buildBirthdays(people, today, 30);
  assert.equal(rows.length, 3, 'pessoa 9 está a 42 dias — fora da janela de 30');
  assert.equal(rows[0].name, 'Pessoa Exemplo 1');
  assert.equal(rows[0].isToday, true);
  assert.equal(rows[0].display, 'TODAY');
  assert.equal(rows[1].name, 'Pessoa Exemplo 3');
  assert.equal(rows[1].daysAhead, 15);
  assert.equal(rows[2].name, 'Pessoa Exemplo 2');
  assert.equal(rows[2].daysAhead, 24);
  assert.ok(/2 de janeiro/.test(rows[2].display), 'virada de ano: 02/01 cai dentro da janela');
  for (const row of rows) {
    if (row !== rows[0]) assert.ok(!/\d{4}/.test(row.display), 'nunca mostra o ano');
  }
});

test('buildBirthdays: 29/02 em ano bissexto mantém 29/02; em comum vira 01/03', () => {
  const leapToday = new Date('2027-12-31T00:00:00Z'); /* 2028 é bissexto */
  const rows = pure.buildBirthdays([{ name: 'Pessoa Exemplo 4', birthdayIso: '1996-02-29T12:00:00Z' }], leapToday, 70);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].month, 2);
  assert.equal(rows[0].day, 29);
  assert.ok(/29 de fevereiro/.test(rows[0].display));

  const commonToday = new Date('2026-02-27T00:00:00Z'); /* 2026 não é bissexto */
  const rowsCommon = pure.buildBirthdays([{ name: 'Pessoa Exemplo 4', birthdayIso: '1996-02-29T12:00:00Z' }], commonToday, 10);
  assert.equal(rowsCommon.length, 1);
  assert.equal(rowsCommon[0].month, 3, '29/02/2026 não existe — cai para 01/03');
  assert.equal(rowsCommon[0].day, 1);
  assert.ok(/1 de março/.test(rowsCommon[0].display));
});

test('parseBirthday rejeita valores inválidos', () => {
  assert.equal(pure.parseBirthday(''), null);
  assert.equal(pure.parseBirthday('não-data'), null);
  assert.equal(pure.parseBirthday('1996-13-45T12:00:00Z'), null);
  assert.deepEqual(pure.parseBirthday('1996-02-29T12:00:00Z'), { year: 1996, month: 2, day: 29 });
});

test('userPhotoUrl codifica o e-mail e aceita base relativa', () => {
  const url = pure.userPhotoUrl('/sites/equipe', 'pessoa editar@exemplo.invalid');
  assert.equal(url, '/sites/equipe/_layouts/15/userphoto.aspx?size=M&accountname=pessoa%20editar%40exemplo.invalid');
  assert.equal(pure.userPhotoUrl('/', 'a@b.invalid'), '/_layouts/15/userphoto.aspx?size=M&accountname=a%40b.invalid');
  assert.equal(pure.userPhotoUrl('/', ''), '', 'sem e-mail ⇒ sem foto');
  assert.equal(pure.initials('Pessoa Exemplo 1'), 'PE');
  assert.equal(pure.initials('Único'), 'Ú');
  assert.equal(pure.initials(''), '?');
});

test('mapListItems mapeia a resposta REST nos nomes configuráveis', () => {
  const payload = { value: [
    { Id: 1, Title: 'Pessoa Exemplo 1', email: 'pessoa1@exemplo.invalid', Birthday: '1985-12-09T12:00:00Z', JobTitle: 'Cargo 1' },
    { Id: 2, Title: '', email: '', Birthday: '1990-01-01T00:00:00Z' },
    { Id: 3, Title: 'Sem data', email: 's@exemplo.invalid' }
  ] };
  const items = pure.mapListItems(payload, 'email', 'Birthday', 'JobTitle');
  assert.equal(items.length, 1);
  assert.deepEqual(items[0], { name: 'Pessoa Exemplo 1', email: 'pessoa1@exemplo.invalid', jobTitle: 'Cargo 1', birthdayIso: '1985-12-09T12:00:00Z' });
});

test('listItemsUrl duplica aspas simples do título e codifica tudo (revisão: apóstrofo)', () => {
  const plain = pure.listItemsUrl('/sites/equipe', 'Birthdays', 'email', 'Birthday', 'JobTitle');
  assert.equal(plain, '/sites/equipe/_api/web/lists/getByTitle(\'Birthdays\')/items?$select=Id%2CTitle%2Cemail%2CBirthday%2CJobTitle&$top=500&$orderby=Birthday%20asc');
  const withApostrophe = pure.listItemsUrl('/', "Anivers'arios", 'email', 'Birthday', 'JobTitle');
  assert.ok(withApostrophe.includes('getByTitle(\'Anivers%27%27arios\')'), 'aspas simples duplicadas e codificadas');
  assert.ok(!/' Anivers/.test(withApostrophe), 'nenhum apóstrofo cru na URL');
  const custom = pure.listItemsUrl('/x', 'Datas', 'conta', 'DataNasc', 'Funcao');
  assert.ok(custom.includes('Id%2CTitle%2Cconta%2CDataNasc%2CFuncao'));
  assert.ok(custom.includes('&$orderby=DataNasc%20asc'));
});

/* ---------- CSS ---------- */

test('CSS sem url(), @import ou !important; seletores raiz', () => {
  const css = readFileSync(CSS_URL, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!/url\(/i.test(css), 'sem url() no CSS (imagens vêm inline)');
  assert.ok(!/@import/.test(css));
  assert.ok(!/!important/.test(css));
  for (const selector of css.matchAll(/(^|\})\s*([^{}@]+)\{/g)) {
    const names = selector[2].split(',').map((part) => part.trim()).filter(Boolean);
    for (const name of names) assert.ok(name.startsWith('.mod-mj-birthdays'), `seletor ${name} deve começar pela raiz`);
  }
});

test('regra 2 do lote 4 — botão "Carregar mais" com ≥ 2 classes', () => {
  /* O template tem `.camap-v3-template button` (0,1,1); regra com uma classe
   * (0,1,0) PERDE. O botão é prefixado pela raiz e define o próprio visual. */
  const css = readFileSync(CSS_URL, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const selector of ['.mod-mj-birthdays__more', '.mod-mj-birthdays__more:hover']) {
    assert.ok(css.includes(`.mod-mj-birthdays ${selector}`), `regra ${selector} prefixada pela raiz (≥ 2 classes)`);
  }
  assert.ok(!/(^|\n|,)\s*\.mod-mj-birthdays__more[^,{]*\{/.test(css.replace(/\.mod-mj-birthdays \.mod-mj-birthdays__more/g, '')), 'nenhuma regra do botão sem prefixo');
});

test('CSS: botão lê as variáveis padrão --mj-button-… com o valor anterior como reserva (padronização 12/12)', () => {
  /* Padrões = exatamente os valores de HEAD (git show); sem nenhuma opção do
   * grupo "Botões" preenchida, o visual não muda. */
  const css = readFileSync(CSS_URL, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(css, /\.mod-mj-birthdays \.mod-mj-birthdays__more\{[^}]*border:1px solid var\(--mj-button-border-color,var\(--mj-line,#d9dee5\)\);/, 'borda por variável');
  assert.match(css, /\.mod-mj-birthdays \.mod-mj-birthdays__more\{[^}]*background:var\(--mj-button-bg,var\(--mj-surface,#ffffff\)\);/, 'fundo por variável');
  assert.match(css, /\.mod-mj-birthdays \.mod-mj-birthdays__more\{[^}]*color:var\(--mj-button-color,var\(--mj-ink,#1f2933\)\);/, 'texto por variável');
  assert.match(css, /\.mod-mj-birthdays \.mod-mj-birthdays__more\{[^}]*border-radius:var\(--mj-button-radius,16px\);/, 'raio por variável');
  assert.match(css, /\.mod-mj-birthdays \.mod-mj-birthdays__more\{[^}]*font-size:var\(--mj-button-font-size,13px\);/, 'letra por variável');
  assert.match(css, /\.mod-mj-birthdays \.mod-mj-birthdays__more\{[^}]*font-weight:var\(--mj-button-font-weight,400\);/, 'peso por variável');
  assert.match(css, /\.mod-mj-birthdays \.mod-mj-birthdays__more\{[^}]*text-transform:var\(--mj-button-text-transform,none\);/, 'caixa por variável');
  assert.match(css, /\.mod-mj-birthdays \.mod-mj-birthdays__more:hover\{[^}]*background:var\(--mj-button-hover-bg,var\(--mj-surface,#ffffff\)\);/, 'fundo do hover por variável');
  assert.match(css, /\.mod-mj-birthdays \.mod-mj-birthdays__more:hover\{[^}]*border-color:var\(--mj-button-hover-color,var\(--mj-accent,#0b6e4f\)\);/, 'borda do hover por variável');
  assert.match(css, /\.mod-mj-birthdays \.mod-mj-birthdays__more:hover\{[^}]*color:var\(--mj-button-hover-color,var\(--mj-accent,#0b6e4f\)\);/, 'texto do hover por variável');
  assert.doesNotMatch(css, /--mj-button-[a-z-]+\s*:/, 'nenhuma custom property declarada no CSS');
});

/* ---------- settingsSchema/defaults de cores e imagens ---------- */

test('resolveSettings normaliza tudo com limites', () => {
  const resolved = pure.resolveSettings({ numberDays: '999', pageSize: '1', gridHeight: '1234', layout: 'estranho', todayBirthdaysColor: '#ff0000' });
  assert.equal(resolved.numberDays, 60);
  assert.equal(resolved.pageSize, 6);
  assert.equal(resolved.gridHeight, 800);
  assert.equal(resolved.layout, 'cards');
  assert.equal(resolved.todayBirthdaysColor, '#ff0000');
  assert.equal(resolved.upcomingBirthdaysColor, '', 'default vazio');
});
