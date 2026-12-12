import assert from 'node:assert/strict';
import { toMenuFormValues, prepareMenuFormValues } from '../src/administrator/components/com_menus/src/Model/menu-item.js';
import { buildMenuPath, parseMenuPath } from '../src/libraries/minijoomla/application/menu-path.js';
import { ValidationError } from '../src/libraries/minijoomla/core/contracts.js';

/*
 * R-01 (PLANO-R-01 §2.3, frente "preservação sem seletor"): abrir e salvar um
 * item de menu reconhecido com `viewLayout=<nome>` no path canônico mantém a
 * escolha, sem seletor no formulário — o valor vem do próprio registro em
 * `prepareMenuFormValues` (rawValues sem viewLayout). Caminhos custom e legados
 * `layout=list` continuam intocados byte a byte; uma URL externa RECONHECIDA
 * (type url) é reconstruída de `targetUrl` (validação http(s)), nunca copiada do
 * registro — criar e editar a URL funcionam; os demais parâmetros de categoria
 * (orderBy, articleList, filterField) são preservados junto. Um envio
 * explícito de `viewLayout` (futuro seletor) tem precedência: `''` remove a
 * escolha; inválido é recusado. Trocar o tipo no formulário não carrega o
 * layout do alvo anterior.
 */

// O fluxo real do painel: abrir devolve values; salvar lê do formulário SOMENTE os
// campos editáveis de MENU_FIELDS (readEditableFormValues exclui o path readOnly e
// não existe campo viewLayout ainda) e chama prepare com o registro original.
const EDITABLE_MENU_KEYS = ['title', 'menuType', 'targetCategory', 'articleOrder', 'articleList', 'filterField', 'targetArticle', 'targetTag', 'targetUrl', 'parentId', 'published', 'ordering'];
function formValuesOf(record, rawValues = {}) {
  const values = toMenuFormValues(record);
  const form = Object.fromEntries(EDITABLE_MENU_KEYS.map((key) => [key, values[key]]).filter(([, value]) => value !== undefined));
  return prepareMenuFormValues({ ...form, ...rawValues }, record);
}

