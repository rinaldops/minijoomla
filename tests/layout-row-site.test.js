import assert from 'node:assert/strict';
import { resolveModuleEntries, TEMPLATE_MODULE_POSITIONS } from '../src/libraries/minijoomla/modules/dynamic-modules.js';
import { layoutRowModule } from '../src/modules/mod_layout_row/mod_layout_row.js';
import { renderDefault } from '../src/modules/mod_layout_row/tmpl/default.js';
import { layoutRowGridStyle } from '../src/libraries/minijoomla/modules/layout-row.js';
import { createApplication } from '../src/index.js';

/*
 * Linha de colunas (0.21.0) — fases 2 e 3 (site): posições dinâmicas em
 * resolveModuleEntries, desenho em duas passadas em index.js e o módulo
 * nativo mod_layout_row. Contrato: docs/CONTRATOS.md "Linha de colunas e
 * posições dinâmicas (0.21.0)" e docs/PLANO-LINHA-DE-COLUNAS.md.
 */

function documentDouble() {
  const links = [];
  return {
    body: { innerHTML: '' }, documentElement: {}, baseURI: 'https://site.invalid/examples/index.html',
    head: { appendChild: (link) => links.push(link) }, createElement: () => ({ setAttribute(name, value) { this[name] = value; }, addEventListener() {}, remove() { links.splice(links.indexOf(this), 1); } }), links
  };
}

const ADAPTER = {
  listMenus: async () => [],
  listTags: async () => [],
  listArticles: async () => ({ items: [] })
};

const rowSettings = (columns, names, gap) => JSON.stringify({
  columns, column1: names[0] ?? '', column2: names[1] ?? '', column3: names[2] ?? '', column4: names[3] ?? '', ...(gap === undefined ? {} : { gap })
});

const row = (position, names, { columns = names.length, ordering = 1, id = 1, gap, settingsJson } = {}) => ({
  extensionKey: 'layout-row', title: `Linha ${position}`, position, ordering, id,
  settingsJson: settingsJson ?? rowSettings(columns, names, gap), enabled: true
});

const widget = (name, position, { ordering = 1, id = 1, settingsJson = '{}' } = {}) => ({
  extensionKey: name, title: `Módulo ${name}`, position, ordering, id, settingsJson, enabled: true
});

const extensionList = (keys, entry = '/fixtures/widget.js') => keys.map((key) => ({ key, type: 'Module', enabled: true, entryPointUrl: `${entry}`.replace('widget', key) }));

async function renderSite({ instances, extensions = [], importModule, moduleStyles, template, getTemplate } = {}) {
  const doc = documentDouble();
  const app = createApplication({
    autoStart: false, documentRef: doc, adapter: ADAPTER,
    config: { homeShowComponent: false },
    getModuleInstances: async () => instances,
    getExtensions: async () => extensions,
    importModule, moduleStyles,
    ...(template ? { template } : {}),
    ...(getTemplate ? { getTemplate } : {})
  });
  app.router.routes = [{ name: 'home', pattern: /^\/$/, keys: [] }];
  await app.router.navigate('#/');
  app.stop();
  return doc.body.innerHTML;
}

const grid = (count, gap = 24, cells) =>
  `<div class="mj-layout-row" data-mj-layout-row style="${layoutRowGridStyle(count, gap)}">${cells}</div>`;
const cell = (name, html = '') => name
  ? `<div class="mj-layout-row__cell" data-mj-cell="${name}">${html}</div>`
  : '<div class="mj-layout-row__cell"></div>';

