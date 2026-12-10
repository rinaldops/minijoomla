import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { ValidationError } from '../src/libraries/minijoomla/core/contracts.js';
import { ICONS, ICONS_VERSION, iconCatalog, isKnownIcon, renderIcon } from '../src/libraries/minijoomla/icons/index.js';
import { PARAM_TYPES, coerceParam, normalizeParamDefinitions, normalizeParamValues } from '../src/libraries/minijoomla/application/declared-params.js';
import { parseJoomlaManifest } from '../src/libraries/minijoomla/application/joomla-manifest.js';
import { createApplication } from '../src/index.js';

/*
 * 0.19.0 — Frente C: biblioteca de ícones (Fluent UI System Icons, curada),
 * render seguro, parâmetros `type="icon"`/`type="color"` (declaração, coerção,
 * XML) e `context.icon` no render e no bind. O seletor do painel e o campo
 * "Ícone" do artigo estão em tests/icon-picker.test.js; aqui é o núcleo.
 */

function documentDouble() {
  return { body: { innerHTML: '' }, documentElement: {}, head: { appendChild() {} }, createElement: () => ({ setAttribute() {}, addEventListener() {} }), baseURI: 'https://site.invalid/' };
}

const ADAPTER = {
  listMenus: async () => [],
  listTags: async () => [],
  listArticles: async () => ({ items: [] })
};

/* Fixture de módulo dinâmico gravada em disco: `import()` real exige URL. */
async function withModuleFixture(moduleSource, run) {
  const { rmSync } = await import('node:fs');
  const directory = mkdtempSync(`${tmpdir()}/mj-icon-library-`);
  const file = `${directory}/probe.${Date.now()}.mjs`;
  writeFileSync(file, moduleSource, 'utf8');
  try { return await run(pathToFileURL(file).href); } finally { rmSync(directory, { recursive: true, force: true }); }
}

