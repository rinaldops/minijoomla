/*
 * Testes da fase 2 do R-01 (docs/PLANO-R-01.md §3 item 2): módulo PURO
 * `template-layouts.js` — validação/normalização de catálogos e identificadores,
 * interseção funções×catálogo, seleção/precedência e fallback seguro,
 * `moduleLayout` fora dos parâmetros da extensão e chave com verificação de
 * colisão. Dados válidos, corrompidos, propriedades herdadas/acessores e
 * pacotes sem layouts. Suite isolada (não dispara a suíte completa).
 */
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { resolve as resolvePath } from 'node:path';
import { ValidationError } from '../src/libraries/minijoomla/core/contracts.js';
import {
  DEFAULT_LAYOUT_NAME, LAYOUT_LABEL_MAX_CHARS, LAYOUT_MAX_PER_TARGET, LAYOUT_MAX_TARGETS,
  LAYOUT_WIRE_MAX_BYTES, MODULE_LAYOUT_SETTINGS_KEY, MODULE_LAYOUT_SETTINGS_RESERVED_KEYS,
  MODULE_TARGET_PREFIX, SHELL_MODULE_TARGETS, VIEW_LAYOUT_TARGETS, VIEW_LAYOUT_TARGET_BY_ROUTE,
  assertModuleLayoutSettingsKey, buildTemplateLayoutIndex, layoutTargetOfModuleKey,
  normalizeLayoutCatalog, normalizeLayoutName, readLayoutCatalog, readTemplateLayouts,
  resolveLayoutRenderer, resolveLayoutTarget, serializeLayoutCatalog, splitModuleLayoutSettings
} from '../src/libraries/minijoomla/application/template-layouts.js';

const draw = (html) => () => html;
const REGISTERED = ['mod_articles_latest', 'mod_custom', 'reg-1', 'reg-2', 'reg-3'];
const CATALOG = [
  { target: 'com_content.category', name: 'default', label: 'Categoria padrão' },
  { target: 'com_content.category', name: 'grade', label: 'Grade' },
  { target: 'module:mod_articles_latest', name: 'default', label: 'Recentes padrão' },
  { target: 'module:mod_articles_latest', name: 'compacto', label: 'Compacto' },
  { target: 'module:mod_menu', name: 'default', label: 'Menu padrão' }
];
const gradeLayout = draw('<section class="grade">');
const cvLayout = draw('<section class="cv">');
const latestDefault = draw('<ul class="ultimos">');
const compactoLayout = draw('<ul class="compacto">');
const menuLayout = draw('<nav class="alt">');
const TEMPLATE = {
  layouts: {
    'com_content.category': { default: cvLayout, grade: gradeLayout },
    'module:mod_articles_latest': { default: latestDefault, compacto: compactoLayout },
    'module:mod_menu': { default: menuLayout }
  }
};
const INDEX = () => buildTemplateLayoutIndex({ template: TEMPLATE, catalog: CATALOG, registeredModuleKeys: REGISTERED, onIssue: null });
const codes = (issues) => issues.map((issue) => issue.code);

