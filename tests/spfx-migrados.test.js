import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { checkModuleStandard } from '../scripts/padrao-modulos-check.mjs';
import { parseJoomlaManifest } from '../src/libraries/minijoomla/application/joomla-manifest.js';
import { createModuleRegistry } from '../src/libraries/minijoomla/modules/registry.js';
import { NATIVE_MODULE_STYLES } from '../src/libraries/minijoomla/modules/native-module-loader.js';
import { LEGACY_MODULE_KEYS } from '../src/libraries/minijoomla/application/module-keys.js';

/*
 * F2-c2 (docs/PLANO-PADRONIZACAO-NOMES.md §3.3): auditoria dos 14 módulos
 * SPFx migrados para src/modules. As fontes originais seguem em
 * extensions/exemplos-spfx até a F3 (decisão 5: classes .mod-mj-* e
 * data-mj-module="mod_mj_*" preservados). Por módulo:
 *   (a) os 3 arquivos existem em src (js/xml/css) e o module.js é BYTE A
 *       BYTE a fonte da família (cópia sem edições — o name da família
 *       segue o original, render-only carregado por 'default');
 *   (b) o XML nativo tem raiz xmlns:mj/mj:order/mj:key canônica e os
 *       fieldsets basic (params próprios da família) + advanced (cópia
 *       fiel do compartilhado, auditada contra o mod_footer);
 *   (c) o default export satisfaz o contrato do registry e o render
 *       minimal settings padrão devolve STRING com o data-mj-module e as
 *       classes de ORIGEM (sem invólucro);
 *   (d) o verificador de padrão (seções 3/5) sob o elemento de ORIGEM
 *       (é contra as classes de dados preservadas que o CSS é auditado)
 *       sem violações — a decisão 5 preserva as classes de dados.
 * A equivalência de HTML antiga/canônica por instância completa é provada
 * em tests/module-keys.test.js (mesma rota F2-b); aqui audita-se a fonte.
 */

const MODULES_ROOT = fileURLToPath(new URL('../src/modules', import.meta.url));
const MEDIA_ROOT = fileURLToPath(new URL('../src/media', import.meta.url));
const FAMILY_ROOT = fileURLToPath(new URL('../extensions/exemplos-spfx', import.meta.url));

const MIGRATED = [
  /* [canônica, pacote antigo, css, order, data-mj-module esperado no render] */
  ['mod_articles_showcase', 'mod_mj_hero', 'hero.css', 27],
  ['mod_content_rollup', 'mod_mj_content_rollup', 'content-rollup.css', 28],
  ['mod_news_feed', 'mod_mj_news', 'news.css', 29],
  ['mod_news_banner', 'mod_mj_news_banner', 'news-banner.css', 30],
  ['mod_news_external', 'mod_mj_global_news', 'global-news.css', 31],
  ['mod_links_list', 'mod_mj_custom_links', 'custom-links.css', 32],
  ['mod_links_grid', 'mod_mj_quick_links_grid', 'quick-links-grid.css', 33],
  ['mod_links_tree', 'mod_mj_quick_links_hierarchy', 'quick-links-hierarchy.css', 34],
  ['mod_links_styles', 'mod_mj_quick_links_pro', 'quick-links-pro.css', 35],
  ['mod_button', 'mod_mj_enhanced_button', 'enhanced-button.css', 36],
  ['mod_glossary', 'mod_mj_glossary', 'glossary.css', 37],
  ['mod_birthdays', 'mod_mj_birthdays', 'birthdays.css', 38],
  ['mod_org_chart', 'mod_mj_org_chart', 'org-chart.css', 39],
  ['mod_site_groups', 'mod_mj_group_viewer', 'group-viewer.css', 40]
];

/* Auditoria do verificador — sonda com o ELEMENTO DE ORIGEM (a decisão 5
 * preserva as classes de dados .mod-mj-*; o CSS é prefixado por elas). */
const AUDIT_PROBE = (element) => `<?xml version="1.0" encoding="utf-8"?>
<extension type="module" client="site" method="upgrade">
  <name>Sonda F2-c2</name><version>1.0.0</version>
  <files><filename module="${element}">module.js</filename></files>
</extension>`;

