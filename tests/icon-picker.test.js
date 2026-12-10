import assert from 'node:assert/strict';
import { ValidationError } from '../src/libraries/minijoomla/core/contracts.js';
import { iconPickerField, bindIconPicker, colorPickerField, bindColorPicker } from '../src/administrator/components/com_minijoomla/icon-picker.js';
import { renderParamField, readParamInputs, createExtensionPages } from '../src/administrator/components/com_minijoomla/extension-pages.js';
import { ARTICLE_ICON_FIELD } from '../src/administrator/components/com_minijoomla/field-schemas.js';
import { prepareArticleFormValues } from '../src/administrator/components/com_content/src/Model/article.js';
import { normalizeParamDefinitions } from '../src/libraries/minijoomla/application/declared-params.js';

/*
 * 0.19.0 — Frente C: o seletor de ícones no painel — componente reutilizável
 * (busca, escolher, "Sem ícone"), renderParamField de `icon`/`color`, o campo
 * "Ícone" do artigo (attribsJson.icon, gravado/re-lido/validado) e o fluxo
 * completo do formulário de módulo com parâmetros icon/color. A biblioteca e
 * `context.icon` estão em tests/icon-library.test.js. DOM sintético, mesmo
 * padrão das demais suítes do painel.
 */

/* Elemento sintético com listeners por nome (um Map POR elemento, como o
 * DOM real — listeners de elementos diferentes nunca colidem). */
function pickersDouble() {
  const element = (extra = {}) => {
    const handlers = new Map();
    return ({
      value: '', textContent: '', hidden: false, disabled: false, dataset: {}, innerHTML: '',
      classList: { add() {}, remove() {}, contains: () => false },
      setAttribute() {}, getAttribute: () => null,
      addEventListener(name, callback) { handlers.set(name, callback); },
      dispatch(name, event = {}) { return handlers.get(name)?.({ preventDefault() {}, ...event }); },
      ...extra
    });
  };
  return { element };
}