export function runTemplateLayoutsTests() {
  /* ---- constantes/derivações do contrato ---- */
  assert.equal(VIEW_LAYOUT_TARGETS.length, 8, 'oito alvos de view (§2.2)');
  assert.equal(new Set(VIEW_LAYOUT_TARGETS).size, VIEW_LAYOUT_TARGETS.length, 'sem duplicatas na lista fechada');
  for (const route of ['home', 'article', 'category', 'categories', 'tag', 'tags', 'search', 'archive']) {
    assert.ok(VIEW_LAYOUT_TARGET_BY_ROUTE[route], `rota ${route} tem alvo`);
    assert.ok(VIEW_LAYOUT_TARGETS.includes(VIEW_LAYOUT_TARGET_BY_ROUTE[route]), `alvo da rota ${route} pertence à lista fechada`);
  }
  assert.equal(VIEW_LAYOUT_TARGET_BY_ROUTE.home, 'com_content.featured', 'home renderiza featured (index.js real)');
  assert.deepEqual(SHELL_MODULE_TARGETS, ['module:mod_menu', 'module:mod_breadcrumbs', 'module:menu', 'module:breadcrumbs']);
  assert.equal(MODULE_LAYOUT_SETTINGS_RESERVED_KEYS[0], MODULE_LAYOUT_SETTINGS_KEY, 'nome canônico é a primeira chave reservada');
  assert.equal(MODULE_LAYOUT_SETTINGS_KEY, 'moduleLayout');
  assert.equal(new Set(MODULE_LAYOUT_SETTINGS_RESERVED_KEYS).size, MODULE_LAYOUT_SETTINGS_RESERVED_KEYS.length, 'chaves reservadas sem duplicatas');
  assert.equal(MODULE_TARGET_PREFIX, 'module:');

  /* ---- normalizeLayoutName: ^[a-z][a-z0-9-]{0,39}$ ---- */
  assert.equal(normalizeLayoutName('grade'), 'grade');
  assert.equal(normalizeLayoutName('default'), DEFAULT_LAYOUT_NAME);
  assert.equal(normalizeLayoutName('a'.repeat(40)), 'a'.repeat(40), '40 caracteres é o máximo');
  assert.equal(normalizeLayoutName('a'.repeat(41)), '', '41 caracteres é inválido');
  assert.equal(normalizeLayoutName('  grade  '), 'grade');
  for (const invalid of ['', null, undefined, 0, {}, [], true, 'Grade', '1a', '-a', 'a b', 'a_b', 'a.b', 'ç', 'é']) {
    assert.equal(normalizeLayoutName(invalid), '', `inválido: ${String(invalid)}`);
  }

  /* ---- layoutTargetOfModuleKey / resolveLayoutTarget ---- */
  assert.equal(layoutTargetOfModuleKey('articles-latest'), 'module:mod_articles_latest');
  assert.equal(layoutTargetOfModuleKey('mod_articles_latest'), 'module:mod_articles_latest');
  assert.equal(layoutTargetOfModuleKey(''), null);
  assert.equal(layoutTargetOfModuleKey(null), null);
  assert.deepEqual(resolveLayoutTarget('com_content.category'), { kind: 'view' });
  assert.equal(resolveLayoutTarget('com_content.unknown'), null, 'view fora da lista fechada');
  assert.deepEqual(resolveLayoutTarget('module:mod_menu'), { kind: 'module', moduleKey: 'mod_menu', embedded: true });
  assert.deepEqual(resolveLayoutTarget('module:mod_breadcrumbs'), { kind: 'module', moduleKey: 'mod_breadcrumbs', embedded: true });
  assert.deepEqual(resolveLayoutTarget('module:menu'), { kind: 'module', moduleKey: 'mod_menu', embedded: true }, 'chave antiga resolve como a canônica');
  assert.deepEqual(resolveLayoutTarget('module:breadcrumbs'), { kind: 'module', moduleKey: 'mod_breadcrumbs', embedded: true }, 'chave antiga resolve como a canônica');
  assert.equal(resolveLayoutTarget('module:mod_layout_row').refused, true, 'module:mod_layout_row recusado (§2.2: viabilidade)');
  assert.equal(resolveLayoutTarget('module:layout-row').refused, true, 'module:layout-row (antiga) também recusado');
  assert.deepEqual(resolveLayoutTarget('module:articles-latest', { registeredModuleKeys: [...REGISTERED, 'mod_articles_latest'] }), { kind: 'module', moduleKey: 'mod_articles_latest' }, 'alvo antigo resolve como a canônica quando o canônico está registrado');
  assert.equal(resolveLayoutTarget('module:not-registered', { registeredModuleKeys: REGISTERED }), null);
  assert.equal(resolveLayoutTarget('module:not-registered'), null, 'sem registeredModuleKeys nada além do shell é módulo');
  assert.equal(resolveLayoutTarget(''), null);
  assert.equal(resolveLayoutTarget(null), null);
  assert.equal(resolveLayoutTarget('module:'), null, 'prefixo sem chave');

  /* ---- readTemplateLayouts: export `layouts` tolerante, sem execução de código ---- */
  const scanned = readTemplateLayouts(TEMPLATE, { registeredModuleKeys: REGISTERED });
  assert.deepEqual(scanned.issues, [], 'pacote bom não gera issues');
  assert.equal(Object.getPrototypeOf(scanned.targets), null, 'mapa com protótipo nulo');
  assert.equal(scanned.targets['com_content.category'].grade, gradeLayout, 'função por referência, nunca chamada no scan');
  assert.equal(scanned.targets['com_content.category'].default, cvLayout);
  assert.equal(scanned.targets['module:mod_articles_latest'].compacto, compactoLayout);
  assert.equal(scanned.targets['module:mod_menu'].default, menuLayout);
  const emptyScan = readTemplateLayouts({});
  assert.equal(Object.getOwnPropertyNames(emptyScan.targets).length, 0, 'pacote sem layouts é o caso normal');
  assert.deepEqual(emptyScan.issues, []);
  assert.deepEqual(readTemplateLayouts(null).issues, []);
  assert.deepEqual(readTemplateLayouts({ layouts: null }).issues, []);
  assert.deepEqual(readTemplateLayouts({ layouts: undefined }).issues, []);
  assert.ok(readTemplateLayouts({ layouts: '' }).issues.some((issue) => issue.code === 'layouts-not-object'), 'string não é objeto de layouts');
  assert.ok(readTemplateLayouts({ layouts: [] }).issues.some((issue) => issue.code === 'layouts-not-object'), 'lista como layouts é recusada');
  assert.ok(readTemplateLayouts({ layouts: new Date() }).issues.some((issue) => issue.code === 'layouts-not-object'));
  // Proxy: impossível de detectar de forma portável; o que o contrato GARANTE é
  // que o scan nunca dispara o trap `get` (só getOwnPropertyNames/
  // getOwnPropertyDescriptor, que o default do Proxy resolve sem executar o
  // handler) e que nenhum alvo vaza — o scan não executa código do pacote.
  let proxyGetRuns = 0;
  const proxyLayouts = new Proxy({}, { get() { proxyGetRuns += 1; return { default: draw('x') }; } });
  const proxyScan = readTemplateLayouts({ layouts: proxyLayouts });
  assert.equal(proxyGetRuns, 0, 'trap get nunca invocado pelo scan');
  assert.equal(Object.getOwnPropertyNames(proxyScan.targets).length, 0, 'nenhum alvo lido do proxy');
  // layoutEntry de export com getter: nunca invocado
  let accessorRuns = 0;
  const trappedTargets = Object.create(null);
  Object.defineProperty(trappedTargets, 'com_content.category', { enumerable: true, get() { accessorRuns += 1; return { default: draw('x') }; } });
  const trappedScan = readTemplateLayouts({ layouts: trappedTargets });
  assert.equal(accessorRuns, 0, 'getter de alvo nunca invocado');
  assert.ok(trappedScan.issues.some((issue) => issue.code === 'layout-entry-not-data'));
  const trappedNames = { 'com_content.category': {} };
  Object.defineProperty(trappedNames['com_content.category'], 'default', { enumerable: true, get() { accessorRuns += 1; return draw('x'); } });
  const getterScan = readTemplateLayouts({ layouts: trappedNames });
  assert.equal(accessorRuns, 0, 'getter de nome nunca invocado');
  assert.ok(getterScan.issues.some((issue) => issue.code === 'layout-entry-not-data'));
  // propriedade não-enumuerável é ignorada (sem ela, o alvo fica sem layouts)
  const hidden = { layouts: { 'com_content.category': {} } };
  Object.defineProperty(hidden.layouts['com_content.category'], 'default', { enumerable: false, value: gradeLayout });
  const hiddenScan = readTemplateLayouts(hidden);
  assert.equal(hiddenScan.targets['com_content.category'], undefined, 'alvo só existe com layout válido; não-enumuerável não é layout');
  // alvos inválidos/recusados e nomes embutidos
  assert.ok(readTemplateLayouts({ layouts: { 'module:nao-registrado': { default: draw('x') } } }, { registeredModuleKeys: REGISTERED }).issues.some((issue) => issue.code === 'layout-target-invalid'));
  assert.ok(readTemplateLayouts({ layouts: { 'module:layout-row': { default: draw('x') } } }, { registeredModuleKeys: REGISTERED }).issues.some((issue) => issue.code === 'layout-target-refused'));
  assert.ok(readTemplateLayouts({ layouts: { 'module:menu': { alternativo: draw('x') } } }, { registeredModuleKeys: REGISTERED }).issues.some((issue) => issue.code === 'layout-shell-alternative'));
  assert.ok(readTemplateLayouts({ layouts: { 'com_content.category': { Grade: draw('x') } } }).issues.some((issue) => issue.code === 'layout-name-invalid'));
  assert.ok(readTemplateLayouts({ layouts: { 'com_content.category': { default: 'não-função' } } }).issues.some((issue) => issue.code === 'layout-not-function'));
  assert.ok(readTemplateLayouts({ layouts: { 'com_content.category': { default: async () => 'x' } } }).issues.some((issue) => issue.code === 'layout-not-synchronous'), 'async nunca é layout');
  assert.ok(readTemplateLayouts({ layouts: { 'com_content.category': { default: function* gen() { yield 'x'; } } } }).issues.some((issue) => issue.code === 'layout-not-synchronous'), 'generator nunca é layout');
  // herança: Object.prototype não vira alvo (otestuje pollution via prototype)
  Object.defineProperty(Object.prototype, 'com_content.category', { configurable: true, enumerable: true, value: { default: draw('x') } });
  try {
    const inheritedScan = readTemplateLayouts({ layouts: {} });
    assert.equal(inheritedScan.targets['com_content.category'], undefined, 'alvo herdado não é lido');
  } finally {
    delete Object.prototype['com_content.category'];
  }

  // limites: 50 alvos exatos ok; 51+ corta mantendo 50 com um único issue
  const makeTargets = (count) => {
    const layouts = {};
    const regs = [];
    for (let i = 0; i < count; i += 1) {
      const target = i < VIEW_LAYOUT_TARGETS.length ? VIEW_LAYOUT_TARGETS[i] : `module:reg-${i}`;
      if (target.startsWith('module:')) regs.push(target.slice(MODULE_TARGET_PREFIX.length));
      layouts[target] = { default: draw(`x${i}`) };
    }
    return { pkg: { layouts }, regs };
  };
  const atLimit = makeTargets(LAYOUT_MAX_TARGETS);
  const atLimitScan = readTemplateLayouts(atLimit.pkg, { registeredModuleKeys: atLimit.regs });
  assert.equal(Object.getOwnPropertyNames(atLimitScan.targets).length, LAYOUT_MAX_TARGETS, '50 alvos exatos são aceitos');
  assert.deepEqual(atLimitScan.issues, [], 'sem issues no limite exato');
  const overLimit = makeTargets(LAYOUT_MAX_TARGETS + 1);
  const overScan = readTemplateLayouts(overLimit.pkg, { registeredModuleKeys: overLimit.regs });
  assert.equal(Object.getOwnPropertyNames(overScan.targets).length, LAYOUT_MAX_TARGETS, 'além de 50: mantém 50');
  assert.deepEqual(codes(overScan.issues), ['layout-targets-limit'], 'um único issue do limite de alvos');
  {
    const names = Object.fromEntries([...Array(LAYOUT_MAX_PER_TARGET + 1).keys()].map((i) => [`alt-${i}`, draw(`x${i}`)]));
    names.default = draw('d');
    const scan = readTemplateLayouts({ layouts: { 'com_content.category': names } });
    assert.equal(Object.getOwnPropertyNames(scan.targets['com_content.category']).length, LAYOUT_MAX_PER_TARGET, '50 layouts por alvo (default + 49 alternativas)');
    assert.deepEqual(codes(scan.issues), ['layout-names-limit'], 'issue único do limite por alvo');
  }
  // símbolo como chave de export: issue sem explodir
  const symbolScan = readTemplateLayouts({ layouts: { [Symbol('x')]: { default: draw('x') } } });
  assert.ok(symbolScan.issues.some((issue) => issue.code === 'layout-symbol-key'));

  /* ---- readLayoutCatalog: tolerante; normalizeLayoutCatalog: estrito ---- */
  const readCatalog = readLayoutCatalog(CATALOG, { registeredModuleKeys: REGISTERED });
  assert.equal(readCatalog.entries.length, 5);
  assert.deepEqual(readCatalog.issues, [], 'catálogo bom sem issues');
  assert.equal(readCatalog.entries[0].target, 'com_content.category');
  assert.ok(Object.isFrozen(readCatalog.entries[0]), 'entradas congeladas');
  const wire = serializeLayoutCatalog(readCatalog.entries);
  assert.deepEqual(readLayoutCatalog(wire, { registeredModuleKeys: REGISTERED }).entries, readCatalog.entries, 'JSON serializado volta idêntico');
  assert.equal(JSON.parse(wire)[0].target, 'com_content.category');
  const normalized = normalizeLayoutCatalog(CATALOG, { registeredModuleKeys: REGISTERED });
  assert.deepEqual(normalized, readCatalog.entries, 'estrito e tolerante concordam num catálogo bom');
  assert.deepEqual(normalizeLayoutCatalog(null), [], 'null é lista vazia (ausente)');
  assert.deepEqual(normalizeLayoutCatalog(undefined), []);
  assert.deepEqual(normalizeLayoutCatalog(''), []);
  assert.deepEqual(normalizeLayoutCatalog([]), []);
  assert.throws(() => normalizeLayoutCatalog({}), /deve ser uma lista/);
  assert.throws(() => normalizeLayoutCatalog('{bad json'), /JSON vá/i, 'gravação estrita rejeita JSON inválido');
  assert.throws(() => normalizeLayoutCatalog([{}], { registeredModuleKeys: REGISTERED }), /target deve ser/);
  assert.throws(() => normalizeLayoutCatalog([
    { target: 'com_content.category', name: 'grade', label: 'G' },
    { target: 'com_content.category', name: 'grade', label: 'G2' }
  ], { registeredModuleKeys: REGISTERED }), /duplicado/i);
  assert.throws(() => normalizeLayoutCatalog([{ target: 'module:layout-row', name: 'default', label: 'L' }], { registeredModuleKeys: REGISTERED }), /não é suportado/);
  assert.throws(() => normalizeLayoutCatalog([{ target: 'module:menu', name: 'alternativo', label: 'A' }], { registeredModuleKeys: REGISTERED }), /default/);
  assert.throws(() => normalizeLayoutCatalog([{ target: 'module:not-registered', name: 'default', label: 'A' }], { registeredModuleKeys: REGISTERED }), /não registrado/);
  assert.throws(() => normalizeLayoutCatalog([{ target: 'com_content.category', name: 'Grade', label: 'G' }], { registeredModuleKeys: REGISTERED }), /name deve ter/);
  assert.throws(() => normalizeLayoutCatalog([{ target: 'com_content.category', name: 'grade', label: '' }], { registeredModuleKeys: REGISTERED }), /label deve ser/);
  assert.throws(() => normalizeLayoutCatalog([{ target: 'com_content.category', name: 'grade', label: 'x'.repeat(LAYOUT_LABEL_MAX_CHARS + 1) }], { registeredModuleKeys: REGISTERED }), /label deve ser/);
  assert.equal(normalizeLayoutCatalog([{ target: 'com_content.category', name: 'grade', label: 'x'.repeat(LAYOUT_LABEL_MAX_CHARS) }], { registeredModuleKeys: REGISTERED }).length, 1, '100 chars ok');
  assert.throws(() => normalizeLayoutCatalog([{ target: 'com_content.category', name: 'a'.repeat(41), label: 'G' }], { registeredModuleKeys: REGISTERED }), /name deve ter/, '41 chars é inválido na gravação');
  // limite de contagem estrito
  const entryForIndex = (i) => (i < VIEW_LAYOUT_TARGETS.length
    ? { target: VIEW_LAYOUT_TARGETS[i], name: 'default', label: `L${i}` }
    : { target: `module:reg-${i}`, name: 'default', label: `L${i}` });
  const regsForIndex = (count) => [...Array(count).keys()].map((i) => `reg-${i}`).filter((key) => Number(key.slice(4)) >= VIEW_LAYOUT_TARGETS.length);
  assert.equal(normalizeLayoutCatalog([...Array(LAYOUT_MAX_TARGETS).keys()].map(entryForIndex), { registeredModuleKeys: regsForIndex(LAYOUT_MAX_TARGETS) }).length, LAYOUT_MAX_TARGETS, '50 alvos ok na gravação');
  assert.throws(() => normalizeLayoutCatalog([...Array(LAYOUT_MAX_TARGETS + 1).keys()].map(entryForIndex), { registeredModuleKeys: regsForIndex(LAYOUT_MAX_TARGETS + 1) }), /50 alvos/, '51º alvo é recusado na gravação');
  const singleTargetMany = [...Array(LAYOUT_MAX_PER_TARGET).keys()].map((i) => ({ target: 'com_content.category', name: `alt-${i}`, label: 'L' }));
  assert.equal(normalizeLayoutCatalog(singleTargetMany).length, LAYOUT_MAX_PER_TARGET, '50 layouts por alvo ok');
  assert.throws(() => normalizeLayoutCatalog([...singleTargetMany, { target: 'com_content.category', name: 'alt-extra', label: 'L' }]), /50 layouts por alvo/);
  // catálogo com undefined num índice (buraco) é recusado na gravação e pulado na leitura
  assert.throws(() => normalizeLayoutCatalog([undefined], { registeredModuleKeys: REGISTERED }), /índice 0/);
  const holey = readLayoutCatalog([undefined, { target: 'com_content.category', name: 'grade', label: 'G' }], { registeredModuleKeys: REGISTERED });
  assert.equal(holey.entries.length, 1, 'buraco é pulado na leitura');
  assert.ok(holey.issues.some((issue) => issue.code === 'layout-catalog-entry-invalid'));

  // tolerante: pula, nunca lança
  const messy = readLayoutCatalog('{bad json', { registeredModuleKeys: REGISTERED });
  assert.equal(messy.entries.length, 0);
  assert.deepEqual(codes(messy.issues), ['layout-catalog-json']);
  const messy2 = readLayoutCatalog([{ target: 'com_content.category', name: 'Grade', label: 'G' }, { target: 'com_content.category', name: 'grade', label: 'G' }, { target: 'com_content.category', name: 'grade', label: 'G2' }], { registeredModuleKeys: REGISTERED });
  assert.equal(messy2.entries.length, 1, 'inválidos pulados, duplicata mantém a primeira');
  assert.deepEqual(codes(messy2.issues).sort(), ['layout-catalog-duplicate', 'layout-name-invalid'].sort());
  assert.deepEqual(readLayoutCatalog(null).entries, [], 'ausente é o caso normal');
  assert.deepEqual(codes(readLayoutCatalog('{"a":1}').issues), ['layout-catalog-not-list'], 'JSON objeto não é lista');
  assert.deepEqual(codes(readLayoutCatalog({}).issues), ['layout-catalog-not-list']);
  // acessores nunca invocados no catálogo
  let catalogGetterRuns = 0;
  const withAccessor = [{}];
  Object.defineProperty(withAccessor[0], 'target', { enumerable: true, get() { catalogGetterRuns += 1; return 'com_content.category'; } });
  const accessorScan = readLayoutCatalog(withAccessor, { registeredModuleKeys: REGISTERED });
  assert.equal(catalogGetterRuns, 0);
  assert.ok(accessorScan.issues.some((issue) => issue.code === 'layout-entry-not-data'), 'acessor vira issue, não valor');
  assert.equal(accessorScan.entries.length, 0);
  assert.throws(() => normalizeLayoutCatalog(withAccessor, { registeredModuleKeys: REGISTERED }), /propriedade de dados/);
  // herança: target em Object.prototype nunca vira entrada
  Object.defineProperty(Object.prototype, 'target', { configurable: true, value: 'com_content.category', enumerable: true });
  Object.defineProperty(Object.prototype, 'name', { configurable: true, value: 'grade', enumerable: true });
  Object.defineProperty(Object.prototype, 'label', { configurable: true, value: 'Herdado', enumerable: true });
  try {
    const inherited = readLayoutCatalog([{}], { registeredModuleKeys: REGISTERED });
    assert.equal(inherited.entries.length, 0, 'propriedades herdadas não são entradas');
    assert.deepEqual(codes(inherited.issues), ['layout-target-invalid'], 'objeto vazio gera issue de target, não herda');
    assert.throws(() => normalizeLayoutCatalog([{}], { registeredModuleKeys: REGISTERED }), /target deve ser/, 'gravação estrita também não herda');
  } finally {
    delete Object.prototype.target;
    delete Object.prototype.name;
    delete Object.prototype.label;
  }
  // limite de 64 KiB no serializado (§2.1): recusa, nunca trunca. DENTRO das
  // contagens (50 alvos × 50 layouts, rótulos de 100) o fio passa de 64 KiB —
  // este é exatamente o caso em que a validação de contagem NÃO basta e o
  // envelope precisa ser fiscalizado.
  const bigLabel = 'x'.repeat(LAYOUT_LABEL_MAX_CHARS);
  const bigRegs = [...Array(42).keys()].map((i) => `reg-${i}`);
  const over = [];
  for (const target of VIEW_LAYOUT_TARGETS) for (let i = 0; i < LAYOUT_MAX_PER_TARGET; i += 1) over.push({ target, name: `n-${String(i).padStart(2, '0')}`, label: bigLabel });
  for (let i = 0; i < bigRegs.length; i += 1) for (let j = 0; j < LAYOUT_MAX_PER_TARGET; j += 1) over.push({ target: `module:reg-${i}`, name: `n-${String(j).padStart(2, '0')}`, label: bigLabel });
  assert.ok(new TextEncoder().encode(serializeLayoutCatalog(over)).length > LAYOUT_WIRE_MAX_BYTES, 'fixture realmente passa do envelope');
  assert.throws(() => normalizeLayoutCatalog(over, { registeredModuleKeys: bigRegs }), ValidationError, 'catálogo serializado acima de 64 KiB é recusado (nunca truncado)');
  const justUnder = [];
  for (const target of VIEW_LAYOUT_TARGETS) for (let i = 0; i < 20; i += 1) justUnder.push({ target, name: `n-${i}`, label: 'Rótulo' });
  assert.equal(normalizeLayoutCatalog(justUnder).length, justUnder.length, 'bem abaixo do limite passa');

  /* ---- buildTemplateLayoutIndex: interseção catálogo × funções ---- */
  const index = INDEX();
  assert.deepEqual(index.issues, [], 'interseção exata sem issues');
  assert.equal(index.targets['com_content.category'].grade.render, gradeLayout);
  assert.equal(index.targets['com_content.category'].grade.label, 'Grade', 'rótulo viaja junto para o painel');
  assert.equal(index.targets['module:mod_articles_latest'].compacto.render, compactoLayout);
  assert.equal(index.targets['module:mod_menu'].default.render, menuLayout);
  assert.ok(Object.isFrozen(index.targets) && Object.isFrozen(index.targets['com_content.category']));
  // Alvos antigos e canônicos de um mesmo módulo podem coexistir durante a
  // migração; não devem apagar os layouts declarados no outro alvo.
  for (const reverse of [false, true]) {
    const oldFn = draw('antigo');
    const newFn = draw('novo');
    const definitions = [
      ['module:articles-latest', { antigo: oldFn, comum: oldFn }],
      ['module:mod_articles_latest', { novo: newFn, comum: newFn }]
    ];
    const mixed = buildTemplateLayoutIndex({
      template: { layouts: Object.fromEntries(reverse ? definitions.reverse() : definitions) },
      catalog: [
        { target: 'module:articles-latest', name: 'antigo', label: 'Antigo' },
        { target: 'module:mod_articles_latest', name: 'novo', label: 'Novo' },
        { target: 'module:mod_articles_latest', name: 'comum', label: 'Comum' }
      ], registeredModuleKeys: REGISTERED, onIssue: null
    });
    assert.equal(mixed.targets['module:mod_articles_latest'].antigo.render, oldFn);
    assert.equal(mixed.targets['module:mod_articles_latest'].novo.render, newFn);
    assert.equal(mixed.targets['module:mod_articles_latest'].comum.render, reverse ? newFn : oldFn, 'primeira função ganha em colisão');
    assert.deepEqual(codes(mixed.issues), ['layout-name-duplicate'], 'colisão é comunicada');
  }
  const manyNames = (start, end) => Object.fromEntries(Array.from({ length: end - start }, (_, i) => [`n-${i + start}`, draw('x')]));
  const limitedAliases = readTemplateLayouts({ layouts: {
    'module:articles-latest': manyNames(0, 30),
    'module:mod_articles_latest': manyNames(30, 60)
  } }, { registeredModuleKeys: REGISTERED });
  assert.equal(Object.keys(limitedAliases.targets['module:mod_articles_latest']).length, LAYOUT_MAX_PER_TARGET);
  assert.ok(codes(limitedAliases.issues).includes('layout-names-limit'), 'limite é compartilhado entre aliases');
  // função SEM declaração correspondente: não elegível
  const extraFn = { layouts: { 'com_content.category': { default: cvLayout, grade: gradeLayout, secreto: draw('s') } } };
  const onlyDefault = buildTemplateLayoutIndex({ template: extraFn, catalog: [{ target: 'com_content.category', name: 'default', label: 'Padrão' }], registeredModuleKeys: REGISTERED });
  assert.equal(onlyDefault.targets['com_content.category'].secreto, undefined, 'sem declaração não é elegível');
  assert.equal(onlyDefault.targets['com_content.category'].grade, undefined);
  assert.deepEqual(codes(onlyDefault.issues), [], 'nenhum aviso adicional por função extra');
  // declaração SEM função: issue para aviso genérico
  const missing = buildTemplateLayoutIndex({ template: { layouts: {} }, catalog: CATALOG, registeredModuleKeys: REGISTERED, onIssue: null });
  assert.equal(Object.getOwnPropertyNames(missing.targets).length, 0);
  assert.equal(missing.issues.length, CATALOG.length, 'cada entrada sem função é um issue');
  for (const issue of missing.issues) assert.equal(issue.code, 'layout-function-missing');
  assert.ok(missing.issues.some((issue) => issue.target === 'com_content.category' && issue.name === 'grade'));
  // funções SEM catálogo: issue layout-catalog-missing
  const noCatalog = buildTemplateLayoutIndex({ template: TEMPLATE, registeredModuleKeys: REGISTERED, onIssue: null });
  assert.deepEqual(codes(noCatalog.issues), ['layout-catalog-missing'], 'funções sem catálogo geram aviso genérico');
  assert.equal(Object.getOwnPropertyNames(noCatalog.targets).length, 0, 'sem catálogo nada é elegível');
  // catálogo com alvo inválido (módulo não registrado) é filtrado com issue;
  // funções existentes sem NENHUM match geram também o aviso de pacote desacordado
  const unregistered = buildTemplateLayoutIndex({ template: TEMPLATE, catalog: [{ target: 'module:not-registered', name: 'default', label: 'X' }], registeredModuleKeys: REGISTERED, onIssue: null });
  assert.deepEqual(codes(unregistered.issues), ['layout-catalog-target-invalid', 'layout-catalog-missing']);
  assert.equal(Object.getOwnPropertyNames(unregistered.targets).length, 0);
  // default declarado mas sem função no entrypoint
  const partial = buildTemplateLayoutIndex({
    template: { layouts: { 'com_content.category': { grade: gradeLayout } } },
    catalog: [{ target: 'com_content.category', name: 'default', label: 'Padrão' }, { target: 'com_content.category', name: 'grade', label: 'Grade' }],
    registeredModuleKeys: REGISTERED, onIssue: null
  });
  assert.deepEqual(codes(partial.issues), ['layout-function-missing']);
  assert.equal(partial.targets['com_content.category'].grade.render, gradeLayout);
  assert.equal(partial.targets['com_content.category'].default, undefined, 'default sem função não é elegível — resolveLayoutRenderer cai no original');
  // onIssue artesanal: issues congelados; observador quebrado não derruba
  const seen = [];
  buildTemplateLayoutIndex({ template: { layouts: {} }, catalog: CATALOG, registeredModuleKeys: REGISTERED, onIssue: (issue) => seen.push(issue) });
  assert.equal(seen.length, CATALOG.length);
  assert.ok(seen.every((issue) => Object.isFrozen(issue)));
  assert.doesNotThrow(() => buildTemplateLayoutIndex({ template: { layouts: {} }, catalog: CATALOG, registeredModuleKeys: REGISTERED, onIssue: () => { throw new Error('x'); } }));
  // catálogo parseado como string JSON também participa da interseção
  const fromWire = buildTemplateLayoutIndex({ template: TEMPLATE, catalog: wire, registeredModuleKeys: REGISTERED, onIssue: null });
  assert.equal(fromWire.targets['com_content.category'].grade.render, gradeLayout, 'catálogo serializado é igualmente elegível');

  /* ---- resolveLayoutRenderer: precedência e execução segura ---- */
  const original = (vm) => `<section class="original">${vm}</section>`;
  const render = (target, requested, warn) => resolveLayoutRenderer({ index: INDEX(), target, requested, original, warn });
  assert.equal(render('com_content.category', 'grade')('x'), gradeLayout(), 'alternativa escolhida vence');
  assert.equal(render('com_content.category', '')('x'), cvLayout(), 'sem escolha usa default');
  assert.equal(render('com_content.category', undefined)('x'), cvLayout());
  assert.equal(render('com_content.category', null)('x'), cvLayout());
  assert.equal(render('com_tags.tags', 'grade'), original, 'alvo sem layouts devolve a própria original (identidade)');
  assert.equal(render('com_tags.tags', 'grade')('y'), original('y'));
  assert.equal(render('com_content.category', 'NãoExiste')('x'), cvLayout(), 'escolha inválida tenta default');
  assert.equal(render('com_content.category', ['grade'])('x'), cvLayout(), 'não-string tenta default');
  assert.equal(render('module:mod_menu', 'default')('ctx'), menuLayout(), 'module:mod_menu default');
  assert.equal(render('module:articles-latest', 'compacto')('ctx'), compactoLayout(), 'alvo antigo no runtime resolve como a canônica');
  assert.equal(render('module:mod_articles_latest', 'compacto')('ctx'), compactoLayout());
  assert.throws(() => resolveLayoutRenderer({ index: INDEX(), target: 'com_content.category', original: 'não-função' }), TypeError, 'original obrigatório');
  // runtime seguro por chamada: lança e não-string usam o original naquela chamada
  const warnCalls = [];
  const flick = (() => { let calls = 0; return () => { calls += 1; return calls === 1 ? (() => { throw new Error('boom'); })() : 42; }; })();
  const flaky = resolveLayoutRenderer({
    index: { targets: { 'com_content.category': { grade: { render: flick } } } },
    target: 'com_content.category', requested: 'grade', original, warn: (issue) => warnCalls.push(issue.code)
  });
  assert.equal(flaky('x'), original('x'), 'candidato que lança usa o original naquela chamada');
  assert.equal(flaky('y'), original('y'), 'não-string também usa o original naquela chamada');
  assert.deepEqual(warnCalls, ['layout-draw-failed', 'layout-draw-invalid'], 'avisos por código fixo, sem dados de conteúdo');
  // o candidato volta a ser usado quando volta a funcionar (fallback não é permanente)
  const recover = (() => { let calls = 0; return () => { calls += 1; return calls === 1 ? (() => { throw new Error(); })() : '<recuperado>'; }; })();
  const recovering = resolveLayoutRenderer({
    index: { targets: { 'com_content.category': { grade: { render: recover } } } },
    target: 'com_content.category', requested: 'grade', original, warn: null
  });
  assert.equal(recovering('a'), original('a'));
  assert.equal(recovering('b'), '<recuperado>', 'candidato sadio é usado novamente');
  // alternativa escolhida que falha NÃO tenta o default do template
  const noCascade = resolveLayoutRenderer({
    index: { targets: { 'com_content.category': { grade: { render: () => { throw new Error('x'); } }, default: { render: cvLayout } } } },
    target: 'com_content.category', requested: 'grade', original, warn: null
  });
  assert.equal(noCascade('x'), original('x'), 'sem cascata para o default do template');
  // erro do original não é capturado: sem candidato o original é devolvido POR
  // IDENTIDADE (o erro dele segue o tratamento existente); com candidato, o
  // fallback que chama o original também não engole o erro dele.
  const failingOriginal = () => { throw new Error('original-quebrou'); };
  const noCandidate = resolveLayoutRenderer({ index: { targets: {} }, target: 'com_content.category', requested: '', original: failingOriginal, warn: null });
  assert.equal(noCandidate, failingOriginal, 'sem candidato: identidade pura');
  assert.throws(() => noCandidate('x'), /original-quebrou/, 'tratamento de falhas existente permanece');
  const withCandidate = resolveLayoutRenderer({
    index: { targets: { 'com_content.category': { grade: { render: () => { throw new Error('layout-quebrou'); } } } } },
    target: 'com_content.category', requested: 'grade', original: failingOriginal, warn: null
  });
  assert.throws(() => withCandidate('x'), /original-quebrou/, 'o fallback também propaga o erro do original');
  // assinatura posicional preservada (mesmos argumentos chegam ao layout)
  let receivedArgs;
  const spyRender = resolveLayoutRenderer({
    index: { targets: { 'com_finder.search': { result: { render: (...args) => { receivedArgs = args; return '<r>'; } } } } },
    target: 'com_finder.search', requested: 'result', original, warn: null
  });
  const options = { link: () => '#' };
  spyRender('query', { total: 1 }, options);
  assert.deepEqual(receivedArgs, ['query', { total: 1 }, options], 'mesma assinatura posicional (com_finder.search recebe 3 args)');

  /* ---- splitModuleLayoutSettings: moduleLayout fora dos parâmetros da extensão ---- */
  const parsed = splitModuleLayoutSettings({ limit: 5, category: 'x', moduleLayout: 'compacto' });
  assert.deepEqual(parsed.settings, { limit: 5, category: 'x' }, 'chave retirada antes do render');
  assert.equal(parsed.moduleLayout, 'compacto');
  const untouched = splitModuleLayoutSettings({ limit: 5 });
  assert.deepEqual(untouched.settings, { limit: 5 });
  assert.equal(untouched.moduleLayout, '');
  assert.deepEqual(splitModuleLayoutSettings({}).settings, {});
  assert.equal(splitModuleLayoutSettings({ moduleLayout: 'removido-do-template' }).moduleLayout, 'removido-do-template', 'valor órfão bruto preservado');
  assert.equal(splitModuleLayoutSettings({ moduleLayout: 42 }).moduleLayout, 42, 'valor bruto não-string preservado');
  assert.equal(splitModuleLayoutSettings({ moduleLayout: '' }).moduleLayout, '');
  assert.deepEqual(splitModuleLayoutSettings(null).settings, null, 'não-objeto passa direto');
  assert.deepEqual(splitModuleLayoutSettings(undefined).settings, undefined);
  assert.deepEqual(splitModuleLayoutSettings([1, 2]).settings, [1, 2]);
  // `key` continua aceito para o núcleo (uniformidade interna), mas a chave é a
  // FIXA: com outra chave, o valor da canônica permanece nos settings (sem
  // roubo). Chave não-string é erro de contrato, não no-op.
  const bothKeys = splitModuleLayoutSettings({ moduleLayout: 'a', mjModuleLayout: 'b' }, 'mjModuleLayout');
  assert.equal(bothKeys.moduleLayout, 'b');
  assert.equal(bothKeys.settings.moduleLayout, 'a', 'ler com outra chave não rouba o valor da chave canônica');
  assert.throws(() => splitModuleLayoutSettings({ limit: 1 }, Symbol('s')), TypeError, 'chave symbol é TypeError');
  assert.throws(() => splitModuleLayoutSettings({ limit: 1 }, 42), TypeError, 'chave número é TypeError');
  assert.throws(() => splitModuleLayoutSettings({ limit: 1 }, ''), TypeError, 'chave vazia é TypeError');
  assert.throws(() => splitModuleLayoutSettings({ limit: 1 }, null), TypeError, 'chave null é TypeError');
  // getters no settings não são invocados
  let settingsGetterRuns = 0;
  const trappedSettings = {};
  Object.defineProperty(trappedSettings, 'limit', { enumerable: true, get() { settingsGetterRuns += 1; return 5; } });
  const trappedResult = splitModuleLayoutSettings(trappedSettings);
  assert.equal(settingsGetterRuns, 0, 'getter não invocado');
  assert.deepEqual(trappedResult.settings, {}, 'propriedade de acessor é descartada sem execução');
  assert.equal(trappedResult.moduleLayout, '');
  // `__proto__` próprio preservado como dado; herdado não é lido
  const protoData = { __proto__: { injected: true } };
  Object.defineProperty(protoData, '__proto__', { value: { data: 1 }, enumerable: true, writable: true, configurable: true });
  const protoResult = splitModuleLayoutSettings(protoData);
  assert.deepEqual(protoResult.settings.__proto__, { data: 1 }, '__proto__ próprio é preservado como dado');
  assert.equal(({}).injected, undefined, 'protótipo global intacto');
  const inheritedLayout = { __proto__: { moduleLayout: 'herdado' } };
  assert.equal(splitModuleLayoutSettings(inheritedLayout).moduleLayout, '', 'moduleLayout herdado não é lido');

  /* ---- assertModuleLayoutSettingsKey: chave FIXA com recusa de pacote conflitante ----
   * A chave nunca é escolhida dinamicamente; o helper valida colisão contra
   * PARÂMETROS DECLARADOS (XMLs/settingsSchema) e devolve chave OU conflito com
   * mensagem para a frente chamadora recusar o pacote antes de gravar — sem
   * roubo de parâmetros, sem migração automática, preservando dados. */
  const free = assertModuleLayoutSettingsKey(['limit', 'category']);
  assert.deepEqual(free, { key: MODULE_LAYOUT_SETTINGS_KEY }, 'sem colisão: devolve a chave canônica fixa');
  assert.deepEqual(assertModuleLayoutSettingsKey(null), { key: MODULE_LAYOUT_SETTINGS_KEY });
  assert.deepEqual(assertModuleLayoutSettingsKey(undefined), { key: MODULE_LAYOUT_SETTINGS_KEY });
  assert.equal('conflict' in assertModuleLayoutSettingsKey([]), false, 'sem conflito não traz a chave conflict');
  const conflictCanonical = assertModuleLayoutSettingsKey(['limit', MODULE_LAYOUT_SETTINGS_KEY]);
  assert.equal(conflictCanonical.conflict, MODULE_LAYOUT_SETTINGS_KEY, 'conflito com o nome canônico');
  assert.match(conflictCanonical.message, /reservado/);
  assert.equal('key' in conflictCanonical, false, 'com conflito não devolve chave');
  // qualquer reserva conflita; primeira conflitante é reportada
  const conflictReserve = assertModuleLayoutSettingsKey(['limit', 'category', 'mjModuleLayoutOverride']);
  assert.equal(conflictReserve.conflict, 'mjModuleLayoutOverride');
  // nomes que não são string são ignorados; string única é aceita como lista
  assert.deepEqual(assertModuleLayoutSettingsKey('moduleLayout').conflict, MODULE_LAYOUT_SETTINGS_KEY, 'string vira lista de um nome');
  assert.deepEqual(assertModuleLayoutSettingsKey('limit'), { key: MODULE_LAYOUT_SETTINGS_KEY });
  assert.deepEqual(assertModuleLayoutSettingsKey([null, 42, {}, 'limit']), { key: MODULE_LAYOUT_SETTINGS_KEY }, 'não-strings ignorados');
  // estabilidade site×painel: conjuntos divergentes de DECLARADOS resultam na
  // MESMA decisão para a mesma lista; nunca muda por valores persistidos.
  const painelDeclarados = ['limit', 'category', 'moduleLayout'];
  const siteDeclarados = ['limit', 'category'];
  // Painel com colisão RECUSA o pacote (frente 4); site sem colisão usa a fixa.
  // A MESMA instância nunca é lida com chaves diferentes: quem grava usa a fixa
  // (ou o pacote conflitante foi recusado e não existe instância com ele).
  assert.equal(assertModuleLayoutSettingsKey(painelDeclarados).conflict, MODULE_LAYOUT_SETTINGS_KEY);
  assert.equal(assertModuleLayoutSettingsKey(siteDeclarados).key, MODULE_LAYOUT_SETTINGS_KEY);
  // escolha salva na canônica continua legível independente de colisões novas
  // (a leitura é sempre com a MESMA chave fixa — migração nunca é necessária).
  const choiceSaved = { limit: 5, [MODULE_LAYOUT_SETTINGS_KEY]: 'grade' };
  assert.equal(splitModuleLayoutSettings(choiceSaved, MODULE_LAYOUT_SETTINGS_KEY).moduleLayout, 'grade', 'escolha legível com a chave fixa');

  /* ---- pacote sem layouts/sem catálogo: comportamento normal, sem aviso ---- */
  const plain = buildTemplateLayoutIndex({ template: {}, catalog: [], registeredModuleKeys: REGISTERED, onIssue: null });
  assert.deepEqual(plain.issues, []);
  assert.equal(Object.getOwnPropertyNames(plain.targets).length, 0);
  assert.equal(resolveLayoutRenderer({ index: plain, target: 'com_content.category', requested: 'grade', original, warn: null }), original, 'sem candidatos: original por identidade');

  /* ---- adversarial (revisão R-01): Proxy hostil nunca derruba a leitura ----
   * Traps lançando em getOwnPropertyDescriptor/getPrototypeOf/ownKeys/
   * constructor viram issues `layout-entry-hostile` (ou recusa estrita), sem
   * propagar a exceção do trap e sem dados de conteúdo no issue. */
  const hostileThrow = () => new Error('boom-trap');
  // template inteiro hostil (trap no descriptor do export `layouts`)
  const hostileScan1 = readTemplateLayouts(new Proxy({}, { getOwnPropertyDescriptor() { throw hostileThrow(); } }));
  assert.ok(hostileScan1.issues.some((issue) => issue.code === 'layout-entry-hostile'), 'template proxy hostil gera issue, não exceção');
  assert.equal(Object.getOwnPropertyNames(hostileScan1.targets).length, 0);
  // layouts hostil: getPrototypeOf (plainData)
  const protoTrap = new Proxy({}, { getPrototypeOf() { throw hostileThrow(); } });
  const hostileScan2 = readTemplateLayouts({ layouts: protoTrap });
  assert.ok(hostileScan2.issues.some((issue) => issue.code === 'layout-entry-hostile'), 'getPrototypeOf lançando gera issue');
  // ownKeys lançando
  const ownKeysTrap = new Proxy({}, { ownKeys() { throw hostileThrow(); } });
  const hostileScan3 = readTemplateLayouts({ layouts: ownKeysTrap });
  assert.ok(hostileScan3.issues.some((issue) => issue.code === 'layout-entry-hostile'), 'ownKeys lançando gera issue');
  // descriptor por alvo lançando: leitura prossegue para os demais alvos
  // (o Proxy precisa ter uma chave real para o loop de només consultá-la)
  const hostileMapTarget = { default: draw('<x>') };
  const mixedLayouts = {
    'com_tags.tag': { default: draw('<tag-ok>') },
    'module:articles-latest': new Proxy(hostileMapTarget, { getOwnPropertyDescriptor() { throw hostileThrow(); } })
  };
  const mixedScan = readTemplateLayouts({ layouts: mixedLayouts }, { registeredModuleKeys: REGISTERED });
  assert.ok(mixedScan.issues.some((issue) => issue.code === 'layout-entry-hostile' && issue.target === 'module:articles-latest'), 'alvo hostil ganha issue com o target');
  assert.equal(mixedScan.targets['com_tags.tag'].default, mixedLayouts['com_tags.tag'].default, 'alvo sadio ao lado do hostil continua lido');
  assert.equal(mixedScan.targets['module:articles-latest'], undefined, 'alvo hostil não vira alvo elegível');
  // função com Proxy no constructor: tratada como função comum, sem lançar
  const hostileFn = new Proxy(function placeholder() {}, { get(target, prop) { if (prop === 'constructor') throw hostileThrow(); return Reflect.get(target, prop); } });
  const hostileFnScan = readTemplateLayouts({ layouts: { 'com_content.category': { grade: hostileFn } } });
  assert.equal(hostileFnScan.issues.filter((issue) => issue.code === 'layout-entry-hostile').length, 0, 'constructor hostil não lança nem gera issue de hostilidade');
  assert.equal(hostileFnScan.targets['com_content.category'].grade, hostileFn, 'função com constructor hostil é aceita (runtime segura a execução)');
  // catálogo: lista Proxy com trap no length/descriptor
  const hostileList = new Proxy([{ target: 'com_content.category', name: 'grade', label: 'G' }], {
    getOwnPropertyDescriptor(target, prop) {
      if (prop === '0' || prop === 'length') throw hostileThrow();
      return Reflect.getOwnPropertyDescriptor(target, prop);
    }
  });
  const hostileCatalog = readLayoutCatalog(hostileList, { registeredModuleKeys: REGISTERED });
  assert.equal(hostileCatalog.entries.length, 0, 'entrada hostil não vira entrada');
  assert.ok(hostileCatalog.issues.some((issue) => issue.code === 'layout-entry-hostile' && issue.index === 0, 'entrada hostil reporta o índice'));
  assert.deepEqual(codes(hostileCatalog.issues), ['layout-entry-hostile'], 'um único issue fixo');
  // gravação estrita também recusa hostilidade com ValidationError (mensagem própria)
  assert.throws(() => normalizeLayoutCatalog(hostileList, { registeredModuleKeys: REGISTERED }), ValidationError, 'gravação estrita recusa lista hostil');
  // entrada INDIVIDUAL hostil no meio de um catálogo: leitura pula e segue
  const mixedCatalog = [
    { target: 'com_content.category', name: 'grade', label: 'G' },
    new Proxy({ target: 'com_content.category', name: 'default', label: 'D' }, { getOwnPropertyDescriptor() { throw hostileThrow(); } }),
    { target: 'com_content.category', name: 'compacto', label: 'C' }
  ];
  const mixedCatalogRead = readLayoutCatalog(mixedCatalog, { registeredModuleKeys: REGISTERED });
  assert.equal(mixedCatalogRead.entries.length, 2, 'entradas sadias ao redor da hostil continuam');
  assert.ok(mixedCatalogRead.issues.some((issue) => issue.code === 'layout-entry-hostile' && issue.index === 1));
  assert.throws(() => normalizeLayoutCatalog(mixedCatalog, { registeredModuleKeys: REGISTERED }), ValidationError, 'gravação estrita recusa a entrada hostil no índice 1');
  // buildTemplateLayoutIndex com template hostil inteiro: issues propagados sem lançar
  const hostileIndex = buildTemplateLayoutIndex({ template: new Proxy({}, { getOwnPropertyDescriptor() { throw hostileThrow(); } }), catalog: [], registeredModuleKeys: REGISTERED, onIssue: null });
  assert.ok(hostileIndex.issues.some((issue) => issue.code === 'layout-entry-hostile'));
  // resolveLayoutRenderer com index hostil: cai no original (leitura tolerante)
  const hostileIndexProxy = new Proxy({}, { get() { throw hostileThrow(); } });
  assert.doesNotThrow(() => resolveLayoutRenderer({ index: hostileIndexProxy, target: 'com_content.category', requested: 'grade', original, warn: null }));
  assert.equal(resolveLayoutRenderer({ index: hostileIndexProxy, target: 'com_content.category', requested: 'grade', original, warn: null }), original, 'index hostil devolve o original');

  console.log('ok - template-layouts (R-01 fase 2+revisão): nomes/alvos/limites, catálogo tolerante×estrito, interseção, precedência com fallback seguro, moduleLayout com chave FIXA + recusa de pacote conflitante, TypeError em chave não-string e leitura tolerante a proxies/getters hostis');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolvePath(process.argv[1])) {
  try { runTemplateLayoutsTests(); } catch (error) { console.error(error); process.exitCode = 1; }
}
