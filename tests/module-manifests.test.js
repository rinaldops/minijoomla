import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { generateModuleManifests } from '../scripts/module-manifests.js';
import { NATIVE_MODULE_PACKAGES, BUILTIN_MODULE_TYPES, MODULE_ADVANCED_PARAMS } from '../src/libraries/minijoomla/application/module-catalog.js';

export function runModuleManifestsTests() {
  // F2-b/F2-c1/F2-c2: módulos single-file (CAMAP, diagram, SPFx) não têm tmpl/ —
  // os paths do alvo seguem o layout real de cada pasta (17 com tmpl +
  // 24 single-file).
  const paths = NATIVE_MODULE_PACKAGES.flatMap(({ folder }) => existsSync(new URL(`../src/modules/${folder}/tmpl/default.js`, import.meta.url))
    ? [`modules/${folder}/${folder}.js`, `modules/${folder}/tmpl/default.js`]
    : [`modules/${folder}/${folder}.js`]);
  for (const path of paths) assert.ok(existsSync(new URL(`../src/${path}`, import.meta.url)), `actual native asset ${path}`);
  const manifests = generateModuleManifests(paths, '0.5.1');
    assert.equal(manifests.size, 41, 'F2-c2: 41 manifestos (17 com tmpl + 9 CAMAP + diagram + 14 SPFx single-file)');
  assert.deepEqual([...manifests].map(([path, data]) => [path, data.toString()]), [...generateModuleManifests(paths, '0.5.1')].map(([path, data]) => [path, data.toString()]));
  for (const module of NATIVE_MODULE_PACKAGES) {
    const text = manifests.get(`modules/${module.folder}/${module.folder}.xml`).toString();
    assert.match(text, /<extension type="module" client="site"/);
    assert.match(text, /<version>0\.5\.1<\/version>/);
    assert.ok(text.includes(`<filename module="${module.folder}">${module.folder}.js</filename>`));
    for (const definition of [...module.params, ...MODULE_ADVANCED_PARAMS]) assert.ok(text.includes(`name="${definition.name}"`));
  }
  const latest = manifests.get('modules/mod_articles_latest/mod_articles_latest.xml').toString();
  assert.match(latest, /name="limit" type="number" label="Quantidade de itens" min="1" max="50" default="5"/);
  const menu = manifests.get('modules/mod_menu/mod_menu.xml').toString();
  assert.match(menu, /name="showAllChildren" type="radio"[^>]*default="1"/);
  assert.match(menu, /<option value="0">Não<\/option>/);
  const articles = manifests.get('modules/mod_articles/mod_articles.xml').toString();
  assert.match(articles, /name="ordering" type="list"[^>]*default="recent"/);
  for (const value of ['recent', 'oldest', 'title']) assert.ok(articles.includes(`<option value="${value}">`));
  assert.match(manifests.get('modules/mod_custom/mod_custom.xml').toString(), /name="html" type="textarea"/);
  // F1a: a chave gravada passa a ser a canônica (mod_custom); a antiga `custom-html` é aceita pela tabela de correspondência.
  assert.ok(BUILTIN_MODULE_TYPES.find(({ key }) => key === 'mod_custom'), 'tipo HTML personalizado com a chave canônica mod_custom');
  // 0.22.0: `menu` é tipo selecionável (instância em posição substitui o menu
  // embutido); 0.24.0: `breadcrumbs` também vira tipo selecionável com o
  // mesmo desenho — instância substitui a trilha embutida do shell.
  assert.ok(BUILTIN_MODULE_TYPES.some(({ key }) => key === 'mod_menu'), 'menu is a selectable admin type (0.22.0; chave canônica mod_menu desde a F1a)');
  const menuType = BUILTIN_MODULE_TYPES.find(({ key }) => key === 'mod_menu');
  assert.equal(NATIVE_MODULE_PACKAGES.filter(({ folder }) => folder === 'mod_menu').length, 1, 'mod_menu package is not duplicated');
  assert.equal(NATIVE_MODULE_PACKAGES.find(({ folder }) => folder === 'mod_menu').key, 'mod_menu');
  assert.equal(NATIVE_MODULE_PACKAGES.find(({ folder }) => folder === 'mod_menu').params, menuType.params, 'catalog params are the same object the package declares');
  assert.ok(BUILTIN_MODULE_TYPES.some(({ key }) => key === 'mod_breadcrumbs'), 'breadcrumbs is a selectable admin type (0.24.0)');
  const breadcrumbsType = BUILTIN_MODULE_TYPES.find(({ key }) => key === 'mod_breadcrumbs');
  assert.equal(NATIVE_MODULE_PACKAGES.filter(({ folder }) => folder === 'mod_breadcrumbs').length, 1, 'mod_breadcrumbs package is not duplicated');
  assert.equal(NATIVE_MODULE_PACKAGES.find(({ folder }) => folder === 'mod_breadcrumbs').key, 'mod_breadcrumbs');
  assert.equal(NATIVE_MODULE_PACKAGES.find(({ folder }) => folder === 'mod_breadcrumbs').params, breadcrumbsType.params, 'catalog params are the same object the package declares');
  assert.equal(generateModuleManifests([], '0.5.1').size, 0);
  assert.equal(generateModuleManifests(['modules/mod_third_party/widget.js'], '0.5.1').size, 0);
  assert.equal(generateModuleManifests(paths.slice(0, 2), '0.5.1').size, 1, 'target closure controls inclusion');
  assert.throws(() => generateModuleManifests(paths.slice(0, 1), '0.5.1'), /Template de módulo ausente/);
  assert.match(generateModuleManifests(paths.slice(0, 2), '<&"').values().next().value.toString(), /<version>&lt;&amp;&quot;<\/version>/);
  console.log('ok - 17 catalogue-generated native module manifests: defaults, bounds, options, target closure and persisted keys');
}
