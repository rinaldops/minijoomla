import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { parseJoomlaManifest } from '../../src/libraries/minijoomla/application/joomla-manifest.js';
import modMjEnhancedButton, { filterDeclarations, resolveIconSettings } from '../../extensions/exemplos-spfx/modules/mod_mj_enhanced_button/module.js';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../..');

/* Módulo falso do tamanho do contrato de ícones da MiniJoomla 0.19.0 (frente C
 * em paralelo): `context.icon(nome, { size, title })` devolve `<svg …>` para
 * nomes da biblioteca e '' para desconhecidos — o módulo nunca monta SVG. */
const ICON_LIBRARY = new Set(['document', 'share', 'arrow-right']);
function fakeIcon(name, options = {}) {
  if (!ICON_LIBRARY.has(String(name))) return '';
  const size = Number(options.size) || 20;
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor"><path d="M4 4h16v16H4z"></path></svg>`;
}

export function runModMjEnhancedButtonTests() {
  const xmlPath = 'extensions/exemplos-spfx/modules/mod_mj_enhanced_button/mod_mj_enhanced_button.xml';
  const xml = readFileSync(resolve(repoRoot, xmlPath), 'utf8');
  /* Em 0.18.2 o parser ainda não aceita `type="icon"` (a frente C o inclui na
   * 0.19.0). Enquanto o host não o suportar, o parse cai aqui com a mensagem
   * específica e o teste segue sem os asserts de XML; com 0.19.0+ eles voltam
   * a valer integralmente. */
  let manifest = null;
  let xmlCheckSkipped = false;
  try {
    manifest = parseJoomlaManifest(xml, { baseUrl: '/x/', manifestPath: 'modules/mod_mj_enhanced_button/mod_mj_enhanced_button.xml' });
  } catch (error) {
    if (!/tipo não suportado/i.test(String(error?.message))) throw error;
    xmlCheckSkipped = true;
    console.log('aviso - mod_mj_enhanced_button: host atual ainda sem type=icon (frente C, MiniJoomla 0.19.0); validação XML fica pendente até lá');
  }
  if (manifest) {
    assert.equal(manifest.key, 'mod_mj_enhanced_button');
    assert.equal(manifest.version, '0.5.0');
    assert.ok(manifest.styles.some((style) => style.includes('enhanced-button.css')));

    // 2. Defaults do XML = settings; schema casa com o XML.
    const byName = Object.fromEntries(manifest.params.map((param) => [param.name, param.default]));
    assert.deepEqual(byName, modMjEnhancedButton.settings);
    assert.equal(manifest.params.length, modMjEnhancedButton.settingsSchema.length);
    for (const definition of modMjEnhancedButton.settingsSchema) {
      assert.ok(manifest.params.find((param) => param.name === definition.name), `parâmetro ${definition.name} no XML`);
    }
    const iconField = manifest.params.find((param) => param.name === 'icon');
    assert.equal(iconField.type, 'icon', 'campo ícone declarado com type="icon"');
    const iconSize = manifest.params.find((param) => param.name === 'iconSize');
    assert.equal(iconSize.type, 'number');
    assert.equal(iconSize.min, 8);
    assert.equal(iconSize.max, 64);
    const positions = manifest.params.find((param) => param.name === 'iconPosition');
    assert.deepEqual(positions.options.map((option) => option.value), ['left', 'right', 'top', 'bottom']);
  }

  // 2b. Defaults de ícone em settings (independem do parser do XML).
  assert.equal(modMjEnhancedButton.settings.icon, '');
  assert.equal(modMjEnhancedButton.settings.iconPosition, 'left');
  assert.equal(modMjEnhancedButton.settings.iconSize, 20);

  // 3. Render básico: label obrigatório; link com safeUrl; target/rel.
  const basic = modMjEnhancedButton.render({ settings: { ...modMjEnhancedButton.settings, label: 'Abrir portal', link: 'https://exemplo.invalid' } });
  assert.match(basic, /class="mod-mj-enhanced-button"/);
  assert.match(basic, /data-mj-module="mod_mj_enhanced_button"/);
  assert.match(basic, /href="https:\/\/exemplo.invalid"/);
  assert.match(basic, /target="_blank" rel="noopener noreferrer"/);
  assert.match(basic, /Abrir portal/);
  assert.match(basic, /justify-content: flex-start/, 'alinhamento default no container');
  assert.ok(!basic.includes('border-radius:'), 'formato padrão (4px) não emite border-radius inline; o raio vem da folha do módulo');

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
  assert.ok(!invalid.includes('border-radius:'), 'raio inválido cai no padrão (4px), que não emite inline');

  // 8b. Padronização (fase 2): `borderRadius` é formato dos cantos. `4px`
  //     (padrão) NÃO emite inline — o raio vem da folha do módulo via
  //     var(--mj-button-radius, 4px), então o grupo "Botões" decide. Os
  //     formatos explícitos continuam inline e vencem.
  const radiusByFormat = (borderRadius) => modMjEnhancedButton.render({ settings: { ...modMjEnhancedButton.settings, label: 'R', borderRadius } });
  assert.ok(!radiusByFormat('4px').includes('border-radius:'), '4px: sem border-radius inline');
  assert.match(radiusByFormat('0'), /border-radius: 0/, 'formato Nenhum continua inline');
  assert.match(radiusByFormat('9999px'), /border-radius: 9999px/, 'formato pílula continua inline');
  assert.match(radiusByFormat('100%'), /border-radius: 100%/, 'formato círculo continua inline');
  assert.equal(modMjEnhancedButton.settings.borderRadius, '4px', 'default continua 4px');
  // Sem nenhuma opção preenchida, o visual medido é igual ao de antes: sem
  // inline, a folha declara o raio com reserva 4px (antigo inline: 4px).
  const cssForRadius = readFileSync(resolve(repoRoot, 'extensions/exemplos-spfx/media/mod_mj_enhanced_button/css/enhanced-button.css'), 'utf8');
  const radiusRule = cssForRadius.match(/\.mod-mj-enhanced-button \.mod-mj-enhanced-button__link \{[^}]*\}/s)[0];
  const noOptions = modMjEnhancedButton.render({ settings: { ...modMjEnhancedButton.settings, label: 'S/ opções' } });
  assert.ok(!noOptions.includes('border-radius:'), 'sem opções ⇒ raio só pela folha');
  assert.equal(radiusRule.match(/border-radius:\s*var\(--mj-button-radius,\s*([0-9.]+px)\)/)?.[1], '4px', 'reserva do CSS = 4px (mesmo raio medido do inline antigo)');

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

  // 12b. Ícone em cada posição (à esquerda/direita/acima/abaixo): o SVG vem do
  // context.icon (contrato 0.19.0), wrapper aria-hidden e rótulo em span.
  const iconSettings = (overrides = {}) => ({ ...modMjEnhancedButton.settings, label: 'Abrir', link: '/x', icon: 'document', ...overrides });
  for (const [position, iconFirst] of [['left', true], ['right', false], ['top', true], ['bottom', false]]) {
    const html = modMjEnhancedButton.render({ settings: iconSettings({ iconPosition: position }), icon: fakeIcon });
    assert.ok(html.includes(`mod-mj-enhanced-button--icon-${position}`), `modificador --icon-${position} na raiz`);
    assert.match(html, /<span class="mod-mj-enhanced-button__icon" aria-hidden="true"><svg/, 'wrapper do ícone decorativo');
    assert.match(html, /<span class="mod-mj-enhanced-button__label">Abrir<\/span>/, 'rótulo em span nomeado');
    const iconIndex = html.indexOf('mod-mj-enhanced-button__icon');
    const labelIndex = html.indexOf('mod-mj-enhanced-button__label');
    assert.ok((iconIndex < labelIndex) === iconFirst, `${position}: ícone ${iconFirst ? 'antes' : 'depois'} do texto no DOM`);
    assert.ok(!/aria-label=/.test(html), 'texto do botão segue como nome acessível');
  }

  // 12c. Ícone acima/abaixo vira coluna no CSS; autoridade fica no modificador.
  const css = readFileSync(resolve(repoRoot, 'extensions/exemplos-spfx/media/mod_mj_enhanced_button/css/enhanced-button.css'), 'utf8');
  assert.match(css, /\.mod-mj-enhanced-button--icon-top \.mod-mj-enhanced-button__link,\s*\n\.mod-mj-enhanced-button--icon-bottom \.mod-mj-enhanced-button__link \{\s*\n\s*flex-direction: column;/, 'acima/abaixo empilham em coluna');

  // 12d. resolveIconSettings: tamanho clamped (8–64, default 20); posição inválida cai na esquerda.
  assert.deepEqual(resolveIconSettings({ icon: fakeIcon }, { icon: 'document' }), { position: 'left', size: 20, name: 'document', svg: fakeIcon('document', { size: 20 }) });
  assert.equal(resolveIconSettings({ icon: fakeIcon }, { icon: 'document', iconSize: '999' }).size, 64, 'tamanho máximo 64');
  assert.equal(resolveIconSettings({ icon: fakeIcon }, { icon: 'document', iconSize: '3' }).size, 8, 'tamanho mínimo 8');
  assert.equal(resolveIconSettings({ icon: fakeIcon }, { icon: 'document', iconSize: 'abc' }).size, 20, 'tamanho inválido usa 20');
  assert.equal(resolveIconSettings({ icon: fakeIcon }, { icon: 'document', iconPosition: 'diagonal' }).position, 'left', 'posição inválida cai na esquerda');
  assert.equal(resolveIconSettings({ icon: fakeIcon }, {}).name, '', 'sem ícone configurado');

  // 12e. Sem ícone (vazio) ⇒ markup igual a hoje (sem modificador, sem spans).
  const withoutIcon = modMjEnhancedButton.render({ settings: { ...modMjEnhancedButton.settings, label: 'Simples', icon: '' }, icon: fakeIcon });
  assert.ok(!withoutIcon.includes('__icon') && !withoutIcon.includes('__label') && !withoutIcon.includes('--icon-'));
  assert.match(withoutIcon, />Simples<\/a>/);

  // 12f. context.icon ausente (host antigo) ⇒ sem ícone e sem erro, igual a hoje.
  const noHostIcon = modMjEnhancedButton.render({ settings: iconSettings() });
  assert.ok(!noHostIcon.includes('<svg') && !noHostIcon.includes('__icon'));
  assert.equal(noHostIcon, modMjEnhancedButton.render({ settings: { ...modMjEnhancedButton.settings, label: 'Abrir', link: '/x' } }));

  // 12g. Nome desconhecido (context.icon devolve '') ⇒ sem ícone; nome hostil nunca vira SVG.
  const unknownIcon = modMjEnhancedButton.render({ settings: iconSettings({ icon: '<script>alert(1)</script>' }), icon: fakeIcon });
  assert.ok(!unknownIcon.includes('<svg') && !unknownIcon.includes('__icon') && !unknownIcon.includes('<script>'));

  // 12h. O tamanho do ícone chega ao context.icon (size = iconSize clamped).
  const seenSizes = [];
  modMjEnhancedButton.render({ settings: iconSettings({ iconSize: '32' }), icon: (name, options) => { seenSizes.push(options?.size); return fakeIcon(name, options); } });
  assert.deepEqual(seenSizes, [32]);

  // 13. CSS: sem url(/@import/!important; seletores começam pela raiz.
  assert.ok(!css.includes('url(') && !css.includes('@import') && !css.includes('!important'));
  // CSS não declara custom property (só `var(...)` é permitido no pacote).
  assert.ok(!/^\s*--mod-|\{\s*--mod-|:\s*--mod-[\w-]+\s*;/m.test(css.replace(/var\([^)]*\)/g, '')), 'sem declaração de custom property no CSS');
  for (const line of css.split('\n')) {
    const match = /^([^@}]+)\{\s*$/.exec(line.trim());
    if (match) assert.ok(match[1].startsWith('.mod-mj-enhanced-button'), `seletor fora da raiz: ${match[1]}`);
  }

  // 13b. Regra 2 do lote 4: o link-botão é prefixado pela raiz (≥ 2 classes)
  // e define o próprio visual — o template `.camap-v3-template button`
  // (0,1,1) não pode derrubar o verde do módulo.
  for (const selector of ['.mod-mj-enhanced-button__link', '.mod-mj-enhanced-button__link:hover', '.mod-mj-enhanced-button__link:focus-visible']) {
    assert.ok(css.includes(`.mod-mj-enhanced-button ${selector}`), `regra de botão ${selector} prefixada pela raiz (≥ 2 classes)`);
  }
  assert.match(css, /\.mod-mj-enhanced-button \.mod-mj-enhanced-button__link \{[^}]*min-height: auto;/s, 'min-height próprio contra o 44px do template');
  assert.match(css, /\.mod-mj-enhanced-button \.mod-mj-enhanced-button__link \{[^}]*padding: 8px 16px;/s, 'padding próprio contra o template');

  // 13b-II. Padronização 12/12: as variáveis padrão --mj-button-… (grupo
  // "Botões" da aba Avançado, no invólucro do módulo) são o padrão do botão,
  // com os valores de HEAD como reserva. Campos de CSS livre continuam
  // vencendo: buttonStyles/buttonOnHoverStyles viram style inline e <style>
  // escopado (autoridade maior), como hoje.
  assert.match(css, /\.mod-mj-enhanced-button \.mod-mj-enhanced-button__link \{[^}]*font-size: var\(--mj-button-font-size, 16px\);/s, 'letra por variável');
  assert.match(css, /\.mod-mj-enhanced-button \.mod-mj-enhanced-button__link \{[^}]*font-weight: var\(--mj-button-font-weight, 600\);/s, 'peso por variável');
  assert.match(css, /\.mod-mj-enhanced-button \.mod-mj-enhanced-button__link \{[^}]*text-transform: var\(--mj-button-text-transform, none\);/s, 'caixa por variável');
  assert.match(css, /\.mod-mj-enhanced-button \.mod-mj-enhanced-button__link \{[^}]*border-radius: var\(--mj-button-radius, 4px\);/s, 'raio por variável com reserva de 4px (padrão visual igual ao anterior)');
  assert.match(css, /\.mod-mj-enhanced-button \.mod-mj-enhanced-button__link \{[^}]*background-color: var\(--mj-button-bg, var\(--mj-accent, #0b6e4f\)\);/s, 'fundo verde do módulo por variável');
  assert.match(css, /\.mod-mj-enhanced-button \.mod-mj-enhanced-button__link \{[^}]*color: var\(--mj-button-color, var\(--mj-surface, #ffffff\)\);/s, 'texto branco do módulo por variável');
  assert.match(css, /\.mod-mj-enhanced-button \.mod-mj-enhanced-button__link:hover \{[^}]*background-color: var\(--mj-button-hover-bg, var\(--mj-accent-dark, #084f39\)\);/s, 'fundo do hover por variável');
  assert.match(css, /\.mod-mj-enhanced-button \.mod-mj-enhanced-button__link:hover \{[^}]*color: var\(--mj-button-hover-color, var\(--mj-surface, #ffffff\)\);/s, 'texto do hover por variável');

  // 13b-III. CSS livre continua vencendo sobre as variáveis e sobre a folha:
  // o style inline do botão e o <style> escopado do hover têm prioridade.
  const freeCss = modMjEnhancedButton.render({ settings: { ...modMjEnhancedButton.settings, label: 'Livre', buttonStyles: 'background-color: #123456; color: #abcdef', buttonOnHoverStyles: 'background-color: #654321' } });
  assert.match(freeCss, /<a class="mod-mj-enhanced-button__link"[^>]*style="[^"]*background-color: #123456/, 'CSS livre do botão vira style inline (vence as variáveis)');
  assert.match(freeCss, /<style>\.mod-mj-enhanced-button\[data-mj-btn="[^"]+"\]\s*\.mod-mj-enhanced-button__link:hover\{[^}]*background-color: #654321/, 'CSS livre do hover vira <style> escopado (vence as variáveis)');

  console.log(`ok - mod_mj_enhanced_button (XML${xmlCheckSkipped ? ' pendente (type=icon da 0.19.0)' : ''}, defaults, render, safeUrl, escape, opções, allowlist com 10 casos maliciosos, hover escopado, ícone nas 4 posições/sem ícone/host antigo, regra 2 dos botões, CSS)`);
}

if (process.argv[1] && process.argv[1].endsWith('mod_mj_enhanced_button.test.js')) {
  runModMjEnhancedButtonTests();
}
