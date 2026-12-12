import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkModuleFolder } from '../scripts/padrao-modulos-check.mjs';
import { parseJoomlaManifest } from '../src/libraries/minijoomla/application/joomla-manifest.js';
import { renderModuleForm } from '../src/administrator/components/com_modules/tmpl/module/edit.js';
import { createModuleRegistry } from '../src/libraries/minijoomla/modules/registry.js';

/*
 * Auditoria dos 9 pacotes CAMAP-V3 (fase 2, trilha 1, docs/PADRAO-MODULOS.md):
 * além do verificador scripts/padrao-modulos-check.mjs (seções 3 e 5), cada
 * pacote prova por execução os itens da auditoria tipo a tipo (revisão,
 * importante 3):
 *   (a) o XML gera a aba "Parâmetros" do formulário de instância sem nenhum
 *       campo com prefixo `module` (reservado ao núcleo, seção 3);
 *   (b) o `render` do module.js com os settings padrão funciona dentro de
 *       div.mj-module-box (margens + grupo Botões do Avançado) e dentro de
 *       uma célula de Linha de colunas — pelo registry.renderPosition, com a
 *       mesma marcação `data-mj-cell` do tmpl do layout-row;
 *   (c) um settings com chaves `moduleButton*` não vaza para o HTML.
 *
 * Importante 2 da revisão: CAMAP ausente NÃO é aprovação. O irmão
 * ../CAMAP-V3/minijoomla-template/xml-packages é requisito desta suíte e a
 * ausência dele FALHA com mensagem clara. A única exceção é o filho
 * standalone do runner.test.js, a cópia do MINIJOOMLA sem a closure de
 * parsers (tmp/step2/camap-source — a mesma marcação requiresParserClosure
 * de tests/run-tests.js) e sem irmãos: nesse modo a auditoria imprime
 * INCOMPLETO — execução incompleta, nunca confundida com aprovação.
 *
 * As margens da Missão e da Faixa de apresentação (feature_band) são
 * PERMITIDAS: o rótulo "Espaço interno … (px)" classifica o parâmetro como
 * espaço interno do próprio bloco (docs/PADRAO-MODULOS.md, seção 3).
 */

const CAMAP_PACKAGES = '../../CAMAP-V3/minijoomla-template/xml-packages';
/* Mesma closure que tests/run-tests.js exige para esta suíte
 * (requiresParserClosure): presente no checkout de desenvolvimento,
 * ausente na cópia standalone do runner. */
const PARSER_CLOSURE = '../tmp/step2/camap-source';

const PACKAGE_DIRECTORIES = [
  'mod_camap_v3_category_cards', 'mod_camap_v3_feature_band', 'mod_camap_v3_footer',
  'mod_camap_v3_hero', 'mod_camap_v3_links_band', 'mod_camap_v3_mission',
  'mod_camap_v3_news_band', 'mod_camap_v3_page_header', 'mod_camap_v3_page_toc'
];

/* (b) Célula de Linha de colunas: mesma marcação do tmpl do layout-row
 * (src/modules/mod_layout_row/tmpl/default.js) — o conteúdo da célula é o
 * HTML da posição, pronto do registry. */
const cell = (content) => `<div class="mj-layout-row__cell" data-mj-cell="col-a">${content}</div>`;

/* Opções do Avançado mínimas (uma margem + duas do grupo Botões), as mesmas
 * do teste nativo: qualquer campo preenchido gera o invólucro com as
 * declarações validadas. */
const BOX_STYLE = 'margin-top:10px;--mj-button-bg:#0b6e4f;--mj-button-radius:7px';
const MODULE_BUTTON_KEYS = { moduleButtonBackground: '#0b6e4f', moduleButtonText: '#zzz-nao-vaza', moduleButtonRadius: 7 };
const LEAK_MARKERS = ['moduleButton', '#zzz-nao-vaza'];

