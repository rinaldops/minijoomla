import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkModuleStandard } from '../scripts/padrao-modulos-check.mjs';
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

/*
 * F2-b: os 9 pacotes CAMAP V3 foram MOVIDOS para src/modules (chaves
 * canônicas mod_*, docs/PLANO-PADRONIZACAO-NOMES.md §3.2). A auditoria
 * agora olha a FONTE NOVA (src), sem depender do checkout CAMAP-V3 (as
 * fontes originais seguem intocadas lá até a F3; o alias camap-v3-* →
 * canônica é garantido por module-keys.test.js). Estrutura por pacote:
 * src/modules/mod_<n>/mod_<n>.js + .xml (formato nativo) e
 * src/media/mod_<n>/css/<css> (classes .camap-v3-* MANTIDAS — decisão 5).
 */

const MIGRATED_DIRECTORIES = [
  /* [pasta canônica, pacote CAMAP original (indexa os maps de dados abaixo), css, export] */
  ['mod_category_cards', 'mod_camap_v3_category_cards', 'category-cards.css', 'categoryCardsModule'],
  ['mod_feature_band', 'mod_camap_v3_feature_band', 'feature-band.css', 'featureBandModule'],
  ['mod_footer_menu', 'mod_camap_v3_footer', 'footer.css', 'footerModule'],
  ['mod_banner_hero', 'mod_camap_v3_hero', 'hero.css', 'heroModule'],
  ['mod_links_band', 'mod_camap_v3_links_band', 'links-band.css', 'linksBandModule'],
  ['mod_quote_band', 'mod_camap_v3_mission', 'mission.css', 'missionModule'],
  ['mod_news_band', 'mod_camap_v3_news_band', 'news-band.css', 'newsBandModule'],
  ['mod_page_header', 'mod_camap_v3_page_header', 'page-header.css', 'pageHeaderModule'],
  ['mod_page_toc', 'mod_camap_v3_page_toc', 'page-toc.css', 'pageTocModule']
];
/* Chaves antigas → CONTEXTS/INSTANCE_SETTINGS/ROOT_MARKER pelos nomes de
 * pacote CAMAP originais (os mesmos dados mínimos da auditoria anterior,
 * agora endereçados pela pasta canônica). */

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
  assert.equal(MIGRATED_DIRECTORIES.length, 9, 'os 9 módulos CAMAP migrados entram na auditoria');
  const modulesRoot = fileURLToPath(new URL('../src/modules', import.meta.url));
  const mediaRoot = fileURLToPath(new URL('../src/media', import.meta.url));
  for (const [folder] of MIGRATED_DIRECTORIES) {
    assert.ok(existsSync(join(modulesRoot, folder, `${folder}.js`)), `${folder}: entrypoint migrado existe`);
    assert.ok(existsSync(join(modulesRoot, folder, `${folder}.xml`)), `${folder}: manifesto nativo existe`);
  }

  /* Verificador — seções 3 e 5 do padrão (CSS): o manifesto nativo da F2
   * carrega os 20 parâmetros advanced do NÚCLEO (compartilhados), que a
   * regra module-prefix sinalizaria por design — a auditoria CAMAP usa o
   * MESMO padrão da auditoria nativa (padrao-modulos-nativos): manifesto
   * SONDA com só o elemento (sem parâmetros próprios) + o CSS REAL do
   * módulo, para as regras de botão/margem/etc do verificador; os
   * parâmetros PRÓPRIOS (fieldset basic) são provados no laço (a) abaixo
   * (formulário sem prefixo "module", só tipos válidos). */
  const CAMAP_AUDIT_PROBE = (folder) => `<?xml version="1.0" encoding="utf-8"?>
<extension type="module" client="site" method="upgrade">
  <name>Sonda CAMAP</name><version>1.0.0</version>
  <files><filename module="${folder}">${folder}.js</filename></files>
</extension>`;
  const violations = [];
  let audited = 0;
  for (const [folder, , cssName] of MIGRATED_DIRECTORIES) {
    const cssText = readFileSync(join(mediaRoot, folder, 'css', cssName), 'utf8');
    const result = await checkModuleStandard({ manifestXml: CAMAP_AUDIT_PROBE(folder), cssFiles: [{ name: cssName, text: cssText }] });
    audited += 1;
    for (const violation of result.violations) violations.push(`${folder} ${violation.rule}: ${violation.message}`);
  }
  assert.equal(audited, 9, 'cada módulo migrado foi auditado');
  assert.deepEqual(violations, [], 'os 9 CSS CAMAP migrados cumprem as seções 3 e 5 do padrão (margens "Espaço interno" permitidas)');

  /* (a)+(b)+(c) tipo a tipo — pasta canônica nova; os dados mínimos
   * (CONTEXTS/INSTANCE_SETTINGS/ROOT_MARKER) seguem indexados pelo nome do
   * pacote CAMAP original, mantidos os valores da auditoria original. */
  for (const [folder, packageName, , exportName] of MIGRATED_DIRECTORIES) {
    const manifestXml = readFileSync(join(modulesRoot, folder, `${folder}.xml`), 'utf8');
    const manifest = parseJoomlaManifest(manifestXml, { baseUrl: '/padrao/', manifestPath: `modules/${folder}/${folder}.xml` });
    assert.equal(manifest.element, folder, `${folder}: o XML nativo é do próprio módulo migrado`);
    /* Os PARÂMETROS PRÓPRIOS são os do fieldset basic (os 20 advanced são
     * do núcleo, compartilhados com os 17 originais — provados pelo
     * catálogo/metadata, não aqui). */
    const basicStart = manifestXml.indexOf('<fieldset name="basic"');
    const basicEnd = manifestXml.indexOf('</fieldset>', basicStart);
    const basicNames = new Set([...manifestXml.slice(basicStart, basicEnd).matchAll(/<field name="([^"]+)"/g)].map((match) => match[1]));
    const ownParams = manifest.params.filter((param) => basicNames.has(param.name));
    assert.ok(ownParams.length > 0, `${folder}: o fieldset basic declara os parâmetros próprios da família`);

    /* (a) Formulário: a aba Parâmetros gerada pelos parâmetros PRÓPRIOS,
     * sem campo `module*` (os advanced do núcleo moram na aba Avançado —
     * a estrutura de 2 fieldsets é provada pelo contrato do catálogo). */
    const paramsTab = paramsTabOf(moduleFormOf(folder, ownParams));
    assert.ok(paramsTab.length > 0, `${folder}: a aba Parâmetros é desenhada a partir dos parâmetros próprios`);
    assert.doesNotMatch(paramsTab, /name="param:module/, `${folder}: nenhum campo com prefixo "module" na aba Parâmetros`);
    assert.ok(ownParams.every((param) => !/^module/.test(param.name)), `${folder}: o XML declara só parâmetros próprios (sem prefixo "module")`);

    /* (b) Render pelo registry com os settings padrão do module.js: sem
     * invólucro, com invólucro do Avançado e dentro da célula. */
    const imported = await import(pathToFileURL(join(modulesRoot, folder, `${folder}.js`)).href);
    const moduleObject = imported.default ?? imported[exportName];
    assert.ok(moduleObject && typeof moduleObject.render === 'function', `${folder}: mod_${folder}.js exporta o contrato de módulo (default e <x>Module coerentes)`);
    /* Revisão Luna (divergência): o name do módulo migrado é a CANÔNICA da
     * tabela aprovada (`mod_*`); classes .camap-v3-* e markup seguem os da
     * família (ROOT_MARKER abaixo prova o desenho original). */
    assert.equal(moduleObject.name, folder, `${folder}: module.name é a chave canônica (tabela aprovada)`);
    const registry = createModuleRegistry().register(folder, moduleObject);
    const context = CONTEXTS[packageName];
    const defaultEntry = { name: folder, title: folder, position: 'main-bottom', order: 1, settings: { ...moduleObject.settings }, showTitle: false };
    const defaultHtml = registry.renderPosition('main-bottom', [defaultEntry], context);
    if (INSTANCE_SETTINGS[packageName]) {
      /* mission (quote vazia) e page_toc (category vazia): estado vazio por
       * DESIGN no settings padrão. A prova do desenho usa o parâmetro da
       * instância preenchido, como numa instância real do site. */
      assert.ok(!defaultHtml.includes(ROOT_MARKER[packageName]), `${folder}: com settings padrão o estado é vazio por design (documentado)`);
    } else {
      assert.ok(defaultHtml.includes(ROOT_MARKER[packageName]), `${folder}: com settings padrão o render desenha o HTML próprio (sem invólucro)`);
    }
    assert.ok(!defaultHtml.includes('mj-module-box'), `${folder}: sem opções do Avançado não há invólucro`);
    const settings = { ...moduleObject.settings, ...INSTANCE_SETTINGS[packageName] };
    const entry = { ...defaultEntry, settings };
    const boxedHtml = registry.renderPosition('main-bottom', [{ ...entry, moduleBoxStyle: BOX_STYLE }], context);
    assert.ok(boxedHtml.startsWith(`<div class="mj-module-box" style="${BOX_STYLE}">`), `${folder}: com margem e Botões o HTML sai dentro de div.mj-module-box com as declarações`);
    assert.ok(boxedHtml.includes(ROOT_MARKER[packageName]), `${folder}: o HTML do módulo está dentro do invólucro (seletores não dependem de filho direto da posição)`);
    const cellHtml = cell(registry.renderPosition('col-a', [{ ...entry, position: 'col-a', moduleBoxStyle: BOX_STYLE }], context));
    assert.ok(cellHtml.startsWith('<div class="mj-layout-row__cell" data-mj-cell="col-a">') && cellHtml.includes(ROOT_MARKER[packageName]), `${folder}: o HTML do módulo aparece dentro da célula da Linha de colunas`);
    assert.ok(cellHtml.includes('mj-module-box'), `${folder}: o invólucro acompanha o módulo dentro da célula`);

    /* (c) settings com chaves moduleButton* não vaza para o HTML. */
    const leakHtml = registry.renderPosition('main-bottom', [{ ...entry, settings: { ...settings, ...MODULE_BUTTON_KEYS } }], context);
    for (const marker of LEAK_MARKERS) assert.ok(!leakHtml.includes(marker), `${folder}: o settings com chaves "moduleButton*" (${marker}) não vaza para o HTML`);
  }

  report('ok - padrao modulos camap F2-b: 9 módulos migrados auditados em src/modules (verificador com CSS de src/media; aba Parâmetros sem prefixo "module"; render padrão dentro de div.mj-module-box e da célula; settings "moduleButton*" não vaza); nenhuma violação');
}

if (process.argv[1] && pathToFileURL(process.argv[1] ?? '').href === import.meta.url) {
  runPadraoModulosCamapTests().catch((error) => { console.error(error); process.exitCode = 1; });
}