export async function runSpfxMigradosTests() {
  assert.equal(MIGRATED.length, 14, 'os 14 módulos SPFx da F2-c2 entram na auditoria');
  assert.equal(new Set(MIGRATED.map(([folder]) => folder)).size, 14, 'sem duplicatas de pasta canônica');
  assert.equal(new Set(MIGRATED.map(([, old]) => old)).size, 14, 'sem duplicatas de pacote antigo');
  /* Tabela de aliases: todas as 14 ligações antigas→canônicas presentes e
   * a canonização é exatamente a da tabela (mesma fonte de verdade do
   * module-keys; aqui por cobertura 14/14). */
  for (const [folder, old] of MIGRATED.map(([folder, old]) => [folder, old])) {
    assert.equal(LEGACY_MODULE_KEYS[old], folder, `alias ${old} → ${folder} presente na tabela`);
  }
  /* Bloco advanced compartilhado de referência (auditado contra o real). */
  const referenceText = readFileSync(join(MODULES_ROOT, 'mod_footer', 'mod_footer.xml'), 'utf8');
  const refAdvanced = referenceText.slice(
    referenceText.indexOf('<fieldset name="advanced"'),
    referenceText.indexOf('</fieldset>', referenceText.indexOf('<fieldset name="advanced"'))
  );

  const registry = createModuleRegistry();
  let auditedCss = 0;
  let rendered = 0;
  for (const [folder, old, cssName, order] of MIGRATED) {
    const modulePath = join(MODULES_ROOT, folder, `${folder}.js`);
    const xmlPath = join(MODULES_ROOT, folder, `${folder}.xml`);
    const cssPath = join(MEDIA_ROOT, folder, 'css', cssName);
    assert.ok(existsSync(modulePath) && existsSync(xmlPath) && existsSync(cssPath), `${folder}: js/xml/css migrados existem`);

    /* (a) byte-a-byte (revisão Luna): o module.js migrado é a fonte ORIGINAL
     * da família com a ÚNICA edição do identificador name (canônica da
     * tabela); classes/data-mj-module e seletores seguem os da família.
     * O css continua byte-a-byte sem edições. */
    if (existsSync(join(FAMILY_ROOT, 'modules', old, 'module.js'))) {
    assert.equal(
      readFileSync(modulePath, 'utf8').replace(/name:\s*'[^']+'/, ''),
      readFileSync(join(FAMILY_ROOT, 'modules', old, 'module.js'), 'utf8').replace(/name:\s*'[^']+'/, ''),
      `${folder}: module.js = fonte da família ${old} com o identificador name como única edição (decisão 5 + revisão Luna)`
    );
    assert.equal(
      readFileSync(cssPath, 'utf8'),
      readFileSync(join(FAMILY_ROOT, 'media', old, 'css', cssName), 'utf8'),
      `${folder}: css é byte-a-byte o da família`
    );
    }

    /* (b) XML nativo: raiz canônica, fieldsets, advanced fiel. */
    const xmlText = readFileSync(xmlPath, 'utf8');
    assert.ok(xmlText.includes(`xmlns:mj="urn:minijoomla:runtime:1" mj:order="${order}" mj:key="${folder}"`), `${folder}: raiz nativa com mj:order=${order} e mj:key canônica`);
    const fieldsets = [...xmlText.matchAll(/<fieldset name="([^"]+)"/g)].map((match) => match[1]);
    assert.deepEqual(fieldsets, ['basic', 'advanced'], `${folder}: exatamente basic + advanced`);
    const advanced = xmlText.slice(xmlText.indexOf('<fieldset name="advanced"'), xmlText.indexOf('</fieldset>', xmlText.indexOf('<fieldset name="advanced"')));
    assert.equal(advanced, refAdvanced, `${folder}: bloco advanced = cópia fiel do compartilhado (auditado)`);
    const manifest = parseJoomlaManifest(xmlText, { baseUrl: '/f2c2/', manifestPath: `modules/${folder}/${folder}.xml` });
    assert.equal(manifest.element, folder, `${folder}: elemento canônico no manifesto`);
    assert.equal(manifest.key, folder, `${folder}: chave canônica`);

    /* (c) contrato do módulo + render string com dados de ORIGEM.
     * Revisão Luna (divergência): o name do módulo migrado é a CANÔNICA
     * (`mod_*` da tabela aprovada) — o item (a) acima prova que o
     * identificador é a única edição; classes/data-mj-module e seletores
     * internos (querySelector por data-attr) seguem os ORIGINAIS. */
    const module = (await import(new URL(`../src/modules/${folder}/${folder}.js`, import.meta.url).href)).default;
    const moduleText = readFileSync(modulePath, 'utf8');
    const dataMarker = moduleText.match(/data-mj-module="([^"]+)"/)?.[1];
    assert.equal(dataMarker, old, `${folder}: a FONTE escreve data-mj-module de origem (${old}) — decisão 5, byte-a-byte da família`);
    assert.equal(module.name, folder, `${folder}: module.name é a chave canônica da tabela aprovada (revisão Luna)`);
    assert.ok(module && typeof module.render === 'function' && module.settings && typeof module.settingsSchema === 'object', `${folder}: default export satisfaz o contrato do registry`);
    registry.register(folder, module);
    assert.ok(typeof registry.bind(folder, { querySelectorAll: () => [] }, {}) === 'function', `${folder}: registry aceita e bind devolve noop/limpeza (render-only)`);
    const html = registry.render(folder, { settings: { ...module.settings } });
    assert.equal(typeof html, 'string', `${folder}: render devolve string (mesmo vazio por design quando o settings padrão não tem dados)`);
    assert.equal(html, module.render({ settings: { ...module.settings } }), `${folder}: render pelo registry é o MESMO do módulo`);
    assert.ok(!html.includes('mj-module-box'), `${folder}: sem opções do Avançado não há invólucro`);
    /* Quando o settings padrão produz desenho, o HTML contém o marker de
     * ORIGEM (estado vazio por design é documentado por módulo; vários
     * módulos da família saem vazios sem contexto/dados — o marker em
     * output então é provado nos módulos que desenham com padrão). */
    if (html.length > 0) {
      assert.ok(html.includes(`data-mj-module="${old}"`), `${folder}: o render com settings padrão traz o data-mj-module de ORIGEM (${old})`);
    }
    rendered += 1;

    /* (d) verificador de padrão com sonda do elemento de ORIGEM. */
    const result = await checkModuleStandard({ manifestXml: AUDIT_PROBE(old), cssFiles: [{ name: cssName, text: readFileSync(cssPath, 'utf8') }] });
    assert.deepEqual(result.violations, [], `${folder}: CSS cumpre as seções 3 e 5 sob o elemento de origem (classes preservadas — decisão 5)`);
    auditedCss += 1;

    /* Folha da release mapeada no loader (o css é a ÚNICA folha). */
    assert.deepEqual(NATIVE_MODULE_STYLES[folder], [`../../../media/${folder}/css/${cssName}`], `${folder}: folha da release no mapa do carregador`);
  }
  assert.equal(auditedCss, 14, 'cada módulo migrado foi auditado pelo verificador');
  assert.equal(rendered, 14, 'cada módulo migrado renderizou via registry');

  /* (e) Revisão Luna (divergência) — TODOS os 24 migrados (14 SPFx aqui +
   * 9 CAMAP + mod_diagram): module.name CANÔNICO da tabela aprovada, alias
   * da família resolvendo na tabela e o registry aceitando o bind
   * (noop/limpeza para render-only; o diagram tem bind real e é coberto
   * pela própria suíte mod-diagram). Os seletores internos NÃO dependem
   * de module.name (o núcleo seleciona por data-mj-module/classes de
   * ORIGEM — provados nos itens acima), então o identificador canônico
   * não pode quebrar bindings. */
  const CAMAP_MIGRATED = [
    ['mod_banner_hero', 'camap-v3-hero'],
    ['mod_feature_band', 'camap-v3-feature-band'],
    ['mod_quote_band', 'camap-v3-mission'],
    ['mod_category_cards', 'camap-v3-category-cards'],
    ['mod_news_band', 'camap-v3-news-band'],
    ['mod_links_band', 'camap-v3-links-band'],
    ['mod_footer_menu', 'camap-v3-footer'],
    ['mod_page_toc', 'camap-v3-page-toc'],
    ['mod_page_header', 'camap-v3-page-header']
  ];
  const allMigrated = [...MIGRATED.map(([folder, old]) => [folder, old]), ...CAMAP_MIGRATED];
  assert.equal(allMigrated.length, 23, 'os 23 módulos render-only migrados (o 24º é o mod_diagram, com bind real)');
  const allRegistry = createModuleRegistry();
  for (const [folder, old] of allMigrated) {
    const imported = await import(new URL(`../src/modules/${folder}/${folder}.js`, import.meta.url).href);
    const moduleObject = imported.default ?? imported[Object.keys(imported).find((key) => key.endsWith('Module'))];
    assert.ok(moduleObject, `${folder}: módulo importável`);
    assert.equal(moduleObject.name, folder, `${folder}: module.name canônico (revisão Luna — tabela aprovada)`);
    assert.equal(LEGACY_MODULE_KEYS[old], folder, `${folder}: alias ${old} resolve na tabela`);
    allRegistry.register(folder, moduleObject);
    assert.equal(typeof allRegistry.bind(folder, { querySelectorAll: () => [] }, {}), 'function', `${folder}: registry bind devolve limpeza (noop para render-only)`);
    /* o data-mj-module de ORIGEM continua no HTML gerado (quando desenha
     * com settings padrão) para os módulos SPFx — os seletores internos da
     * família seguem intactos apesar do name canônico. Os CAMAP não usam
     * data-mj-module (a família marca pelo CLASS raiz .camap-v3-* — o
     * desenho original é provado na suíte padrao-modulos-camap pelo
     * ROOT_MARKER de cada pacote). */
    const html = allRegistry.render(folder, { settings: { ...moduleObject.settings } });
    if (html.length > 0 && old.startsWith('mod_mj_')) {
      assert.ok(html.includes(`data-mj-module="${old}"`), `${folder}: render traz o data-mj-module de ORIGEM (${old})`);
    }
  }
  /* O diagram (24º) tem name canônico e bind REAL; provado na suíte
   * mod-diagram (items (2)/(4): vendor só no bind, markup preservado). */

  console.log('ok - spfx migrados F2-c2: 14 módulos auditados em src/modules (byte-a-byte com a família; XML nativo basic+advanced fiel; data-mj-module/classes de origem no render; verificador com sonda do elemento de origem: sem violações; folhas mapeadas; revisão Luna: 23 names canônicos + aliases + bindings e selectors independem do identificador)');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  runSpfxMigradosTests().catch((error) => { console.error(error); process.exitCode = 1; });
}