/* (a) Formulário mínimo com o tipo do pacote (params do XML), o mesmo
 * esqueleto da auditoria nativa (tests/padrao-modulos-nativos.test.js). */
function moduleFormOf(typeKey, params) {
  return renderModuleForm({
    isNew: false, typeKey, type: { key: typeKey, title: typeKey, params },
    catalog: [], positions: { template: 'cassiopeia', positions: ['main-bottom'], all: ['main-bottom', 'sidebar'], columns: [] },
    menu: [], categories: [], settings: {}, paramValues: {}, state: 'published', tokens: new Set(),
    initialDates: { publishUp: '', publishDown: '' }, values: { title: typeKey, position: 'main-bottom', ordering: 0, showTitle: true },
    legacyScope: false, legacyPlan: { convertible: false, reason: 'unsupported-kind' }, link: (path) => `#${path}`
  });
}

/* Extração da aba Parâmetros: o painel admin-tab-module-params-panel vem
 * depois do rótulo da aba e antes da aba Atribuição. */
function paramsTabOf(html) {
  const panel = html.slice(html.indexOf('id="admin-tab-module-params-panel"'));
  return panel.slice(0, panel.indexOf('id="admin-tab-module-assignment-panel"'));
}

async function camapSiblingPresent() {
  const sibling = new URL(CAMAP_PACKAGES, import.meta.url);
  try { await lstat(sibling); } catch (error) { if (error.code === 'ENOENT') return false; throw error; }
  const stats = await lstat(sibling);
  if (!stats.isDirectory()) throw new Error('CAMAP-V3 xml-packages existe mas não é uma pasta.');
  return true;
}

/* Marca do modo standalone: a closure de parsers que o verificador
 * precisa (scripts/padrao-modulos-check.mjs) também falta na cópia que o
 * runner testa sozinha. Presente ⇒ checkout completo: CAMAP é requisito. */
function parserClosurePresent() {
  const closure = fileURLToPath(new URL(PARSER_CLOSURE, import.meta.url));
  return existsSync(closure) && statSync(closure).isDirectory();
}

/* (b) Dados mínimos por pacote para o render produzir o HTML próprio dele
 * com os settings padrão (os módulos CAMAP são honestos com dados vazios:
 * sem contexto, vários saem da composição de propósito). Só mission e
 * page_toc têm ESTADO VAZIO POR DESIGN no settings padrão (quote vazia ⇒
 * "Nenhuma citação configurada."; category vazia ⇒ autolimitação sem
 * desenho) e por isso a prova do desenho usa o parâmetro próprio de uma
 * instância real preenchido, documentado aqui; os demais 7 desenham com
 * exatamente os settings padrão do module.js. */
const CONTEXTS = {
  mod_camap_v3_category_cards: { articles: [{ alias: 'artigo', title: 'Artigo', introtext: '<p>Intro</p>', categoryAlias: 'news', publishUp: '2026-01-01T00:00:00Z', state: 'Published' }] },
  mod_camap_v3_feature_band: { article: { alias: 'artigo', title: 'Artigo', introtext: '<p>Intro</p>', fulltext: '' }, articles: [] },
  mod_camap_v3_footer: { menus: [], siteName: 'Site' },
  mod_camap_v3_hero: {},
  mod_camap_v3_links_band: { articles: [{ alias: 'artigo', title: 'Artigo', introtext: '', categoryAlias: 'links', publishUp: '2026-01-01T00:00:00Z' }] },
  mod_camap_v3_mission: { sanitizeEditorHtml: (html) => String(html ?? '') },
  mod_camap_v3_news_band: { featuredArticles: [{ alias: 'artigo', title: 'Artigo', introtext: '<p>Intro</p>', categoryAlias: 'news', featured: true, publishUp: '2026-01-01T00:00:00Z' }] },
  mod_camap_v3_page_header: { activePath: '/category/news', menus: [], categories: [{ id: 1, title: 'News', alias: 'news' }], articles: [] },
  mod_camap_v3_page_toc: { articleLink: (alias) => `#/article/${encodeURIComponent(alias)}`, activePath: '/category/news', articles: [{ alias: 'artigo', title: 'Artigo', categoryAlias: 'news', publishUp: '2026-01-01T00:00:00Z' }] }
};