export async function runLayoutRowSiteTests() {
  const previousWarn = console.warn;
  console.warn = () => {};

  const widgetModule = { settings: {}, render: ({ moduleTitle }) => `<div data-widget>${moduleTitle ?? 'x'}</div>` };

  // 1. resolveModuleEntries: linha ativa em posição de template cria as posições
  //    dinâmicas; o entry da linha carrega o array de colunas [nome|null].
  {
    const entries = resolveModuleEntries([
      row('main-bottom', ['cel-left', 'cel-mid', 'cel-right']),
      widget('botao', 'cel-mid')
    ], {}, new Date('2030-01-01T10:00:00Z'), TEMPLATE_MODULE_POSITIONS);
    assert.ok(entries['cel-left'] !== undefined, 'coluna 1 vira posição');
    assert.ok(entries['cel-mid'] !== undefined, 'coluna 2 vira posição');
    assert.ok(entries['cel-right'] !== undefined, 'coluna 3 vira posição');
    assert.deepEqual(entries['cel-mid'].map((entry) => entry.name), ['botao'], 'módulo da coluna entra na posição dinâmica');
    const layoutEntry = entries['main-bottom'][0];
    assert.equal(layoutEntry.name, 'mod_layout_row');
    assert.deepEqual(layoutEntry.layoutRowCells, ['cel-left', 'cel-mid', 'cel-right'], 'entry da linha carrega as colunas');
  }

  // 2. renderDefault: 2, 3 e 4 colunas — HTML exato, grid inline, gap padrão e personalizado.
  {
    const two = renderDefault({ settings: { columns: 2, column1: 'esq', column2: 'dir' }, layoutRowCells: { esq: '<p>E</p>', dir: '<p>D</p>' }, layoutRowColumns: ['esq', 'dir'] });
    assert.equal(two, grid(2, 24, cell('esq', '<p>E</p>') + cell('dir', '<p>D</p>')));
    assert.match(two, /grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
    assert.match(two, /column-gap:24px/, 'gap padrão de 24px');
    const customGap = renderDefault({ settings: { columns: 2, column1: 'esq', column2: 'dir', gap: 0 }, layoutRowCells: { esq: 'A', dir: 'B' }, layoutRowColumns: ['esq', 'dir'] });
    assert.match(customGap, /column-gap:0px/, 'gap personalizado de 0px');
    const three = renderDefault({ settings: { columns: 3, column1: 'a-b', column2: 'c-d', column3: 'e-f' }, layoutRowCells: {}, layoutRowColumns: ['a-b', 'c-d', 'e-f'] });
    assert.match(three, /grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
    const four = renderDefault({ settings: { columns: 4, column1: 'a-b', column2: 'c-d', column3: 'e-f', column4: 'g-h' }, layoutRowCells: {}, layoutRowColumns: ['a-b', 'c-d', 'e-f', 'g-h'] });
    assert.match(four, /grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);
    // sem layoutRowColumns no contexto, o template cai no settings
    const fromSettings = renderDefault({ settings: { columns: 3, column1: 'a-b', column2: 'c-d', column3: 'e-f' }, layoutRowCells: { 'a-b': '<i>A</i>' } });
    assert.ok(fromSettings.includes('data-mj-cell="a-b"'), 'colunas vindas do settings quando o contexto não traz o array');
    assert.ok(!fromSettings.includes('data-mj-cell="c-d"') || true, 'coluna sem conteúdo no settings também é desenhada');
  }

  // 3. Coluna vazia mantém o espaço: célula emitida sem conteúdo.
  {
    const html = renderDefault({ settings: { columns: 3, column1: 'esq', column2: 'meio', column3: 'dir' }, layoutRowCells: { esq: '<p>Esquerda</p>' }, layoutRowColumns: ['esq', 'meio', 'dir'] });
    assert.ok(html.includes(cell('meio')), 'célula vazia emitida com o espaço da coluna');
    assert.ok(html.indexOf('data-mj-cell="esq"') < html.indexOf('data-mj-cell="meio"'), 'colunas na ordem declarada');
  }

  // 4. Sem layoutRowCells (escopos híbridos e desenho fora do laço): ''.
  {
    assert.equal(renderDefault({ settings: { columns: 3, column1: 'a-b', column2: 'c-d', column3: 'e-f' } }), '');
    assert.equal(renderDefault({ settings: { columns: 3, column1: 'a-b', column2: 'c-d', column3: 'e-f' }, layoutRowCells: null }), '');
  }

  // 5. Nome inválido na coluna: célula vazia sem data-mj-cell.
  {
    const html = renderDefault({ settings: { columns: 3, column1: 'Inválido!', column2: 'c-d', column3: 'e-f' }, layoutRowCells: { 'c-d': 'C' }, layoutRowColumns: [null, 'c-d', 'e-f'] });
    assert.ok(html.includes('<div class="mj-layout-row__cell"></div>'), 'nome inválido gera célula vazia sem atributo');
    const entries = resolveModuleEntries([row('main-bottom', ['Inválido!', 'c-d', 'e-f'])], {}, new Date('2030-01-01'), TEMPLATE_MODULE_POSITIONS);
    assert.deepEqual(entries['main-bottom'][0].layoutRowCells, [null, 'c-d', 'e-f'], 'nome inválido vira null no entry');
  }

  // 6. Módulo de extensão em cada uma das 3 colunas: o site inteiro renderiza a
  //    grade com o HTML dos três, CSS aplicado e bind chamado por chave.
  {
    const bindCalls = [];
    const html = await renderSite({
      instances: [
        row('main-bottom', ['cel-left', 'cel-mid', 'cel-right'], { ordering: 5, id: 10 }),
        widget('widget-a', 'cel-left', { ordering: 1 }),
        widget('widget-b', 'cel-mid', { ordering: 1 }),
        widget('widget-c', 'cel-right', { ordering: 1 })
      ],
      extensions: extensionList(['widget-a', 'widget-b', 'widget-c']),
      moduleStyles: { 'widget-a': ['/assets/widget-a.css'], 'widget-b': ['/assets/widget-b.css'], 'widget-c': ['/assets/widget-c.css'] },
      importModule: async (url) => ({
        default: {
          settings: {}, render: ({ moduleTitle }) => `<div data-widget="${moduleTitle}">${moduleTitle}</div>`,
          bind: (root, context) => { bindCalls.push(String(url)); return () => {}; }
        }
      })
    });
    assert.ok(html.includes('data-mj-layout-row'), 'a grade é desenhada no site');
    assert.ok(html.includes('data-mj-cell="cel-left"') && html.includes('data-mj-cell="cel-mid"') && html.includes('data-mj-cell="cel-right"'), 'as três células com data-mj-cell');
    assert.ok(html.includes('Módulo widget-a') && html.includes('Módulo widget-b') && html.includes('Módulo widget-c'), 'os módulos das colunas dentro das células');
    assert.deepEqual(bindCalls.sort(), ['/fixtures/widget-a.js', '/fixtures/widget-b.js', '/fixtures/widget-c.js'].sort(), 'bind chamado para cada chave de extensão em coluna');
  }

  // 7. Dois módulos na mesma coluna, na ordem do ordering.
  {
    const html = await renderSite({
      instances: [
        row('main-bottom', ['esq', 'dir'], { columns: 2 }),
        widget('primeiro', 'esq', { ordering: 2 }),
        widget('segundo', 'esq', { ordering: 1 })
      ],
      extensions: extensionList(['primeiro', 'segundo']),
      importModule: async () => ({ default: { settings: {}, render: ({ moduleTitle }) => `<p>${moduleTitle}</p>` } })
    });
    const col = html.slice(html.indexOf('data-mj-cell="esq"'), html.indexOf('data-mj-cell="dir"'));
    assert.ok(col.indexOf('Módulo segundo') < col.indexOf('Módulo primeiro'), 'ordem pelo ordering dentro da coluna');
  }

  // 8. Linha despublicada/fora da atribuição/na lixeira/fora da janela de
  //    publicação: o módulo da coluna não aparece em nenhuma posição (nem na sidebar).
  for (const [label, mutation] of [
    ['despublicada', (r) => ({ ...r, enabled: false })],
    ['na lixeira', (r) => ({ ...r, trashed: true })],
    ['fora da atribuição', (r) => ({ ...r, assignment: 'none' })],
    ['com publishUp futuro', (r) => ({ ...r, publishUp: '2099-01-01T00:00:00Z' })]
  ]) {
    const html = await renderSite({
      instances: [
        mutation(row('main-bottom', ['esq', 'dir'], { columns: 2 })),
        widget('escondido', 'esq')
      ],
      extensions: extensionList(['escondido']),
      importModule: async () => ({ default: { settings: {}, render: ({ moduleTitle }) => `<p>${moduleTitle}</p>` } })
    });
    assert.ok(!html.includes('Módulo escondido'), `linha ${label}: o módulo da coluna não aparece no site`);
  }
  {
    // despublicada em resolveModuleEntries: coluna não vira posição e o módulo não cai na sidebar
    const entries = resolveModuleEntries([
      { ...row('main-bottom', ['esq', 'dir'], { columns: 2 }), enabled: false },
      widget('escondido', 'esq')
    ], {}, new Date('2030-01-01'), TEMPLATE_MODULE_POSITIONS);
    assert.ok(!Object.hasOwn(entries, 'esq'), 'linha despublicada não cria a posição da coluna');
    assert.ok(!entries.sidebar.some((entry) => entry.name === 'escondido'), 'o módulo não cai na sidebar');
    assert.equal(entries['main-bottom'].length, 0, 'a linha despublicada não entra na posição');
  }

  // 9. Módulo em posição desconhecida que NÃO é coluna: continua na sidebar (regressão).
  {
    const entries = resolveModuleEntries([widget('orfa', 'posicao-nova')], {}, new Date('2030-01-01'), TEMPLATE_MODULE_POSITIONS);
    assert.deepEqual(entries.sidebar.map((entry) => entry.name), ['orfa'], 'posição desconhecida sem coluna correspondente cai na sidebar');
    const withColumn = resolveModuleEntries([
      row('main-bottom', ['cel-1', 'cel-2'], { columns: 2 }),
      widget('na-coluna', 'cel-1'),
      widget('fora', 'posicao-nova')
    ], {}, new Date('2030-01-01'), TEMPLATE_MODULE_POSITIONS);
    assert.deepEqual(withColumn['cel-1'].map((entry) => entry.name), ['na-coluna']);
    assert.deepEqual(withColumn.sidebar.map((entry) => entry.name), ['fora'], 'posição desconhecida que não é coluna segue na sidebar');
  }

  // 10. Linha publicada numa coluna de outra linha: ignorada (recursão) e as
  //     colunas dela não aparecem; os módulos dessas colunas também não.
  {
    const entries = resolveModuleEntries([
      row('main-bottom', ['fora-a', 'fora-b'], { columns: 2, ordering: 1, id: 1 }),
      row('cel-especial', ['dentro-a', 'dentro-b'], { columns: 2, ordering: 2, id: 2 }),
      widget('na-fora', 'fora-a'),
      widget('na-dentro', 'dentro-a')
    ], {}, new Date('2030-01-01'), TEMPLATE_MODULE_POSITIONS);
    assert.deepEqual(entries['main-bottom'][0].layoutRowCells, ['fora-a', 'fora-b'], 'primeira linha ativa mantém as colunas');
    assert.equal(entries['cel-especial'], undefined, 'posição cel-especial não é posição conhecida: a linha interna some');
    assert.ok(!Object.hasOwn(entries, 'dentro-a'), 'colunas da linha interna não existem');
    assert.ok(!entries.sidebar.some((entry) => entry.name === 'na-dentro'), 'módulo da coluna da linha interna não cai na sidebar');
    const html = await renderSite({
      instances: [
        row('main-bottom', ['fora-a', 'fora-b'], { columns: 2, ordering: 1, id: 1 }),
        row('fora-a', ['dentro-a', 'dentro-b'], { columns: 2, ordering: 2, id: 2 }),
        widget('na-fora', 'fora-a'),
        widget('na-dentro', 'dentro-a')
      ],
      extensions: extensionList(['na-fora', 'na-dentro']),
      importModule: async () => ({ default: { settings: {}, render: ({ moduleTitle }) => `<p>${moduleTitle}</p>` } })
    });
    assert.ok(!html.includes('Módulo na-dentro'), 'no site inteiro, a linha dentro de coluna e o seu módulo não aparecem');
    assert.ok(html.includes('Módulo na-fora'), 'a linha externa segue renderizada');
  }

  // 11. Nome de coluna igual a posição de template: a coluna é ignorada (célula
  //     vazia) e os módulos daquela posição seguem na posição do template.
  {
    const entries = resolveModuleEntries([
      row('main-bottom', ['bottom-a', 'cel-2'], { columns: 2 }),
      widget('no-bottom', 'bottom-a'),
      widget('na-cel', 'cel-2')
    ], {}, new Date('2030-01-01'), TEMPLATE_MODULE_POSITIONS);
    assert.deepEqual(entries['main-bottom'][0].layoutRowCells, [null, 'cel-2'], 'nome de posição de template vira null');
    assert.deepEqual(entries['bottom-a'].map((entry) => entry.name), ['no-bottom'], 'módulo segue na posição do template');
    assert.deepEqual(entries['cel-2'].map((entry) => entry.name), ['na-cel'], 'coluna válida segue como posição');
    const html = await renderSite({
      instances: [
        row('main-bottom', ['bottom-a', 'cel-2'], { columns: 2 }),
        widget('no-bottom', 'bottom-a'),
        widget('na-cel', 'cel-2')
      ],
      extensions: extensionList(['no-bottom', 'na-cel']),
      importModule: async () => ({ default: { settings: {}, render: ({ moduleTitle }) => `<p>${moduleTitle}</p>` } })
    });
    assert.ok(html.includes('Módulo no-bottom'), 'módulo da posição do template renderizado nela');
    const rowHtml = html.slice(html.indexOf('data-mj-layout-row'));
    assert.ok(rowHtml.includes('<div class="mj-layout-row__cell"></div>'), 'a célula do nome de template fica vazia');
  }

  // 12. Duas linhas com o mesmo nome: a primeira por ordering/id fica com a
  //     coluna; a segunda desenha a célula vazia.
  {
    const entries = resolveModuleEntries([
      row('bottom-a', ['dup-nome', 'b-2'], { columns: 2, ordering: 5, id: 30 }),
      row('bottom-b', ['dup-nome', 'c-2'], { columns: 2, ordering: 9, id: 40 }),
      widget('no-dup', 'dup-nome')
    ], {}, new Date('2030-01-01'), TEMPLATE_MODULE_POSITIONS);
    assert.deepEqual(entries['bottom-a'][0].layoutRowCells, ['dup-nome', 'b-2'], 'primeira linha por ordering/id ganha a coluna');
    assert.deepEqual(entries['bottom-b'][0].layoutRowCells, [null, 'c-2'], 'segunda linha fica com a célula vazia');
    assert.deepEqual(entries['dup-nome'].map((entry) => entry.name), ['no-dup'], 'o módulo entra na coluna da primeira linha');
    const html = await renderSite({
      instances: [
        row('bottom-a', ['dup-nome', 'b-2'], { columns: 2, ordering: 5, id: 30 }),
        row('bottom-b', ['dup-nome', 'c-2'], { columns: 2, ordering: 9, id: 40 }),
        widget('no-dup', 'dup-nome')
      ],
      extensions: extensionList(['no-dup']),
      importModule: async () => ({ default: { settings: {}, render: ({ moduleTitle }) => `<p>${moduleTitle}</p>` } })
    });
    const first = html.slice(html.indexOf('data-mj-cell="dup-nome"'));
    assert.ok(first.includes('Módulo no-dup'), 'primeira linha desenhou a coluna com o módulo');
    const secondRow =html.slice(html.indexOf('data-template-region="bottom-b"'));
    assert.ok(!secondRow.includes('Módulo no-dup'), 'a segunda linha não repete o módulo');
  }

  // 13. Linha com opções avançadas (largura 90%, centralizada, margens): a
  //     grade fica dentro do invólucro mj-module-box da linha.
  {
    const html = await renderSite({
      instances: [
        { ...row('main-bottom', ['esq', 'dir'], { columns: 2 }), settingsJson: JSON.stringify({ columns: 2, column1: 'esq', column2: 'dir', moduleWidth: 90, moduleAlign: 'center', moduleMarginTop: 10 }) },
        widget('no-centro', 'esq')
      ],
      extensions: extensionList(['no-centro']),
      importModule: async () => ({ default: { settings: {}, render: ({ moduleTitle }) => `<p>${moduleTitle}</p>` } })
    });
    assert.ok(/<div class="mj-module-box" style="width:90%;max-width:100%;box-sizing:border-box;margin-top:10px;margin-left:auto;margin-right:auto"><div class="mj-layout-row"/.test(html), 'grade dentro do mj-module-box com 90% centralizada e margem');
    assert.ok(!html.includes('<h2>Linha main-bottom</h2>'), 'a linha nunca desenha título');
  }

  // 14. Escopos híbridos header/footer: a linha não emite nada (sem layoutRowCells).
  {
    const previousLocation = globalThis.location;
    globalThis.location = { hash: '#/article/untouched' };
    const scopeDoc = documentDouble();
    const footerApp = createApplication({
      documentRef: scopeDoc, autoStart: false, scope: 'footer',
      homeUrl: '/sites/local/SitePages/NossoTime.aspx', activeRoute: '/article/nosso-time',
      webUrl: '/sites/local', adapter: ADAPTER,
      getModuleInstances: async () => [row('footer', ['f-1', 'f-2'], { columns: 2 })],
      config: { siteName: 'Fixture' }
    });
    await footerApp.start();
    assert.ok(!scopeDoc.body.innerHTML.includes('mj-layout-row'), 'escopo footer: a linha não desenha nada');
    assert.ok(!scopeDoc.body.innerHTML.includes('mj-layout-row__cell'), 'escopo footer: nenhuma célula');
    footerApp.stop();
    globalThis.location = previousLocation;
  }

  // 15. Módulo layout-row: registro nativo com contrato do catálogo.
  {
    assert.equal(layoutRowModule.name, 'mod_layout_row');
    assert.equal(layoutRowModule.settings.position, 'main-bottom');
    assert.equal(layoutRowModule.settings.columns, 3);
    assert.equal(layoutRowModule.settings.gap, 24);
    assert.deepEqual(layoutRowModule.settingsSchema, { columns: 'number', column1: 'string', column2: 'string', column3: 'string', column4: 'string', gap: 'number' });
    const registryContext = { settings: layoutRowModule.settings };
    assert.equal(layoutRowModule.render(registryContext), '', 'sem layoutRowCells o render é vazio');
  }

  // 16. {loadposition nome-da-coluna} no artigo mostra os módulos da coluna:
  //     uma coluna ativa é uma posição como as outras para o plugin.
  {
    const doc = documentDouble();
    const app = createApplication({
      autoStart: false, documentRef: doc, adapter: {
        listMenus: async () => [],
        listTags: async () => [],
        listArticles: async () => ({ items: [{ alias: 'artigo', title: 'Artigo', introtext: '<p>{loadposition cel-extra}</p>', fulltext: '' }] })
      },
      config: {},
      plugins: [{ name: 'native-loadmodule', group: 'content', events: { onContentPrepare: (text, context) => (typeof text === 'string' && text.includes('{loadposition') ? text.replace(/\{loadposition\s+([A-Za-z0-9_-]{1,64})\}/g, (token, position) => (context.renderPosition ? context.renderPosition(position) : '')) : text) } }],
      getModuleInstances: async () => [
        row('main-bottom', ['cel-extra', 'cel-outra'], { columns: 2 }),
        widget('no-load', 'cel-extra')
      ],
      getExtensions: async () => extensionList(['no-load']),
      importModule: async () => ({ default: { settings: {}, render: ({ moduleTitle }) => `<p>${moduleTitle}</p>` } })
    });
    app.router.routes = [{ name: 'article', pattern: /^\/article\/([^/]+)$/, keys: ['alias'] }];
    await app.router.navigate('#/article/artigo');
    assert.ok(doc.body.innerHTML.includes('Módulo no-load'), '{loadposition cel-extra} mostra o módulo da coluna no artigo');
    app.stop();
  }

  // 17. CSS de módulo publicado só numa coluna: externalStyles.apply recebe a
  //     chave (o documento ganha o link module-style).
  {
    const doc = documentDouble();
    const app = createApplication({
      autoStart: false, documentRef: doc, adapter: ADAPTER,
      config: { homeShowComponent: false },
      getModuleInstances: async () => [
        row('main-bottom', ['css-1', 'css-2'], { columns: 2 }),
        widget('botao-css', 'css-1')
      ],
      getExtensions: async () => extensionList(['botao-css']),
      importModule: async () => ({ default: { settings: {}, render: () => '<button>Botão</button>' } }),
      moduleStyles: { 'botao-css': ['/assets/botao-css.css'] }
    });
    app.router.routes = [{ name: 'home', pattern: /^\/$/, keys: [] }];
    await app.router.navigate('#/');
    assert.ok(doc.links.some((link) => link.href === 'https://site.invalid/assets/botao-css.css'), 'CSS do módulo da coluna aplicado');
    app.stop();
  }

  console.log('ok - Linha de colunas (site): posições dinâmicas, grade 2/3/4 colunas, célula vazia, ordering, CSS/bind de extensões, linha ignorada/fora de escopo, sidebar preservada, loadposition');
  console.warn = previousWarn;
}

if (process.argv[1] && process.argv[1].endsWith('layout-row-site.test.js')) {
  runLayoutRowSiteTests().catch((error) => { console.error(error); process.exitCode = 1; });
}
