import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { createModuleRegistry } from '../src/libraries/minijoomla/modules/registry.js';
import { moduleBoxStyle, resolveModuleEntries } from '../src/libraries/minijoomla/modules/dynamic-modules.js';
import { MODULE_ADVANCED_PARAMS, moduleTypeCatalog } from '../src/libraries/minijoomla/application/module-catalog.js';
import { normalizeParamValues, coerceParam } from '../src/libraries/minijoomla/application/declared-params.js';
import { createAdminService } from '../src/libraries/minijoomla/application/admin-service.js';
import { ValidationError } from '../src/libraries/minijoomla/core/contracts.js';

/*
 * Grupo "Botões" (0.22.0, seção 4.1/4.2 do plano de padronização): os 11
 * parâmetros da aba Avançado viram variáveis CSS no invólucro
 * `div.mj-module-box`, depois das declarações de posicionamento e na ordem
 * da tabela. Sem nenhum valor, o HTML é byte a byte o anterior.
 */

function createFakeRepository(seed = []) {
  const items = new Map(seed.map((item) => [item.id, { ...item }]));
  let nextId = Math.max(0, ...seed.map((item) => item.id)) + 1;
  let nextVersion = 1;
  return {
    async findMany() { return { items: [...items.values()].map(({ etag, ...rest }) => ({ ...rest })) }; },
    async findById(id) { const item = items.get(id); if (!item) throw Object.assign(new Error('not found'), { code: 'not-found', status: 404 }); return { ...item }; },
    async create(input) { const id = nextId++; const etag = `"${nextVersion++}"`; const item = { id, etag, ...input }; items.set(id, item); return { ...item }; },
    async update(id, input, { etag } = {}) { const item = items.get(id); if (!item) throw Object.assign(new Error('not found'), { code: 'not-found', status: 404 }); if (etag !== item.etag) throw Object.assign(new Error('etag mismatch'), { code: 'concurrency-conflict', status: 412 }); const updated = { ...item, ...input, etag: `"${nextVersion++}"` }; items.set(id, updated); return null; },
    async delete(id, { etag } = {}) { const item = items.get(id); if (!item) throw Object.assign(new Error('not found'), { code: 'not-found', status: 404 }); if (etag !== item.etag) throw Object.assign(new Error('etag mismatch'), { code: 'concurrency-conflict', status: 412 }); items.delete(id); }
  };
}

function probeRegistry() {
  return createModuleRegistry().register('probe', {
    settings: {},
    render: ({ moduleTitle, showTitle }) => `<section class="module" data-mj-module="probe">${showTitle === false ? '' : `<h2>${moduleTitle ?? 'Sonda'}</h2>`}<p>Corpo</p></section>`
  });
}

const PARAM_AND_VARS = [
  ['moduleButtonBackground', '--mj-button-bg', '#0b6e4f'],
  ['moduleButtonText', '--mj-button-color', '#ffffff'],
  ['moduleButtonHoverBackground', '--mj-button-hover-bg', 'rgb(12, 34, 56)'],
  ['moduleButtonHoverText', '--mj-button-hover-color', 'rgba(1, 2, 3, 0.5)'],
  ['moduleButtonActiveBackground', '--mj-button-active-bg', '#123456'],
  ['moduleButtonActiveText', '--mj-button-active-color', '#abc'],
  ['moduleButtonBorderColor', '--mj-button-border-color', 'rgb(255, 0, 0)'],
  ['moduleButtonRadius', '--mj-button-radius', 7],
  ['moduleButtonFontSize', '--mj-button-font-size', 14],
  ['moduleButtonFontWeight', '--mj-button-font-weight', 'bold'],
  ['moduleButtonTextTransform', '--mj-button-text-transform', 'uppercase']
];

