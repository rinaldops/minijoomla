import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const MODULE_URL = new URL('../../extensions/exemplos-spfx/modules/mod_mj_group_viewer/module.js', import.meta.url);
const CSS_URL = new URL('../../extensions/exemplos-spfx/media/mod_mj_group_viewer/css/group-viewer.css', import.meta.url);
const XML_URL = new URL('../../extensions/exemplos-spfx/modules/mod_mj_group_viewer/mod_mj_group_viewer.xml', import.meta.url);
const PARSER_URL = new URL('../../src/libraries/minijoomla/application/joomla-manifest.js', import.meta.url);

const { parseJoomlaManifest } = await import(PARSER_URL.href);
const module = (await import(MODULE_URL.href)).default;
const pure = await import(MODULE_URL.href);

/* ---------- XML + defaults ---------- */

test('XML válido no parser real e defaults iguais ao settings', () => {
  const manifest = parseJoomlaManifest(readFileSync(XML_URL), {
    baseUrl: '/x/',
    manifestPath: 'modules/mod_mj_group_viewer/mod_mj_group_viewer.xml'
  });
  assert.equal(manifest.key, 'mod_mj_group_viewer');
  assert.equal(manifest.version, '0.4.0');
  const xml = readFileSync(XML_URL, 'utf8');
  const defaults = {};
  for (const match of xml.matchAll(/<field name="([^"]+)"[^>]*default="([^"]*)"/g)) defaults[match[1]] = match[2];
  assert.ok('title' in defaults && 'description' in defaults);
  assert.equal(module.settings.title, defaults.title);
  assert.equal(module.settings.description, defaults.description);
  assert.equal(module.settingsSchema.length, 2);
});

/* ---------- render ---------- */

test('render: raiz data-mj-module, título/descrição quando configurados, carregando', () => {
  const html = module.render({ settings: { title: 'Grupos do time', description: 'Consulte seus grupos' } });
  assert.match(html, /class="mod-mj-group-viewer"/);
  assert.match(html, /data-mj-module="mod_mj_group_viewer"/);
  assert.match(html, /Grupos do time/);
  assert.match(html, /Consulte seus grupos/);
  assert.match(html, /data-role="content"/);
  assert.match(html, /Carregando/);
});

test('render sem título/descrição: nada além do conteúdo', () => {
  const html = module.render({});
  assert.doesNotMatch(html, /__title/);
  assert.doesNotMatch(html, /__description/);
});

test('render escapa título e descrição hostis', () => {
  const html = module.render({ settings: { title: '<script>a</script>', description: '"quoted" & <b>' } });
  assert.ok(!/<script>/.test(html));
  assert.doesNotMatch(html, /<b>/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /&quot;quoted&quot;/);
});

/* ---------- funções puras: filtro ---------- */

const groups = [
  { id: 1, title: 'Administradores do Site', description: 'Controle total', owner: 'Pessoa Exemplo 1' },
  { id: 2, title: 'Membros da Equipe', description: '', owner: 'Pessoa Exemplo 2' },
  { id: 3, title: 'Comunicação & Marketing', description: 'Grupo de comunicação', owner: 'Pessoa Exemplo 3' }
];

test('filterGroupsClientSide não diferencia maiúsculas nem acentos', () => {
  assert.equal(pure.filterGroupsClientSide(groups, '').length, 3, 'vazio mostra todos');
  assert.equal(pure.filterGroupsClientSide(groups, 'Membros').length, 1);
  assert.equal(pure.filterGroupsClientSide(groups, 'MEMBROS').length, 1, 'maiúsculas');
  assert.equal(pure.filterGroupsClientSide(groups, 'comunicacao').length, 1, 'sem acento acha "Comunicação"');
  assert.equal(pure.filterGroupsClientSide(groups, 'COMUNICAÇÃO').length, 1, 'com acento também acha');
  assert.equal(pure.filterGroupsClientSide(groups, 'não-existe').length, 0);
});

test('normalizeSearch remove acentos e caixa', () => {
  assert.equal(pure.normalizeSearch('ÁÉÍÓÚ Ção'), 'aeiou cao');
  assert.equal(pure.normalizeSearch(' ESPACO  '), 'espaco');
});

/* ---------- funções puras: mapeamento REST ---------- */

test('mapGroupsPayload e mapUsersPayload mapeiam a resposta', () => {
  const mapped = pure.mapGroupsPayload({ value: [
    { Id: 1, Title: 'Administradores do Site', Description: 'Controle total', OwnerTitle: 'Pessoa Exemplo 1' },
    { Id: '', Title: 'Sem id' },
    { Id: 2, Title: '  Membros  ', Description: null, OwnerTitle: undefined }
  ] });
  assert.equal(mapped.length, 2, 'item sem id sai');
  assert.deepEqual(mapped[0], { id: 1, title: 'Administradores do Site', description: 'Controle total', owner: 'Pessoa Exemplo 1' });
  assert.equal(mapped[1].title, 'Membros', 'trim');
  assert.equal(mapped[1].description, '');
  const users = pure.mapUsersPayload({ value: [
    { Id: 10, Title: 'Pessoa Exemplo 1', Email: 'pessoa1@exemplo.invalid', PrincipalType: 1 },
    { Id: 11, Title: 'Pessoa Exemplo 2', Email: '', PrincipalType: 4 }
  ] });
  assert.equal(users.length, 2);
  assert.deepEqual(users[0], { id: 10, name: 'Pessoa Exemplo 1', email: 'pessoa1@exemplo.invalid', principalType: 1 });
});

