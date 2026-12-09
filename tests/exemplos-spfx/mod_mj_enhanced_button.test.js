import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { parseJoomlaManifest } from '../../src/libraries/minijoomla/application/joomla-manifest.js';
import modMjEnhancedButton, { filterDeclarations } from '../../extensions/exemplos-spfx/modules/mod_mj_enhanced_button/module.js';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../..');

export function runModMjEnhancedButtonTests() {
  // 1. XML válido no parser real.
  const xmlPath = 'extensions/exemplos-spfx/modules/mod_mj_enhanced_button/mod_mj_enhanced_button.xml';
  const xml = readFileSync(resolve(repoRoot, xmlPath), 'utf8');
  const manifest = parseJoomlaManifest(xml, { baseUrl: '/x/', manifestPath: 'modules/mod_mj_enhanced_button/mod_mj_enhanced_button.xml' });
  assert.equal(manifest.key, 'mod_mj_enhanced_button');
  assert.equal(manifest.version, '0.1.1');
  assert.ok(manifest.styles.some((style) => style.includes('enhanced-button.css')));

  // 2. Defaults do XML = settings; schema casa com o XML.
  const byName = Object.fromEntries(manifest.params.map((param) => [param.name, param.default]));
  assert.deepEqual(byName, modMjEnhancedButton.settings);
  assert.equal(manifest.params.length, modMjEnhancedButton.settingsSchema.length);
  for (const definition of modMjEnhancedButton.settingsSchema) {
    assert.ok(manifest.params.find((param) => param.name === definition.name), `parâmetro ${definition.name} no XML`);
  }

  // 3. Render básico: label obrigatório; link com safeUrl; target/rel.
  const basic = modMjEnhancedButton.render({ settings: { ...modMjEnhancedButton.settings, label: 'Abrir portal', link: 'https://exemplo.invalid' } });
  assert.match(basic, /class="mod-mj-enhanced-button"/);
  assert.match(basic, /data-mj-module="mod_mj_enhanced_button"/);
  assert.match(basic, /href="https:\/\/exemplo.invalid"/);
  assert.match(basic, /target="_blank" rel="noopener noreferrer"/);
  assert.match(basic, /Abrir portal/);
  assert.match(basic, /justify-content: flex-start/, 'alinhamento default no container');
  assert.match(basic, /border-radius: 4px/, 'raio default no botão');

  // 4. Sem label ⇒ '' (nada a exibir); default de label igual ao original (vazio);
  //    link vazio ⇒ href="#".
  assert.equal(modMjEnhancedButton.settings.label, '', 'label default vazio como o original (XML = settings)');
  assert.equal(modMjEnhancedButton.render({ settings: { ...modMjEnhancedButton.settings, label: '' } }), '');
  const noLink = modMjEnhancedButton.render({ settings: { ...modMjEnhancedButton.settings, label: 'Sem link' } });
  assert.match(noLink, /href="#"/);

  // 5. URL javascript: bloqueada ⇒ href="#" (não navega).
  const blocked = modMjEnhancedButton.render({ settings: { ...modMjEnhancedButton.settings, label: 'Mal', link: 'javascript:alert(1)' } });
  assert.ok(!blocked.includes('javascript:'));
  assert.match(blocked, /href="#"/);

  // 6. Label com <script> escapa.
  const escaped = modMjEnhancedButton.render({ settings: { ...modMjEnhancedButton.settings, label: '<script>alert(1)</script>' } });
  assert.ok(!escaped.includes('<script>alert'));
  assert.match(escaped, /&lt;script&gt;/);

  // 7. Opções: linkBehaviour _self, alignment center/flex-end, radius 100%, width/height.
  const full = modMjEnhancedButton.render({ settings: {
    ...modMjEnhancedButton.settings, label: 'B', link: '/interna',
    linkBehaviour: '_self', buttonAlignment: 'center', borderRadius: '100%', width: '200px', height: '3em'
  } });
  assert.match(full, /target="_self"/);
  assert.match(full, /justify-content: center/);
  assert.match(full, /border-radius: 100%/);
  assert.match(full, /width: 200px/);
  assert.match(full, /height: 3em/);

  // 8. Valores inválidos de width/height são omitidos; opções fora da lista caem no default.
  const invalid = modMjEnhancedButton.render({ settings: { ...modMjEnhancedButton.settings, label: 'B', width: 'url(x)', height: 'calc(100% - 10px)', linkBehaviour: 'novo', buttonAlignment: 'middle', borderRadius: '13px' } });
  assert.ok(!invalid.includes('width:'));
  assert.ok(!invalid.includes('height:'));
  assert.ok(!invalid.includes('calc('));
  assert.match(invalid, /target="_blank"/, 'linkBehaviour inválido cai no default');
  assert.match(invalid, /justify-content: flex-start/, 'alignment inválido cai no default');
  assert.match(invalid, /border-radius: 4px/, 'raio inválido cai no default');

  // 9. Allowlist — só propriedades aprovadas passam.
  assert.deepEqual(filterDeclarations('color: red; position: fixed; background-color: #fff'), ['color: red', 'background-color: #fff']);
  assert.deepEqual(filterDeclarations('font-size: 14px; padding: 4px 8px; box-shadow: 0 1px 2px rgba(0,0,0,.2)'), ['font-size: 14px', 'padding: 4px 8px', 'box-shadow: 0 1px 2px rgba(0,0,0,.2)']);
  assert.deepEqual(filterDeclarations('min-width: 10px; max-height: 40px; display: flex; gap: 8px; cursor: pointer'), ['min-width: 10px', 'max-height: 40px', 'display: flex', 'gap: 8px', 'cursor: pointer']);

  // 10. Allowlist — casos maliciosos descartam a declaração inteira.
  const malicious = filterDeclarations([
    'background-image: url(https://mal.invalid/x.png)',
    'width: expression(alert(1))',
    'color: red\\; position: fixed',
    'font-size: 14px /* comentario',
    'background: <script>alert(1)</script>',
    'color: #fff > img',
    'border: 1px solid @evil',
    'color: red !important',
    'background: javascript:alert(1)',
    'behavior: url(#default#time2)',
    'color: rgb(1,2,3)'
  ].join('; '));
  const properties = malicious.map((declaration) => declaration.split(':')[0].trim());
  assert.deepEqual(properties, ['color'], 'só a última declaração limpa sobrevive');
  assert.ok(malicious.every((declaration) => !/url\(|expression|\\|\/\*|<|>|@|!important|javascript:|behavior/i.test(declaration)), 'nenhum valor perigoso sobrevive');

  // 11. Estilos livres aplicam inline para container/botão; hover gera <style> escopado.
  const free = modMjEnhancedButton.render({ settings: {
    ...modMjEnhancedButton.settings, label: 'B',
    containerStyles: 'background-color: #f5f5f5; z-index: 9',
    buttonStyles: 'font-weight: 900; color: #123',
    buttonOnHoverStyles: 'color: #abc; background-color: #def'
  } });
  assert.match(free, /background-color: #f5f5f5/, 'containerStyles aprovado vira inline');
  assert.ok(!free.includes('z-index'), 'z-index fora da allowlist é descartado');
  assert.match(free, /font-weight: 900/);
  assert.match(free, /color: #123/);
  assert.match(free, /<style>\.mod-mj-enhanced-button\[data-mj-btn="([^"]+)"\]\s*\.mod-mj-enhanced-button__link:hover\{color: #abc; background-color: #def\}<\/style>/);
  assert.ok(!free.match(/data-mj-btn=""/), 'hash determinístico presente');

  // 12. Hover vazio não gera <style>; hash igual para parâmetros iguais; diferente para diferentes.
  assert.ok(!modMjEnhancedButton.render({ settings: { ...modMjEnhancedButton.settings, label: 'B' } }).includes('<style>'));
  const hash = (settings) => (modMjEnhancedButton.render({ settings: { ...modMjEnhancedButton.settings, ...settings } }).match(/data-mj-btn="([^"]+)"/) ?? [])[1];
  assert.equal(hash({ label: 'B' }), hash({ label: 'B' }), 'id determinístico: mesmo hash para mesma config');
  assert.notEqual(hash({ label: 'B' }), hash({ label: 'C' }), 'hash difere quando config difere');

  // 13. CSS: sem url(/@import/!important; seletores começam pela raiz.
  const css = readFileSync(resolve(repoRoot, 'extensions/exemplos-spfx/media/mod_mj_enhanced_button/css/enhanced-button.css'), 'utf8');
  assert.ok(!css.includes('url(') && !css.includes('@import') && !css.includes('!important'));
  for (const line of css.split('\n')) {
    const match = /^([^@}]+)\{\s*$/.exec(line.trim());
    if (match) assert.ok(match[1].startsWith('.mod-mj-enhanced-button'), `seletor fora da raiz: ${match[1]}`);
  }

  console.log('ok - mod_mj_enhanced_button (XML, defaults, render, safeUrl, escape, opções, allowlist com 10 casos maliciosos, hover escopado, CSS)');
}

if (process.argv[1] && process.argv[1].endsWith('mod_mj_enhanced_button.test.js')) {
  runModMjEnhancedButtonTests();
}