export async function runModuleButtonStyleTests() {
  /* 1. Catalogação: os 11 parâmetros existem no fim de MODULE_ADVANCED_PARAMS,
   * com tipo, faixa, opções e rótulos exatos, e nenhum declara `default`. */
  const byName = Object.fromEntries(MODULE_ADVANCED_PARAMS.map((definition) => [definition.name, definition]));
  const expectedOrder = ['moduleClass', 'headerTag', 'headerClass', 'moduleMarginTop', 'moduleMarginRight', 'moduleMarginBottom', 'moduleMarginLeft', 'moduleAlign', 'moduleWidth', ...PARAM_AND_VARS.map(([name]) => name)];
  assert.deepEqual(MODULE_ADVANCED_PARAMS.map((definition) => definition.name), expectedOrder, 'grupo Botões vem depois de moduleWidth, na ordem do plano');
  for (const [name, , ] of PARAM_AND_VARS) {
    assert.ok(byName[name], `parâmetro ${name} existe`);
    assert.equal(byName[name].default, undefined, `${name} sem default — vazio é ausência`);
  }
  for (const name of ['moduleButtonBackground', 'moduleButtonText', 'moduleButtonHoverBackground', 'moduleButtonHoverText', 'moduleButtonActiveBackground', 'moduleButtonActiveText', 'moduleButtonBorderColor']) {
    assert.equal(byName[name].type, 'color', `${name} é cor`);
    assert.equal(byName[name].min, undefined);
    assert.equal(byName[name].max, undefined);
  }
  assert.equal(byName.moduleButtonRadius.type, 'number');
  assert.equal(byName.moduleButtonRadius.min, 0);
  assert.equal(byName.moduleButtonRadius.max, 40);
  assert.equal(byName.moduleButtonRadius.label, 'Botões — raio dos cantos (px)');
  assert.equal(byName.moduleButtonFontSize.type, 'number');
  assert.equal(byName.moduleButtonFontSize.min, 10);
  assert.equal(byName.moduleButtonFontSize.max, 32);
  assert.equal(byName.moduleButtonFontSize.label, 'Botões — tamanho da letra (px)');
  assert.deepEqual(byName.moduleButtonFontWeight.type === 'select' ? byName.moduleButtonFontWeight.options.map((option) => [option.value, option.label]) : null,
    [['', 'Padrão'], ['normal', 'Normal'], ['bold', 'Negrito']],
    'peso: três opções com rótulos exatos');
  assert.equal(byName.moduleButtonFontWeight.label, 'Botões — peso da letra');
  assert.deepEqual(byName.moduleButtonTextTransform.type === 'select' ? byName.moduleButtonTextTransform.options.map((option) => [option.value, option.label]) : null,
    [['', 'Padrão'], ['none', 'Normal'], ['uppercase', 'MAIÚSCULAS']],
    'caixa: três opções com rótulos exatos');
  assert.equal(byName.moduleButtonTextTransform.label, 'Botões — caixa da letra');
  assert.deepEqual(
    PARAM_AND_VARS.slice(0, 7).map(([name]) => byName[name].label),
    ['Botões — cor de fundo', 'Botões — cor do texto', 'Botões — fundo ao passar o mouse', 'Botões — texto ao passar o mouse', 'Botões — fundo do botão ativo ou selecionado', 'Botões — texto do botão ativo ou selecionado', 'Botões — cor da borda'],
    'rótulos de cor exatos'
  );
  console.log('ok - catálogo: 11 parâmetros Botões com tipo, faixa, opções, rótulos e sem default');

  /* 2. Cada parâmetro gera a sua variável (item 1 dos testes obrigatórios). */
  for (const [name, varName, value] of PARAM_AND_VARS) {
    const expected = varName === '--mj-button-radius' || varName === '--mj-button-font-size' ? `${value}px`
      : varName === '--mj-button-font-weight' ? '700'
        : String(value);
    assert.equal(moduleBoxStyle({ [name]: value }), `${varName}:${expected}`, `${name} gera ${varName}`);
  }
  // normal vira 400 (bold vira 700, provado acima).
  assert.equal(moduleBoxStyle({ moduleButtonFontWeight: 'normal' }), '--mj-button-font-weight:400');
  assert.equal(moduleBoxStyle({ moduleButtonTextTransform: 'none' }), '--mj-button-text-transform:none');
  console.log('ok - moduleBoxStyle: cada parâmetro preenchido gera a sua variável, peso normal⇒400/bold⇒700');

  /* 3. Limites (0/40 e 10/32); fora da faixa é ignorado. */
  assert.equal(moduleBoxStyle({ moduleButtonRadius: 0 }), '--mj-button-radius:0px');
  assert.equal(moduleBoxStyle({ moduleButtonRadius: 40 }), '--mj-button-radius:40px');
  assert.equal(moduleBoxStyle({ moduleButtonFontSize: 10 }), '--mj-button-font-size:10px');
  assert.equal(moduleBoxStyle({ moduleButtonFontSize: 32 }), '--mj-button-font-size:32px');
  assert.equal(moduleBoxStyle({ moduleButtonRadius: 41 }), '', 'raio acima de 40 ignorado');
  assert.equal(moduleBoxStyle({ moduleButtonRadius: -1 }), '', 'raio negativo ignorado');
  assert.equal(moduleBoxStyle({ moduleButtonFontSize: 9 }), '', 'letra abaixo de 10 ignorada');
  assert.equal(moduleBoxStyle({ moduleButtonFontSize: 33 }), '', 'letra acima de 32 ignorada');
  assert.equal(moduleBoxStyle({ moduleButtonRadius: 7.5 }), '', 'não inteiro ignorado');
  assert.equal(moduleBoxStyle({ moduleButtonRadius: '7' }), '', 'string numérica não entra (grupo Botões só aceita o que o painel gravou: número)');
  console.log('ok - limites: 0/40 e 10/32 aceitos; fora da faixa e não inteiros são ignorados');

  /* 4. Cores válidas e inválidas: o mesmo validador do tipo color. */
  for (const color of ['#0b6e4f', '#ABC', 'rgb(1, 2, 3)', 'rgba(10, 20, 30, 0.5)', 'RGB(255, 128, 0)']) {
    assert.ok(moduleBoxStyle({ moduleButtonBackground: color }).startsWith('--mj-button-bg:'), `cor válida aceita: ${color}`);
  }
  for (const hostile of ['red', 'azul-do-céu', 'url(javascript:alert(1))', 'expression(alert(1))', '#0b6e4f;', 'rgb(1,2,3))', 'rgba(300, 0, 0)', 'rgba(1, 2)', '#12345', '#1234567', '<script>', '{}', 'rgb(1,2,3);background:red']) {
    assert.equal(moduleBoxStyle({ moduleButtonBackground: hostile }), '', `cor inválida ignorada: ${JSON.stringify(hostile)}`);
  }
  // Ponto e vírgula nunca entra no style inline pelas cores.
  assert.equal(moduleBoxStyle({ moduleButtonText: '#fff;}', moduleButtonBorderColor: 'a;b' }), '', 'cor com ; ou texto livre com ; é ignorada inteira');
  assert.equal(moduleBoxStyle({ moduleButtonText: '#fff', moduleButtonBorderColor: 'a;b' }), '--mj-button-color:#fff', 'a cor válida entra e a inválida é ignorada sozinha, sem ; extra');
  console.log('ok - cores: válidas entram; texto livre, url(), expression, ; e canais fora de 0-255 ignorados');

  /* 5. Peso e caixa fora da enumeração são ignorados. */
  assert.equal(moduleBoxStyle({ moduleButtonFontWeight: 'bolder' }), '');
  assert.equal(moduleBoxStyle({ moduleButtonFontWeight: 700 }), '');
  assert.equal(moduleBoxStyle({ moduleButtonTextTransform: 'capitalize' }), '');
  assert.equal(moduleBoxStyle({ moduleButtonTextTransform: 'lowercase' }), '');
  console.log('ok - peso/caixa: fora da enumeração é ignorado');

  /* 6. Combinação com margens, largura e alinhamento: ordem das declarações e
   * inline-block mantido (item 5): posicionamento primeiro, Botões depois. */
  const combined = moduleBoxStyle({
    moduleMarginTop: 10, moduleMarginBottom: 5, moduleMarginRight: 20, moduleWidth: 50, moduleAlign: '',
    moduleButtonBackground: '#0b6e4f', moduleButtonRadius: 7, moduleButtonFontSize: 14,
    moduleButtonFontWeight: 'bold', moduleButtonTextTransform: 'uppercase'
  });
  assert.equal(combined,
    'width:calc(50% - 20px);max-width:100%;box-sizing:border-box;display:inline-block;vertical-align:top;margin-top:10px;margin-bottom:5px;margin-right:20px;--mj-button-bg:#0b6e4f;--mj-button-radius:7px;--mj-button-font-size:14px;--mj-button-font-weight:700;--mj-button-text-transform:uppercase',
    'largura com margem lateral na conta, inline-block mantido e variáveis depois das declarações de posicionamento');
  const centered = moduleBoxStyle({ moduleWidth: 90, moduleAlign: 'center', moduleButtonBackground: '#123456' });
  assert.equal(centered, 'width:90%;max-width:100%;box-sizing:border-box;margin-left:auto;margin-right:auto;--mj-button-bg:#123456');
  assert.ok(!centered.includes('inline-block'), 'centralizado continua sozinho na linha (bloco)');
  console.log('ok - combinação: declarações na ordem documentada e inline-block do lado a lado preservado');

  /* 7. Sem nenhum valor, o HTML é idêntico ao anterior (item 6). */
  {
    const registry = probeRegistry();
    const entry = (settingsJson) => resolveModuleEntries([{ extensionKey: 'probe', position: 'sidebar', enabled: true, settingsJson }]).sidebar[0];
    const plain = registry.renderPosition('sidebar', [{ name: 'probe', position: 'sidebar', order: 0 }], {});
    const emptyNow = registry.renderPosition('sidebar', [entry(JSON.stringify({}))], {});
    assert.equal(emptyNow, plain, 'entries com settings vazios continuam sem invólucro');
    const nullKeys = registry.renderPosition('sidebar', [entry(JSON.stringify({
      moduleButtonBackground: '', moduleButtonText: '', moduleButtonHoverBackground: '', moduleButtonHoverText: '',
      moduleButtonActiveBackground: '', moduleButtonActiveText: '', moduleButtonBorderColor: '',
      moduleButtonRadius: null, moduleButtonFontSize: null, moduleButtonFontWeight: '', moduleButtonTextTransform: ''
    }))], {});
    assert.equal(nullKeys, plain, 'todas as chaves preenchidas com vazio/nulo também não geram invólucro');
    const allInvalid = registry.renderPosition('sidebar', [entry(JSON.stringify({
      moduleButtonBackground: 'tomato', moduleButtonRadius: 999, moduleButtonFontSize: 0,
      moduleButtonFontWeight: 'bold italic', moduleButtonTextTransform: 'Small-caps'
    }))], {});
    assert.equal(allInvalid, plain, 'valores inválidos gravados fora do painel não geram invólucro (HTML idêntico)');
    const boxed = registry.renderPosition('sidebar', [entry(JSON.stringify({ moduleButtonBackground: '#0b6e4f' }))], {});
    assert.equal(boxed, '<div class="mj-module-box" style="--mj-button-bg:#0b6e4f"><section class="module" data-mj-module="probe"><h2>Sonda</h2><p>Corpo</p></section></div>', 'invólucro com a variável no mesmo style de sempre');
  }
  console.log('ok - HTML: sem valores válido é byte a byte o anterior; inválido gravado à mão não muda nada');

  /* 8. O salvar do painel recusa valor inválido (ValidationError), como já
   * faz com margens (item 7) — via admin-service.moduleInstances. */
  {
    const repositories = {
      articles: createFakeRepository([]), categories: createFakeRepository([]), tags: createFakeRepository([]),
      menu: createFakeRepository([]), extensions: createFakeRepository([]), moduleInstances: createFakeRepository([]), siteConfig: createFakeRepository([])
    };
    const admin = createAdminService(repositories);
    const base = { title: 'Sonda', extensionKey: 'articles-latest', position: 'footer' };
    const saved = await admin.moduleInstances.create({ ...base, settings: { limit: 3, moduleButtonBackground: '#0b6e4f', moduleButtonRadius: 7, moduleButtonFontWeight: 'bold' } });
    assert.equal(JSON.parse(saved.settingsJson).moduleButtonBackground, '#0b6e4f');
    assert.equal(JSON.parse(saved.settingsJson).moduleButtonRadius, 7);
    assert.equal(JSON.parse(saved.settingsJson).moduleButtonFontWeight, 'bold');
    const id = saved.id;
    const etag = saved.etag;
    for (const invalid of [
      { moduleButtonBackground: 'red' }, { moduleButtonBackground: 'url(x)' }, { moduleButtonBackground: 'expression(x)' },
      { moduleButtonRadius: 41 }, { moduleButtonRadius: -1 }, { moduleButtonFontSize: 9 }, { moduleButtonFontSize: 33 },
      { moduleButtonFontWeight: 'bolder' }, { moduleButtonTextTransform: 'capitalize' }
    ]) {
      await assert.rejects(() => admin.moduleInstances.update(id, { settings: { ...JSON.parse(saved.settingsJson), limit: 3, ...invalid } }, { etag }), ValidationError, `save recusa: ${JSON.stringify(invalid)}`);
      await assert.rejects(() => admin.moduleInstances.create({ ...base, settings: invalid }), ValidationError, `create recusa: ${JSON.stringify(invalid)}`);
    }
    // save válido com faixa nos extremos passa.
    const edge = await admin.moduleInstances.create({ ...base, settings: { moduleButtonRadius: 0, moduleButtonFontSize: 32, moduleButtonTextTransform: 'none' } });
    assert.equal(JSON.parse(edge.settingsJson).moduleButtonRadius, 0);
  }
  console.log('ok - painel: save recusa cor/texto inválido e número fora da faixa com ValidationError, como margens');

  /* 9. As chaves saem de `settings` do tipo (item 8) — chrome, não parâmetro
   * do módulo — e não viram tipos de módulo. */
  {
    const positioned = resolveModuleEntries([
      { extensionKey: 'probe', position: 'footer', enabled: true, settingsJson: JSON.stringify({ limit: 3, moduleButtonBackground: '#0b6e4f', moduleButtonRadius: 7, moduleButtonFontWeight: 'bold' }) }
    ]);
    assert.deepEqual(positioned.footer[0].settings, { limit: 3 }, 'as 11 chaves Botões saem de settings');
    assert.equal(positioned.footer[0].moduleBoxStyle, '--mj-button-bg:#0b6e4f;--mj-button-radius:7px;--mj-button-font-weight:700');
    const emptyChrome = resolveModuleEntries([
      { extensionKey: 'probe', position: 'footer', enabled: true, settingsJson: JSON.stringify({ moduleButtonBackground: '', moduleButtonRadius: null, moduleButtonFontWeight: '' }) }
    ]);
    assert.equal(emptyChrome.footer[0].settings, undefined, 'chaves Botões vazias também saem de settings');
    const catalog = moduleTypeCatalog([{ key: 'probe', title: 'Probe', type: 'Module', enabled: true, manifestJson: JSON.stringify({ params: [] }) }]);
    assert.ok(!catalog.some((type) => type.key === 'moduleButtonBackground'), 'nomes do grupo Botões não viram tipos de módulo');
  }
  console.log('ok - resolveModuleEntries: chaves Botões extraídas como chrome e não vazam para o módulo');

  /* 10. Coerção do tipo color no save painel: aceita os 4 formatos do
   * validador compartilhado e recusa texto livre. */
  {
    const [definition] = MODULE_ADVANCED_PARAMS.filter((param) => param.name === 'moduleButtonBackground');
    assert.equal(coerceParam(definition, '#0B6E4F'), '#0b6e4f', 'hex 6 minúsculas');
    assert.equal(coerceParam(definition, '#ABC'), '#abc');
    assert.equal(coerceParam(definition, 'RGB(1, 2, 3)'), 'rgb(1, 2, 3)');
    assert.equal(coerceParam(definition, 'rgba(10, 20, 30, 0.5)'), 'rgba(10, 20, 30, 0.5)');
    assert.equal(coerceParam(definition, ''), '', 'vazio é ausência');
    for (const bad of ['red', '#12345', 'rgba(256, 0, 0)', 'url(x)', '#fff;']) assert.throws(() => coerceParam(definition, bad), ValidationError);
  }
  console.log('ok - validador color compartilhado: #rgb, #rrggbb, rgb(), rgba() aceitos; texto livre recusado');
  console.log('module button style: 10 grupos de testes aprovados');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  runModuleButtonStyleTests().catch((error) => { console.error(error); process.exitCode = 1; });
}