/* ---------- funções puras: CSV com injeção de fórmula ---------- */

test('buildMembersCsv: aspas, ponto-e-vírgula e cabeçalho Nome;E-mail', () => {
  const csv = pure.buildMembersCsv([{ name: 'Pessoa Exemplo 1', email: 'pessoa1@exemplo.invalid' }]);
  assert.equal(csv, '"Nome";"E-mail"\r\n"Pessoa Exemplo 1";"pessoa1@exemplo.invalid"');
});

test('buildMembersCsv escapa aspas dentro do campo', () => {
  const csv = pure.buildMembersCsv([{ name: 'Pessoa "A" Exemplo', email: '' }]);
  assert.match(csv, /"Pessoa ""A"" Exemplo"/);
});

test('buildMembersCsv prefixa valores que começam com = + - @ (injeção de fórmula)', () => {
  const csv = pure.buildMembersCsv([
    { name: '=HYPERLINK("http://mal.invalid")', email: '' },
    { name: '+cmd', email: '' },
    { name: '-1+1', email: '' },
    { name: '@x', email: '' },
    { name: 'Normal', email: 'ok@exemplo.invalid' }
  ]);
  assert.match(csv, /"'=HYPERLINK\(""/, '= do começo ganha prefixo e aspas dobradas');
  assert.match(csv, /"'\+cmd"/);
  assert.match(csv, /"'-1\+1"/);
  assert.match(csv, /"'@x"/);
  assert.doesNotMatch(csv, /;"=HYPERLINK/, 'célula CSV nunca começa com =');
  assert.match(csv, /"Normal";"ok@exemplo\.invalid"/, '@ no MEIO não recebe prefixo');
});

test('csvFileName sanitiza o nome do arquivo', () => {
  assert.equal(pure.csvFileName('Membros da Equipe'), 'membros-Membros-da-Equipe.csv');
  assert.equal(pure.csvFileName('grupo: com* caracteres?'), 'membros-grupo--com--caracteres-.csv');
  assert.equal(pure.csvFileName(''), 'membros-grupo.csv');
});

/* ---------- HTML de resultados/detalhes ---------- */

test('groupsResultsHtml rende radio único com escape; grupo selecionado marcado', () => {
  const html = pure.groupsResultsHtml(groups, 2);
  assert.match(html, /type="radio" name="mod-mj-group-viewer-group" value="1"/);
  assert.match(html, /value="2" checked/);
  assert.match(html, /Membros da Equipe/);
  const empty = pure.groupsResultsHtml([], null);
  assert.match(empty, /Nenhum grupo encontrado/);
});

test('groupDetailsHtml mostra nome, descrição, proprietário e contagem; escapa tudo', () => {
  const group = { id: 1, title: '<script>g</script>', description: 'desc', owner: 'Dono & Cia' };
  const html = pure.groupDetailsHtml(group, [{ name: 'A', email: 'a@b.invalid' }, { name: 'B', email: '' }], { membersLoaded: true });
  assert.ok(!/<script>/.test(html));
  assert.match(html, /Detalhes do grupo — &lt;script&gt;/);
  assert.match(html, /Proprietário/);
  assert.match(html, /Dono &amp; Cia/);
  assert.match(html, /data-role="member-count">2</);
  assert.match(html, /Exportar CSV/);
  assert.match(html, /data-role="view-members"/);
  assert.match(html, /data-role="members-filter"/, 'campo de filtro de membros presente');
});

test('groupDetailsHtml sem membros carregados: contagem em reticências (revisão)', () => {
  const group = { id: 1, title: 'Grupo', description: '', owner: '' };
  const html = pure.groupDetailsHtml(group, [], { membersLoaded: false });
  assert.match(html, /data-role="member-count">…</, 'contagem só depois de carregar');
  assert.doesNotMatch(html, /data-role="member-count">0</, 'nunca 0 enganoso');
  assert.match(html, /Ver membros/);
});

test('filterMembers filtra por nome ou e-mail sem acento/caixa (revisão: filtro de membros do ListView)', () => {
  const members = [
    { id: 1, name: 'José da Silva', email: 'jose@exemplo.invalid', principalType: 1 },
    { id: 2, name: 'Ana Souza', email: 'ana.souza@exemplo.invalid', principalType: 1 },
    { id: 3, name: 'Comunicação', email: 'comunica@exemplo.invalid', principalType: 1 }
  ];
  assert.equal(pure.filterMembers(members, '').length, 3, 'sem termo mostra todos');
  assert.equal(pure.filterMembers(members, 'jose').length, 1, 'sem acento acha José');
  assert.equal(pure.filterMembers(members, 'JOSÉ').length, 1, 'com acento e maiúsculas também');
  assert.equal(pure.filterMembers(members, 'souza').length, 1, 'nome pelo sobrenome');
  assert.equal(pure.filterMembers(members, 'ana.souza@').length, 1, 'e-mail');
  assert.equal(pure.filterMembers(members, 'COMUNICACAO').length, 1, 'e-mail e nome sem acento');
  assert.equal(pure.filterMembers(members, 'nao-existe').length, 0);
});

test('membersTableHtml monta a tabela de membros', () => {
  const html = pure.membersTableHtml([{ name: 'Pessoa Exemplo 1', email: 'pessoa1@exemplo.invalid' }]);
  assert.match(html, /<th scope="col">Nome<\/th><th scope="col">E-mail<\/th>/);
  assert.match(html, /Pessoa Exemplo 1/);
  assert.match(html, /pessoa1@exemplo\.invalid/);
  assert.equal(pure.membersTableHtml([]), '<table class="mod-mj-group-viewer__members-table">\n  <thead><tr><th scope="col">Nome</th><th scope="col">E-mail</th></tr></thead>\n  <tbody></tbody>\n</table>');
});

/* ---------- CSS ---------- */

test('CSS sem url(), @import ou !important; seletores raiz', () => {
  const css = readFileSync(CSS_URL, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!/url\(/i.test(css));
  assert.ok(!/@import/.test(css));
  assert.ok(!/!important/.test(css));
  for (const selector of css.matchAll(/(^|\})\s*([^{}@]+)\{/g)) {
    const names = selector[2].split(',').map((part) => part.trim()).filter(Boolean);
    for (const name of names) assert.ok(name.startsWith('.mod-mj-group-viewer'), `seletor ${name} deve começar pela raiz`);
  }
});

test('regra 2 do lote 4 — botões com ≥ 2 classes', () => {
  /* O template tem `.camap-v3-template button` (0,1,1); regra com uma classe
   * (0,1,0) PERDE. Os botões (Ver membros/Exportar CSV) são prefixados pela
   * raiz e definem o próprio visual. */
  const css = readFileSync(CSS_URL, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const selector of ['.mod-mj-group-viewer__button', '.mod-mj-group-viewer__button:hover', '.mod-mj-group-viewer__button:focus-visible']) {
    assert.ok(css.includes(`.mod-mj-group-viewer ${selector}`), `regra ${selector} prefixada pela raiz (≥ 2 classes)`);
  }
  assert.ok(!/(^|\n|,)\s*\.mod-mj-group-viewer__button[^,{]*\{/.test(css.replace(/\.mod-mj-group-viewer \.mod-mj-group-viewer__button/g, '')), 'nenhuma regra do botão sem prefixo');
});

test('CSS: botões lêem as variáveis padrão --mj-button-… com o valor anterior como reserva (padronização 12/12)', () => {
  /* Padrões = exatamente os valores de HEAD (git show); sem nenhuma opção do
   * grupo "Botões" preenchida, o visual não muda. */
  const css = readFileSync(CSS_URL, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(css, /\.mod-mj-group-viewer \.mod-mj-group-viewer__button\{[^}]*border:1px solid var\(--mj-button-border-color,var\(--mj-accent,#0b6e4f\)\);/, 'borda por variável');
  assert.match(css, /\.mod-mj-group-viewer \.mod-mj-group-viewer__button\{[^}]*border-radius:var\(--mj-button-radius,4px\);/, 'raio por variável');
  assert.match(css, /\.mod-mj-group-viewer \.mod-mj-group-viewer__button\{[^}]*background:var\(--mj-button-bg,var\(--mj-surface,#ffffff\)\);/, 'fundo por variável');
  assert.match(css, /\.mod-mj-group-viewer \.mod-mj-group-viewer__button\{[^}]*color:var\(--mj-button-color,var\(--mj-accent,#0b6e4f\)\);/, 'texto por variável');
  assert.match(css, /\.mod-mj-group-viewer \.mod-mj-group-viewer__button\{[^}]*font-size:var\(--mj-button-font-size,13px\);/, 'letra por variável');
  assert.match(css, /\.mod-mj-group-viewer \.mod-mj-group-viewer__button\{[^}]*font-weight:var\(--mj-button-font-weight,400\);/, 'peso por variável');
  assert.match(css, /\.mod-mj-group-viewer \.mod-mj-group-viewer__button\{[^}]*text-transform:var\(--mj-button-text-transform,none\);/, 'caixa por variável');
  assert.match(css, /\.mod-mj-group-viewer \.mod-mj-group-viewer__button:hover\{[^}]*background:var\(--mj-button-hover-bg,color-mix\(in srgb,var\(--mj-accent,#0b6e4f\) 12%,var\(--mj-surface,#ffffff\)\)\);/, 'fundo do hover por variável');
  assert.match(css, /\.mod-mj-group-viewer \.mod-mj-group-viewer__button:hover\{[^}]*color:var\(--mj-button-hover-color,var\(--mj-accent,#0b6e4f\)\);/, 'texto do hover por variável');
  assert.doesNotMatch(css, /--mj-button-[a-z-]+\s*:/, 'nenhuma custom property declarada no CSS');
});