/* Instância mínima quando o padrão é vazio por design (mission: quote;
 * page_toc: category). */
const INSTANCE_SETTINGS = {
  mod_camap_v3_mission: { quote: '<p>Crença institucional</p>' },
  mod_camap_v3_page_toc: { category: 'news' }
};

/* Item raiz que cada pacote desenha (o identificador próprio do HTML). */
const ROOT_MARKER = {
  mod_camap_v3_category_cards: 'camap-v3-category-cards',
  mod_camap_v3_feature_band: 'camap-v3-feature-band',
  mod_camap_v3_footer: 'camap-v3-footer',
  mod_camap_v3_hero: 'camap-v3-hero',
  mod_camap_v3_links_band: 'camap-v3-links-band',
  mod_camap_v3_mission: 'camap-v3-mission',
  mod_camap_v3_news_band: 'camap-v3-news-band',
  mod_camap_v3_page_header: 'camap-v3-page-header',
  mod_camap_v3_page_toc: 'camap-v3-page-toc'
};

export async function runPadraoModulosCamapTests({ report = console.log } = {}) {
  assert.equal(PACKAGE_DIRECTORIES.length, 9, 'os 9 pacotes CAMAP entram na auditoria');
  if (!(await camapSiblingPresent())) {
    if (parserClosurePresent()) {
      throw new Error([
        'padrao modulos camap: ../CAMAP-V3/minijoomla-template/xml-packages ausente — auditoria CAMAP não executada.',
        'Este checkout tem a closure de parsers (tmp/step2/camap-source), então é ambiente completo e os 9 pacotes CAMAP são requisito da padronização: traga o irmão CAMAP-V3 antes de aprovar.'
      ].join(' '));
    }
    report('INCOMPLETO - auditoria CAMAP não executada (checkout sem CAMAP-V3)');
    return;
  }
  const packagesRoot = fileURLToPath(new URL(`${CAMAP_PACKAGES}/`, import.meta.url));

  /* Verificador: seções 3 e 5 do padrão em cada pacote completo. */
  const violations = [];
  let audited = 0;
  for (const packageName of PACKAGE_DIRECTORIES) {
    const packageRoot = join(packagesRoot, packageName);
    const result = await checkModuleFolder(packageRoot);
    audited += 1;
    for (const violation of result.violations) violations.push(`${result.name} ${violation.rule}: ${violation.message}`);
  }
  assert.equal(audited, 9, 'cada pacote foi auditado');
  assert.deepEqual(violations, [], 'os 9 pacotes CAMAP cumprem o padrão (margens "Espaço interno" permitidas pela seção 3)');

  /* (a)+(b)+(c) tipo a tipo. */
  for (const packageName of PACKAGE_DIRECTORIES) {
    const manifestXml = readFileSync(join(packagesRoot, packageName, 'modules', packageName, `${packageName}.xml`), 'utf8');
    const manifest = parseJoomlaManifest(manifestXml, { baseUrl: '/padrao/', manifestPath: `modules/${packageName}/${packageName}.xml` });
    assert.equal(manifest.element, packageName, `${packageName}: o XML é do próprio pacote`);

    /* (a) Formulário: a aba Parâmetros gerada pelo XML sem campo `module*`. */
    const paramsTab = paramsTabOf(moduleFormOf(packageName, manifest.params));
    assert.ok(paramsTab.length > 0, `${packageName}: a aba Parâmetros é desenhada a partir do XML`);
    assert.doesNotMatch(paramsTab, /name="param:module/, `${packageName}: nenhum campo com prefixo "module" na aba Parâmetros`);
    assert.ok(manifest.params.length > 0 && manifest.params.every((param) => !/^module/.test(param.name)), `${packageName}: o XML declara só parâmetros próprios (sem prefixo "module")`);

    /* (b) Render pelo registry com os settings padrão do module.js: sem
     * invólucro, com invólucro do Avançado e dentro da célula. */
    const imported = await import(pathToFileURL(join(packagesRoot, packageName, 'modules', packageName, 'module.js')).href);
    const moduleObject = imported.default;
    assert.ok(moduleObject && typeof moduleObject.render === 'function', `${packageName}: module.js exporta o contrato de módulo`);
    const registry = createModuleRegistry().register(packageName, moduleObject);
    const context = CONTEXTS[packageName];
    const defaultEntry = { name: packageName, title: packageName, position: 'main-bottom', order: 1, settings: { ...moduleObject.settings }, showTitle: false };
    const defaultHtml = registry.renderPosition('main-bottom', [defaultEntry], context);
    if (INSTANCE_SETTINGS[packageName]) {
      /* mission (quote vazia) e page_toc (category vazia): estado vazio por
       * DESIGN no settings padrão. A prova do desenho usa o parâmetro da
       * instância preenchido, como numa instância real do site. */
      assert.ok(!defaultHtml.includes(ROOT_MARKER[packageName]), `${packageName}: com settings padrão o estado é vazio por design (documentado)`);
    } else {
      assert.ok(defaultHtml.includes(ROOT_MARKER[packageName]), `${packageName}: com settings padrão o render desenha o HTML próprio (sem invólucro)`);
    }
    assert.ok(!defaultHtml.includes('mj-module-box'), `${packageName}: sem opções do Avançado não há invólucro`);
    const settings = { ...moduleObject.settings, ...INSTANCE_SETTINGS[packageName] };
    const entry = { ...defaultEntry, settings };
    const boxedHtml = registry.renderPosition('main-bottom', [{ ...entry, moduleBoxStyle: BOX_STYLE }], context);
    assert.ok(boxedHtml.startsWith(`<div class="mj-module-box" style="${BOX_STYLE}">`), `${packageName}: com margem e Botões o HTML sai dentro de div.mj-module-box com as declarações`);
    assert.ok(boxedHtml.includes(ROOT_MARKER[packageName]), `${packageName}: o HTML do pacote está dentro do invólucro (seletores não dependem de filho direto da posição)`);
    const cellHtml = cell(registry.renderPosition('col-a', [{ ...entry, position: 'col-a', moduleBoxStyle: BOX_STYLE }], context));
    assert.ok(cellHtml.startsWith('<div class="mj-layout-row__cell" data-mj-cell="col-a">') && cellHtml.includes(ROOT_MARKER[packageName]), `${packageName}: o HTML do pacote aparece dentro da célula da Linha de colunas`);
    assert.ok(cellHtml.includes('mj-module-box'), `${packageName}: o invólucro acompanha o módulo dentro da célula`);

    /* (c) settings com chaves moduleButton* não vaza para o HTML. */
    const leakHtml = registry.renderPosition('main-bottom', [{ ...entry, settings: { ...settings, ...MODULE_BUTTON_KEYS } }], context);
    for (const marker of LEAK_MARKERS) assert.ok(!leakHtml.includes(marker), `${packageName}: o settings com chaves "moduleButton*" (${marker}) não vaza para o HTML`);
  }

  report('ok - padrao modulos camap: 9 pacotes auditados (verificador; aba Parâmetros sem prefixo "module"; render padrão dentro de div.mj-module-box e da célula; settings "moduleButton*" não vaza); nenhuma violação');
}

if (process.argv[1] && pathToFileURL(process.argv[1] ?? '').href === import.meta.url) {
  runPadraoModulosCamapTests().catch((error) => { console.error(error); process.exitCode = 1; });
}