export async function runIconLibraryTests() {
  /* 1. Biblioteca: nomes únicos, formato de cada entrada, render e inválido. */
  assert.match(ICONS_VERSION, /^\d+\.\d+\.\d+$/, 'versão do pacote @fluentui/svg-icons presente (X.Y.Z)');
  assert.ok(ICONS.length >= 190, `conjunto curado com pelo menos 190 ícones (${ICONS.length})`);
  const names = ICONS.map((icon) => icon.name);
  assert.equal(new Set(names).size, names.length, 'nomes de ícones são únicos');
  for (const icon of ICONS) {
    assert.match(icon.name, /^[a-z0-9_]+$/, `nome simples/ascii: ${icon.name}`);
    assert.equal(typeof icon.label, 'string');
    assert.ok(icon.paths.length >= 1);
    assert.ok(icon.paths.every((path) => /^[MmZzLlHhVvCcSsQqTtAa0-9 ,.\-+eE]+$/.test(path)), `path SVG numérico seguro: ${icon.name}`);
  }
  assert.equal(iconCatalog().length, ICONS.length, 'catálogo do seletor cobre a biblioteca inteira');
  assert.ok(iconCatalog().every((entry) => !('paths' in entry)), 'catálogo nunca expõe paths ao painel');
  assert.ok(isKnownIcon('document') && !isKnownIcon('nao-existe'));
  assert.equal(renderIcon('nao-existe'), '', 'nome desconhecido devolve string vazia');
  assert.equal(renderIcon(''), '');
  assert.equal(renderIcon(null), '');
  assert.match(renderIcon('document'), /^<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="[^"]+"\/><\/svg>$/, 'SVG decorativo padrão');
  assert.match(renderIcon('calendar', { size: 20 }), /^<svg viewBox="0 0 24 24" width="20" height="20" /, 'size aplica width/height');
  const titled = renderIcon('calendar', { size: 24, title: 'Calendário do evento' });
  assert.match(titled, /role="img"/);
  assert.match(titled, /<title>Calendário do evento<\/title>/);
  assert.doesNotMatch(titled, /aria-hidden="true"/, 'com título não é aria-hidden');
  assert.equal(renderIcon('document', { title: '   ' }), renderIcon('document'), 'title em branco é decorativo');
  assert.equal(renderIcon('document', { size: '20<script>' }), renderIcon('document'), 'size inválido é ignorado sem vazar');

  /* 2. Parâmetro `icon`: declaração, coerção, XML e recusa de nome inválido. */
  assert.ok(PARAM_TYPES.includes('icon'), 'icon é um tipo declarado');
  const [iconDefinition] = normalizeParamDefinitions([{ name: 'icone', type: 'icon', label: 'Ícone', default: 'document', maxLength: 64 }]);
  assert.equal(iconDefinition.default, 'document');
  assert.equal(coerceParam(iconDefinition, 'calendar'), 'calendar');
  assert.equal(coerceParam(iconDefinition, ''), '', 'vazio é permitido (sem ícone)');
  assert.throws(() => coerceParam(iconDefinition, 'nao-existe'), ValidationError);
  assert.throws(() => coerceParam(iconDefinition, '<script>x</script>'), ValidationError);
  assert.equal(normalizeParamValues([iconDefinition], { icone: 'document' }).icone, 'document');
  assert.throws(() => normalizeParamValues([iconDefinition], { icone: 'x' }), ValidationError);
  const manifestXml = `<?xml version="1.0" encoding="utf-8"?>
<extension type="module" client="site" method="upgrade">
  <name>Sonda</name><version>0.1.0</version>
  <files><filename module="mod_sonda">mod_sonda.js</filename></files>
  <config><fields name="params"><fieldset name="basic">
    <field name="icone" type="icon" label="Ícone" default="document" />
    <field name="cor" type="color" label="Cor" default="" />
  </fieldset></fields></config>
</extension>`;
  const descriptor = parseJoomlaManifest(manifestXml, { baseUrl: '/x', manifestPath: 'modules/mod_sonda/mod_sonda.xml' });
  assert.equal(descriptor.params[0].type, 'icon', 'XML type="icon" passa pelo parser com validação da biblioteca');
  assert.equal(descriptor.params[0].default, 'document');
  assert.equal(descriptor.params[1].type, 'color');
  assert.throws(() => parseJoomlaManifest(manifestXml.replace('default="document"', 'default="nao-existe"'), { baseUrl: '/x', manifestPath: 'modules/mod_sonda/mod_sonda.xml' }), ValidationError, 'default icon inválido é recusado na norma de definições');

  /* 3. Color: coerção existente mantida (host valida #rrggbb; vazio = padrão). */
  const [colorDefinition] = normalizeParamDefinitions([{ name: 'cor', type: 'color', label: 'Cor de destaque' }]);
  assert.equal(coerceParam(colorDefinition, '#00AA88'), '#00aa88');
  assert.equal(coerceParam(colorDefinition, ''), '');
  assert.throws(() => coerceParam(colorDefinition, 'red'), ValidationError);

  /* 4. context.icon no render e no bind (host completo). */
  await withModuleFixture(
    `export default { settings: {}, render: (context) => \`ICON-RENDER:\${context.icon('document') ? 'ok' : 'faltando'}:\${context.icon('nao-existe') === '' ? 'vazio' : 'quebrou'}\`, bind: (root, context) => { globalThis.__mjIconBind = { ok: typeof context.icon === 'function', render: context.icon('calendar'), invalid: context.icon('x') }; return () => {}; } };`,
    async (fixtureUrl) => {
      const documentRef = documentDouble();
      const app = createApplication({
        autoStart: false, documentRef, adapter: ADAPTER,
        config: { homeShowComponent: false },
        getModuleInstances: async () => [{ extensionKey: 'mod-mJ-sonda', position: 'bottom-a', enabled: true, settingsJson: '{}' }],
        getExtensions: async () => [{ key: 'mod-mJ-sonda', type: 'Module', enabled: true, entryPointUrl: fixtureUrl }]
      });
      await app.router.navigate('#/');
      assert.match(documentRef.body.innerHTML, /ICON-RENDER:ok:vazio/, 'render: context.icon válido renderiza e inválido devolve vazio');
      assert.equal(globalThis.__mjIconBind.ok, true, 'bind: ctx.icon é função');
      assert.match(globalThis.__mjIconBind.render, /^<svg viewBox="0 0 24 24"/, 'bind: ctx.icon renderiza SVG');
      assert.equal(globalThis.__mjIconBind.invalid, '', 'bind: nome desconhecido devolve vazio');
      app.stop();
      delete globalThis.__mjIconBind;
    }
  );

  console.log('ok - ícones: biblioteca, render seguro, parâmetros icon/color no XML e context.icon (render+bind)');
}