export async function runIconPickerTests() {
  /* 1. Seletor de ícones: HTML com input escondido, busca, escolha e limpeza. */
  const picker = iconPickerField({ pickId: 'p', name: 'param:icone', label: 'Ícone', help: 'Texto de ajuda.', value: 'document' });
  assert.match(picker, /<input type="hidden" name="param:icone" value="document">/, 'valor vive num input escondido com o name do parâmetro');
  assert.match(picker, /data-icon-search/);
  assert.match(picker, /data-icon-clear/);
  assert.match(picker, /data-icon-grid/);
  assert.match(picker, /aria-pressed="true"/, 'opção corrente nasce marcada');
  assert.ok(picker.includes('admin-help'), 'help textual renderiza');
  const untouched = iconPickerField({ pickId: 'p', name: 'param:icone', label: 'Ícone', value: '<script>' });
  assert.ok(untouched.includes('value=""'), 'valor que não é nome da biblioteca não vaza no HTML');
  {
    // DOM sintético: grade com duas opções, busca, botão limpar e input escondido.
    const { element } = pickersDouble();
    const hidden = element({ value: 'document' });
    const search = element({ value: '' });
    const clear = element({ value: '' });
    const options = { document: element({ dataset: { iconOption: 'document' } }), calendar: element({ dataset: { iconOption: 'calendar' }, hidden: false }) };
    const grid = {
      hidden: true,
      querySelectorAll: (selector) => selector === '[data-icon-option].is-selected' ? [options.document] : selector === '[data-icon-option]' ? [options.document, options.calendar] : []
    };
    const currentWrap = element({});
    const scope = {
      querySelector: (selector) => selector === '[data-icon-picker="param:icone"]' ? {
        dataset: {},
        querySelector: (inner) => inner === '[name]' ? hidden : inner === '[data-icon-grid]' ? grid : inner === '[data-icon-search]' ? search : inner === '[data-icon-clear]' ? clear : inner === '[data-icon-current]' ? currentWrap : null
      } : null
    };
    bindIconPicker(scope, 'param:icone');
    // Busca: abrir a grade (hidden) não lança e o filtro esconde o não correspondente.
    await search.dispatch('input');
    assert.equal(grid.hidden, false, 'buscar abre a grade');
    assert.equal(options.document.hidden, false, 'sem termo todo mundo fica visível');
    search.value = 'calend';
    await search.dispatch('input');
    assert.equal(options.document.hidden, true, 'termo filtra por rótulo/keywords');
    assert.equal(options.calendar.hidden, false);
    // Escolher: input escondido recebe o nome e a opção fica selecionada.
    options.document.hidden = false;
    await options.calendar.dispatch('click');
    assert.equal(hidden.value, 'calendar', 'escolher grava o nome no input escondido');
    assert.match(currentWrap.innerHTML, /<span data-icon-current-name>calendar<\/span>/, 'a prévia corrente mostra o nome escolhido');
    // Limpar ("Sem ícone"): volta a vazio.
    await clear.dispatch('click');
    assert.equal(hidden.value, '', '"Sem ícone" limpa o valor');
    assert.equal(currentWrap.innerHTML, '<span data-icon-current-name>Sem ícone</span>', 'limpar volta à prévia sem ícone sem HTML quebrado');
  }

  /* 2. renderParamField: `icon` e `color` usam os seletores (não inputs crus). */
  const [iconDefinition] = normalizeParamDefinitions([{ name: 'icone', type: 'icon', label: 'Ícone', default: '' }]);
  const [colorDefinition] = normalizeParamDefinitions([{ name: 'cor', type: 'color', label: 'Cor', default: '' }]);
  const iconRendered = renderParamField('sonda', iconDefinition, 'calendar');
  assert.match(iconRendered, /data-icon-picker="param:icone"/);
  assert.doesNotMatch(iconRendered, /data-ext-param="icon"/, 'seletor não emite o atributo legado de input');
  assert.match(renderParamField('sonda', iconDefinition, ''), /value=""/, 'sem valor o seletor nasce vazio (válido)');
  const colorRendered = renderParamField('sonda', colorDefinition, '#00aa88');
  assert.match(colorRendered, /type="color"/);
  assert.match(colorRendered, /data-color-clear/);
  assert.match(colorRendered, /Padrão/);
  {
    // readParamInputs lê pelo name: o input escondido/texto é o valor.
    const form = { querySelector: (selector) => selector === '[name="param:icone"]' ? { value: 'calendar' } : selector === '[name="param:cor"]' ? { value: '' } : null };
    const read = readParamInputs(form, [iconDefinition, colorDefinition]);
    assert.deepEqual(read, { icone: 'calendar', cor: '' }, 'leitura segue pelo name do parâmetro');
  }
  {
    // Swatch ↔ texto ↔ "Padrão".
    const { element } = pickersDouble();
    const text = element({ value: '#00AA88' });
    const swatch = element({ value: '#00aa88' });
    const clear = element({ disabled: false });
    const scope = { querySelector: (selector) => selector === '[data-color-picker="param:cor"]' ? { dataset: {}, querySelector: (inner) => inner === '[type="text"]' ? text : inner === '[type="color"]' ? swatch : inner === '[data-color-clear]' ? clear : null } : null };
    bindColorPicker(scope, 'param:cor');
    swatch.value = '#112233';
    await swatch.dispatch('input');
    assert.equal(text.value, '#112233', 'swatch espelha no texto');
    await clear.dispatch('click');
    assert.equal(text.value, '', '"Padrão" limpa = vazio');
  }

  /* 3. Artigo: grava e relê attribsJson.icon; valor inválido é recusado. */
  assert.equal(ARTICLE_ICON_FIELD.name, 'attribs:icon');
  const record = { attribsJson: JSON.stringify({ show_title: 1, future: { keep: true }, images: { image_intro: '/uploads/a.png' } }) };
  const saved = prepareArticleFormValues({}, { record, iconValue: 'calendar' });
  const parsed = JSON.parse(saved.attribsJson);
  assert.equal(parsed.icon, 'calendar');
  assert.equal(parsed.show_title, 1, 'chaves existentes persistem');
  assert.deepEqual(parsed.future, { keep: true });
  assert.equal(parsed.images.image_intro, '/uploads/a.png');
  const cleared = prepareArticleFormValues({}, { record, iconValue: '' });
  assert.equal(cleared.attribsJson, undefined, 'limpar um icon inexistente não regrava (nada mudou)');
  const withIcon = { attribsJson: JSON.stringify({ icon: 'calendar', show_title: 1, future: { keep: true }, images: { image_intro: '/uploads/a.png' } }) };
  const removed = prepareArticleFormValues({}, { record: withIcon, iconValue: '' });
  assert.equal(JSON.parse(removed.attribsJson).icon, undefined, 'vazio remove a chave (Sem ícone)');
  assert.equal(Object.keys(JSON.parse(removed.attribsJson)).length, 3, 'nada além da chave icon sai do objeto');
  const unchangedIcon = prepareArticleFormValues({}, { record: withIcon, iconValue: 'calendar' });
  assert.equal(unchangedIcon.attribsJson, undefined, 'mesmo valor não regrava o attribsJson');
  assert.throws(() => prepareArticleFormValues({}, { record, iconValue: 'nao-existe' }), ValidationError);
  assert.throws(() => prepareArticleFormValues({}, { record, iconValue: '<script>' }), ValidationError);
  const untouchedRecord = prepareArticleFormValues({}, { record });
  assert.equal(untouchedRecord.attribsJson, undefined, 'sem o controle na tela o attribsJson não é tocado');
  const noIcon = prepareArticleFormValues({}, { record: { attribsJson: '{}' }, iconValue: 'document' });
  assert.equal(JSON.parse(noIcon.attribsJson).icon, 'document');

  /* 4. Painel de módulo: formulário renderiza os seletores e o save valida
   * o nome contra a biblioteca (fluxo completo do moduleEditPage). */
  {
    const definitions = normalizeParamDefinitions([
      { name: 'icone', type: 'icon', label: 'Ícone', default: '' },
      { name: 'cor', type: 'color', label: 'Cor de destaque', default: '' }
    ]);
    const settings = { icone: 'calendar' };
    const listeners = new Map();
    const fields = {};
    const form = {
      addEventListener: (name, callback) => listeners.set(name, callback),
      querySelector: (selector) => fields[selector.match(/name="([^"]+)"/)?.[1] ?? ''] ?? null,
      querySelectorAll: () => []
    };
    let saved = null;
    const pages = createExtensionPages({
      adminService: {
        moduleInstances: {
          catalog: async () => [{ key: 'sonda.editor', title: 'Sonda', params: definitions }],
          positions: async () => ({ positions: ['bottom-a'], all: ['bottom-a'], template: 'camap-v3' }),
          batch: async () => [],
          get: async () => ({ id: 19, extensionKey: 'sonda.editor', title: 'Sonda', position: 'bottom-a', ordering: 0, showTitle: true, enabled: true, settingsJson: JSON.stringify(settings) }),
          update: async (id, input) => { saved = input; return { ...input, id }; }
        },
        menu: { available: false },
        categories: { available: false }
      },
      documentRef: { body: { innerHTML: '', querySelector: (selector) => (selector === '[data-ext-form="module"]' ? form : null), querySelectorAll: () => [] } },
      router: { link: (path) => `#${path}`, navigate: async () => {} },
      shell: ({ bodyHtml }) => bodyHtml
    });
    const page = await pages.render({ path: '/moduleInstances/19', params: {} });
    assert.match(page.html, /data-icon-picker="param:icone"/, 'formulário de módulo renderiza o seletor de ícone');
    assert.match(page.html, /data-color-picker="param:cor"/, 'formulário de módulo renderiza o seletor de cor');
    assert.match(page.html, /type="color"/);
    assert.match(page.html, /Padrão/);
    page.bind();
    const submit = listeners.get('submit');
    assert.ok(submit, 'o bind liga o submit do módulo');
    // Campos lidos pelo [name]: icon hidden, texto da cor, e os fixos do módulo.
    Object.assign(fields, {
      'param:icone': { value: 'document' },
      'param:cor': { value: '#00AA88' },
      extensionKey: { value: 'sonda.editor' }, title: { value: 'Sonda' }, position: { value: 'bottom-a' },
      ordering: { value: '0' }, showTitle: { checked: true }, state: { value: 'published' },
      note: { value: '' }, assignment: { value: 'all' }, publishUp: { value: '' }, publishDown: { value: '' }
    });
    await submit({ preventDefault() {} });
    assert.ok(saved, 'o módulo foi gravado');
    assert.equal(saved.settings.icone, 'document', 'o nome escolhido chega ao settings');
    assert.equal(saved.settings.cor, '#00aa88', 'a cor escolhida chega ao settings');
    fields['param:icone'] = { value: 'nao-existe' };
    saved = null;
    await submit({ preventDefault() {} });
    assert.equal(saved, null, 'nome inválido não gravou');
  }

  console.log('ok - seletor de ícones: componente, renderParamField icon/color, campo Ícone do artigo e save do módulo validado');
}