export function runR01MenuPreservacaoTests() {
  // 1. Preservação por tipo com view: abrir+salvar reconstrói o MESMO path, com a escolha intacta.
  const cases = [
    { menuType: 'home', path: buildMenuPath({ type: 'home', viewLayout: 'grade' }) },
    { menuType: 'article', path: buildMenuPath({ type: 'article', article: 'a-b', viewLayout: 'alternativo' }) },
    { menuType: 'category', path: buildMenuPath({ type: 'category', category: 'noticias', viewLayout: 'compacto' }) },
    { menuType: 'tag', path: buildMenuPath({ type: 'tag', tag: 'copa-2026', viewLayout: 'grade' }) },
    { menuType: 'tags', path: buildMenuPath({ type: 'tags', viewLayout: 'grade' }) },
    { menuType: 'search', path: buildMenuPath({ type: 'search', viewLayout: 'compacto' }) },
    { menuType: 'archive', path: buildMenuPath({ type: 'archive', viewLayout: 'grade' }) }
  ];
  for (const { menuType, path } of cases) {
    const record = { id: 7, title: 'Menu', path };
    const values = toMenuFormValues(record);
    assert.equal(values.menuType, menuType, `abrir reconhece o tipo: ${path}`);
    assert.equal(values.viewLayout, parseMenuPath(path).viewLayout, `abrir devolve viewLayout: ${path}`);
    const saved = formValuesOf(record);
    assert.equal(saved.path, path, `salvar sem viewLayout no envio preserva o path canônico: ${path}`);
    assert.equal(parseMenuPath(saved.path).viewLayout, parseMenuPath(path).viewLayout, `viewLayout sobrevive ao salvar: ${path}`);
    assert.equal('viewLayout' in saved, false, 'viewLayout nunca vira campo do registro: apenas o path carrega a escolha');
  }

  // 2. Parâmetros de categoria preservados JUNTO com viewLayout (ordem canônica completa).
  const full = buildMenuPath({ type: 'category', category: 'noticias', articleOrder: 'title-asc', articleList: 'table', filterField: 'show', viewLayout: 'grade' });
  assert.equal(full, '/category/noticias?orderBy=title-asc&articleList=table&filterField=show&viewLayout=grade');
  const savedFull = formValuesOf({ id: 8, title: 'Lista', path: full }, { targetCategory: 'noticias' });
  assert.equal(savedFull.path, full, 'todos os parâmetros de categoria + viewLayout sobrevivem ao salvar');
  // Mudar só a categoria mantém o layout e os demais parâmetros.
  const changed = formValuesOf({ id: 8, title: 'Lista', path: full }, { targetCategory: 'outra' });
  assert.equal(changed.path, '/category/outra?orderBy=title-asc&articleList=table&filterField=show&viewLayout=grade', 'mudar o alvo preserva viewLayout e demais parâmetros');

  // 3. Abrir+salvar devolve o MESMO path: custom não canônico é preservado byte
  // a byte; url CANÔNICA (mesmo com query — a query pertence à URL externa,
  // parseMenuPath devolve type url com o texto inteiro como alvo) é reconstruída
  // por buildMenuPath e a reconstrução devolve o texto idêntico.
  for (const path of ['https://example.org/x', 'https://example.org/x?viewLayout=z', '/qualquer?a=1', '/category/a?viewLayout=alternativo&orderBy=x', '/category/a?layout=list&viewLayout=alternativo']) {
    const record = { id: 9, title: 'X', path };
    const values = toMenuFormValues(record);
    assert.equal(formValuesOf(record).path, path, `abrir+salvar devolve o MESMO path: ${path}`);
    if (values.menuType === 'custom') assert.equal(values.viewLayout, '', `custom não expõe viewLayout: ${path}`);
    if (values.menuType === 'url') assert.ok(/^https?:\/\//i.test(record.path ?? ''), `url abre com o texto inteiro como alvo: ${path}`);
  }
  // URL externa reconhecida (type url) também não ganha viewLayout ao salvar.
  const urlSaved = formValuesOf({ id: 10, title: 'Externa', path: 'https://example.org/y' }, { menuType: 'url', targetUrl: 'https://example.org/y' });
  assert.equal(urlSaved.path, 'https://example.org/y', 'url externa salva igual, sem viewLayout');

  // 3b. Correção da revisão (menu-item.js `url` como custom): o tipo `url` é
  // RECONSTRUÍDO de `targetUrl` (alvo editável) — nunca copia `record.path`.
  // Fluxo real do painel: criar é `/menu/new` com `record = {}` (sem path) e o
  // usuário troca o tipo para url e digita o alvo; editar abre o registro, o
  // usuário digita a URL nova e salva.
  const urlCreated = formValuesOf({}, { menuType: 'url', targetUrl: 'https://example.org/pagina' });
  assert.equal(urlCreated.path, 'https://example.org/pagina', 'criar item url novo grava a URL digitada (record sem path)');
  const urlEdited = formValuesOf({ id: 17, title: 'Externa', path: 'https://example.org/antiga' }, { targetUrl: 'https://example.org/nova' });
  assert.equal(urlEdited.path, 'https://example.org/nova', 'editar item url grava a URL digitada, não a do registro');
  // Abrir um registro url + salvar sem tocar em nada devolve a MESMA URL (round-trip).
  const urlRound = formValuesOf({ id: 18, title: 'Externa', path: 'https://example.org/mesma' });
  assert.equal(urlRound.path, 'https://example.org/mesma', 'abrir+salvar url devolve a URL do registro');
  // Alvo inválido continua recusado pela validação http(s) do buildMenuPath —
  // criação e edição, com e sem registro.
  for (const raw of [{ targetUrl: 'javascript:alert(1)' }, { targetUrl: '' }, { targetUrl: 'ftp://x' }]) {
    assert.throws(() => formValuesOf({}, { menuType: 'url', ...raw }), ValidationError, `criar url inválida recusada: ${raw.targetUrl}`);
    assert.throws(() => formValuesOf({ id: 19, title: 'X', path: 'https://example.org/antiga' }, { menuType: 'url', ...raw }), ValidationError, `editar url inválida recusada: ${raw.targetUrl}`);
  }
  // viewLayout explícito em url segue sendo apenas ignorado (nunca vira parâmetro).
  assert.equal(formValuesOf({ id: 20, title: 'U', path: 'https://example.org/w' }, { targetUrl: 'https://example.org/w', viewLayout: 'grade' }).path, 'https://example.org/w', 'url editada não ganha viewLayout');
  assert.ok(!formValuesOf({ id: 21, title: 'U', path: 'https://example.org/v' }, { targetUrl: 'https://example.org/v2', viewLayout: 'grade' }).path.includes('viewLayout'), 'edição de url com layout explícito não o persiste');

  // 4. Legado layout=list: salvar continua produzindo o canônico novo (sem viewLayout, como hoje).
  const legacy = '/category/a?layout=list&articleList=show&filterField=show';
  const legacySaved = formValuesOf({ id: 11, title: 'Legado', path: legacy });
  assert.equal(legacySaved.path, '/category/a?articleList=table&filterField=show', 'legado sai canônico novo, sem viewLayout (comportamento 0.17.39 mantido)');
  assert.equal(toMenuFormValues({ path: legacy }).viewLayout, '', 'legado não expõe viewLayout');

  // 5. Envio explícito do futuro seletor: valor válido entra no path; `''` remove; inválido recusa.
  const record = { id: 12, title: 'Menu', path: '/article/a?viewLayout=grade' };
  assert.equal(formValuesOf(record, { viewLayout: 'compacto' }).path, '/article/a?viewLayout=compacto', 'envio explícito tem precedência');
  assert.equal(formValuesOf(record, { viewLayout: '' }).path, '/article/a', 'envio vazio remove a escolha');
  assert.throws(() => prepareMenuFormValues({ title: 'X', menuType: 'article', targetArticle: 'a', viewLayout: 'Grade' }, record), (error) => error instanceof ValidationError && error.message === 'Layout da view inválido.');
  assert.throws(() => prepareMenuFormValues({ title: 'X', menuType: 'article', targetArticle: 'a', viewLayout: '1a' }, record), ValidationError, 'nome inválido recusado');
  // Envio explícito em tipos sem view (url) nunca vira parâmetro.
  assert.equal(formValuesOf({ id: 13, title: 'U', path: 'https://example.org/z' }, { menuType: 'url', targetUrl: 'https://example.org/z', viewLayout: 'grade' }).path, 'https://example.org/z', 'url ignora viewLayout explícito');

  // 6. Sem viewLayout no registro, nada muda (regressão: salvar nunca cria a chave).
  for (const path of ['/', '/tags', '/search', '/archive', '/article/a', '/tag/t', '/category/x', '/category/x?articleList=blog', '/category/x?orderBy=title-asc&articleList=table&filterField=show']) {
    const recordPlain = { id: 14, title: 'P', path };
    const saved = formValuesOf(recordPlain);
    assert.equal(saved.path, path, `sem viewLayout: path idêntico (${path})`);
    assert.ok(!saved.path.includes('viewLayout'), `sem viewLayout no path final: ${path}`);
    assert.equal(toMenuFormValues(recordPlain).viewLayout, '', `abrir sem viewLayout devolve '': ${path}`);
  }

  // 7. Registro novo (create): sem viewLayout no envio não herda nada e não quebra.
  const created = prepareMenuFormValues({ title: 'Novo', menuType: 'category', targetCategory: 'x' });
  assert.equal(created.path, '/category/x', 'registro novo segue igual');
  const createdWith = prepareMenuFormValues({ title: 'Novo', menuType: 'category', targetCategory: 'x', viewLayout: 'grade' });
  assert.equal(createdWith.path, '/category/x?viewLayout=grade', 'registro novo com seletor futuro grava a escolha');

  // 8. Trocar o tipo no formulário não carrega o layout do alvo anterior (a escolha pertence ao alvo).
  const switchRecord = { id: 15, title: 'Troca', path: '/category/x?viewLayout=grade' };
  assert.equal(formValuesOf(switchRecord, { menuType: 'tags' }).path, '/tags', 'trocar category→tags descarta o layout antigo');
  assert.equal(formValuesOf(switchRecord, { menuType: 'article', targetArticle: 'y' }).path, '/article/y', 'trocar category→article descarta o layout antigo');
  // Trocar custom→category não herda layout (custom não tem viewLayout).
  assert.equal(formValuesOf({ id: 16, title: 'C', path: '/qualquer?x=1' }, { menuType: 'category', targetCategory: 'z' }).path, '/category/z', 'custom→category não herda layout');
  // O alvo novo com envio explícito define o layout do novo alvo normalmente.
  assert.equal(formValuesOf(switchRecord, { menuType: 'tags', viewLayout: 'compacto' }).path, '/tags?viewLayout=compacto', 'envio explícito no tipo trocado vale');

  console.log('ok - com_menus model R-01: preservação de viewLayout ao abrir/salvar sem seletor, custom/legado byte a byte, url reconstruída de targetUrl (criar/editar/round-trip e http(s) validado), parâmetros de categoria intactos, envio explícito validado, troca de tipo não carrega layout');
}

if (process.argv[1] && import.meta.url === new URL(`file:///${process.argv[1].replace(/\\/g, '/')}`).href) {
  try { runR01MenuPreservacaoTests(); } catch (error) { console.error(error); process.exitCode = 1; }
}
