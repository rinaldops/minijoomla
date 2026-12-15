/*
 * Testes autocontidos da extensão `camap-v3-mission` — mesmo padrão de
 * autocontenção do pacote `camap-v3` (ver ../../index.js): não depende
 * de nada em web-devs/MINIJOOMLA/.
 *
 * MISSAO-02 (29/11/2026): o `quote` é campo `editor` (TinyMCE) e chega
 * como HTML; a extensão só exibe o que o sanitizador do host devolve
 * (ou o fallback de texto puro escapado), e as 4 margens, o alinhamento
 * do rótulo e o estado vazio (inclusive "só imagem") são verificados.
 *
 * MISSAO-03 (04/12/2026): o fundo verde-claro (o mesmo ice da faixa de
 * Links) volta à raiz, e o rótulo e os links do texto passam ao
 * `--camap-green-dark` pelo contraste AA sobre o ice (4,196:1 → 5,668:1);
 * nenhuma propriedade `color` usa mais `#00866b`/`--camap-green`.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { renderMission, missionModule } from '../../../../src/modules/mod_quote_band/mod_quote_band.js';

const EMPTY_STATE = /Nenhuma citação configurada\./;

const PROD_SETTINGS_15 = {
  label: 'Nossa missão',
  quote: 'Contribuir com a segurança energética entregando potencial de produção aos ativos da BC e ES por meio da construção, da manutenção e do suporte à operação de poços, com segurança e integridade, respeito ao meio ambiente, baixo custo, inovação e valorizando as pessoas.',
  moduleClass: '',
  headerTag: 'h2',
  headerClass: ''
};

export async function runMissionTests() {
  /* ---- Sanitizador presente: o HTML devolvido é o que sai ---- */

  // Estado vazio sem quote: mensagem, não string vazia.
  assert.match(renderMission(), EMPTY_STATE);
  assert.match(renderMission({ quote: '' }), EMPTY_STATE);
  assert.match(renderMission({ quote: '<p>&nbsp;</p>' }), EMPTY_STATE);
  // `<p>&nbsp;<img /></p>` NÃO é vazio quando há imagem no HTML sanitizado.
  const imgOnly = renderMission({ quote: '<p>&nbsp;</p><p><img src="/x.png" alt=""></p>' }, (html) => html);
  assert.doesNotMatch(imgOnly, EMPTY_STATE, 'imagem no HTML sanitizado impede o estado vazio');
  assert.match(imgOnly, /<blockquote class="camap-v3-mission__quote"><p>&nbsp;<\/p><p><img src="\/x\.png" alt=""><\/p><\/blockquote>/,
    'HTML com imagem chega ao blockquote como o sanitizador devolveu');
  // `''` com sanitizador que devolve vazio: estado vazio.
  assert.match(renderMission({ quote: '' }, (html) => html), EMPTY_STATE);

  // Instância real 15 (texto puro da produção): com sanitizador que
  // devolve o texto, o texto integral sai no blockquote.
  const identity = (html) => html;
  const prod15 = renderMission(PROD_SETTINGS_15, identity);
  assert.equal(prod15,
    `<div class="camap-v3-mission" style="padding:72px 72px 0px 72px"><span class="camap-v3-mission__eyebrow camap-v3-mission__eyebrow--left">Nossa missão</span><blockquote class="camap-v3-mission__quote">${PROD_SETTINGS_15.quote}</blockquote></div>`,
    'instância real 15: texto integral, padding 72/72/0/72 e rótulo --left');
  assert.doesNotMatch(prod15, /moduleClass|headerTag|<h2/, 'chaves extras do host não vazam para o markup');

  // HTML formatado do editor chega EXATAMENTE como o sanitizador devolveu.
  const richHtml = '<p style="text-align: center;"><span style="font-size: 36pt;">Missão</span> <strong>grande</strong>, <em>verde</em> e <a href="https://example.org">com link</a>.</p>';
  const rich = renderMission({ quote: richHtml }, identity);
  assert.equal(rich,
    `<div class="camap-v3-mission" style="padding:72px 72px 0px 72px"><blockquote class="camap-v3-mission__quote">${richHtml}</blockquote></div>`,
    'HTML formatado do editor chega ao blockquote exatamente como o sanitizador devolveu');

  // Sem rótulo: só o blockquote, com o padding inline na raiz.
  const noLabel = renderMission({ quote: richHtml }, identity);
  assert.doesNotMatch(noLabel, /eyebrow/, 'sem label não há eyebrow');

  // O valor CRU nunca é exibido quando o sanitizador devolve outra coisa.
  const neutered = renderMission({ quote: '<script>alert(1)</script><p>Texto</p>' }, () => '<p>Texto</p>');
  assert.doesNotMatch(neutered, /script/, 'o valor cru não vaza quando o sanitizador o substitui');

  /* ---- Fallback sem sanitizador (host antigo): texto puro escapado ---- */

  const fallback = renderMission({ quote: '<p>Contribuir <b>com</b> energia.</p>' });
  assert.equal(fallback,
    '<div class="camap-v3-mission" style="padding:72px 72px 0px 72px"><blockquote class="camap-v3-mission__quote"><p>Contribuir com energia.</p></blockquote></div>',
    'fallback sem sanitizador: sem tags e sem atributos, texto normalizado num <p>');
  const fallbackTags = renderMission({ quote: 'Texto <img src=x onerror=alert(2)>' });
  assert.equal(fallbackTags,
    '<div class="camap-v3-mission" style="padding:72px 72px 0px 72px"><blockquote class="camap-v3-mission__quote"><p>Texto</p></blockquote></div>',
    'fallback: as tags saem, só o texto normalizado permanece');
  const fallbackEntities = renderMission({ quote: 'A & B < C' });
  assert.match(fallbackEntities, /<p>A &amp; B &lt; C<\/p>/, 'fallback escapa entidades e sinais');
  // Tag isuada sem texto visível: também vira estado vazio no fallback.
  assert.match(renderMission({ quote: '<img src=x onerror=alert(2)>' }), EMPTY_STATE);

  /* ---- Margens: defaults, válidos, vazios, negativos, estouro, inválidos ---- */

  // Defaults da tabela quando ausentes: 72 72 0 72.
  assert.match(renderMission({ quote: 'x' }, identity), /style="padding:72px 72px 0px 72px"/, 'margens default');
  // Valores válidos, um a um.
  assert.match(renderMission({ quote: 'x', marginTop: 0, marginRight: 10, marginBottom: 20, marginLeft: 30 }, identity),
    /style="padding:0px 10px 20px 30px"/, 'margens válidas uma a uma');
  // String numérica também vira margem.
  assert.match(renderMission({ quote: 'x', marginTop: '16' }, identity), /style="padding:16px 72px 0px 72px"/, 'margem como string numérica');
  // Vazio e ausente usam o default de cada lado.
  assert.match(renderMission({ quote: 'x', marginTop: '', marginRight: null, marginBottom: '  ', marginLeft: undefined }, identity),
    /style="padding:72px 72px 0px 72px"/, 'valor vazio/ausente usa o default do lado');
  // Negativo e estouro são limitados a 0 e 600.
  assert.match(renderMission({ quote: 'x', marginTop: -5, marginRight: 9999 }, identity),
    /style="padding:0px 600px 0px 72px"/, 'negativo vira 0 e estouro vira 600');
  // Inválido usa o default.
  assert.match(renderMission({ quote: 'x', marginTop: 'abc' }, identity),
    /style="padding:72px 72px 0px 72px"/, 'valor não numérico usa o default');

  /* ---- Alinhamento do rótulo ---- */

  for (const value of ['left', 'center', 'right']) {
    assert.match(renderMission({ label: 'R', quote: 'x', labelAlign: value }, identity),
      new RegExp(`camap-v3-mission__eyebrow--${value}`), `labelAlign ${value} vira modificador --${value}`);
  }
  assert.match(renderMission({ label: 'R', quote: 'x', labelAlign: 'diagonal' }, identity),
    /camap-v3-mission__eyebrow--left/, 'labelAlign inválido vira left');
  assert.match(renderMission({ label: 'R', quote: 'x', labelAlign: '' }, identity),
    /camap-v3-mission__eyebrow--left/, 'labelAlign vazio vira left');

  /* ---- Escape do rótulo ---- */

  const unsafeLabel = renderMission({ label: '<script>alert(1)</script>', quote: 'x' }, identity);
  assert.doesNotMatch(unsafeLabel, /<script>/, 'rótulo nunca injeta script');
  assert.match(unsafeLabel, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/, 'rótulo é escapado');

  /* ---- Contrato de módulo ---- */

  assert.equal(missionModule.name, 'mod_quote_band');
  assert.equal(typeof missionModule.render, 'function');
  assert.equal(missionModule.settings.position, 'main-top');
  assert.deepEqual(missionModule.settingsSchema, {
    label: 'string', labelAlign: 'string', quote: 'string',
    marginTop: 'number', marginRight: 'number', marginBottom: 'number', marginLeft: 'number'
  });
  // O render do módulo repassa o sanitizeEditorHtml do contexto.
  const upper = missionModule.render({ settings: { quote: '<p>x</p>' }, sanitizeEditorHtml: (html) => html.toUpperCase() });
  assert.equal(upper, '<div class="camap-v3-mission" style="padding:72px 72px 0px 72px"><blockquote class="camap-v3-mission__quote"><P>X</P></blockquote></div>',
    'render do módulo usa o sanitizeEditorHtml do contexto');

  /* ---- Manifesto coerente com o settingsSchema ---- */

  const manifest = JSON.parse(await readFile(new URL('./manifest.original.json', import.meta.url), 'utf8'));
  assert.equal(manifest.key, 'camap-v3-mission');
  assert.equal(manifest.type, 'Module');
  assert.equal(manifest.entryPointUrl, './module.js');
  assert.equal(manifest.version, '0.5.0', 'PADRONIZACAO eleva a versão da extensão');
  assert.deepEqual(manifest.params.map((p) => p.name), ['label', 'labelAlign', 'quote', 'marginTop', 'marginRight', 'marginBottom', 'marginLeft'],
    'os 7 parâmetros, nesta ordem');
  assert.equal(manifest.params.find((p) => p.name === 'quote').type, 'editor', 'quote é campo editor');
  const labelAlign = manifest.params.find((p) => p.name === 'labelAlign');
  assert.equal(labelAlign.type, 'select');
  assert.deepEqual(labelAlign.options, [
    { value: 'left', label: 'À esquerda' },
    { value: 'center', label: 'Centralizado' },
    { value: 'right', label: 'À direita' }
  ], 'labelAlign: 3 opções com rótulos');
  for (const name of ['marginTop', 'marginRight', 'marginBottom', 'marginLeft']) {
    const margin = manifest.params.find((p) => p.name === name);
    assert.equal(margin.type, 'number');
    assert.equal(margin.min, 0, `${name}: min 0`);
    assert.equal(margin.max, 600, `${name}: max 600`);
  }
  assert.deepEqual(manifest.params.map((p) => p.name).sort(), Object.keys(missionModule.settingsSchema).sort(),
    'params do manifesto = chaves do settingsSchema');
  // Descrição sem o "sem exigir HTML" da versão anterior.
  assert.ok(!/sem exigir HTML/.test(manifest.description), 'descrição sem "sem exigir HTML"');
  assert.ok(/editor/.test(manifest.description) && /margens/i.test(manifest.description), 'descrição fala do editor e das margens');
  assert.ok(/fundo verde-claro/i.test(manifest.description), 'MISSAO-03: descrição cita o fundo verde-claro');

  /* ---- Pacote XML em sincronia (fonte gerada pelo builder) ---- */

  const xml = await readFile(new URL('../../../../src/modules/mod_quote_band/mod_quote_band.xml', import.meta.url), 'utf8');
  assert.match(xml, /<field name="quote" type="editor" label="Texto \(editor\)" default="" \/>/, 'XML: quote é type="editor"');
  assert.match(xml, /<field name="labelAlign" type="select" label="Alinhamento do rótulo" default="left">/, 'XML: labelAlign select com default left');
  assert.match(xml, /<option value="left">À esquerda<\/option>/, 'XML: opção left');
  assert.match(xml, /<option value="center">Centralizado<\/option>/, 'XML: opção center');
  assert.match(xml, /<option value="right">À direita<\/option>/, 'XML: opção right');
  const basic = xml.slice(xml.indexOf('<fieldset name="basic"'), xml.indexOf('</fieldset>'));
  assert.equal((basic.match(/<option /g) || []).length, 3, 'XML basic: exatamente 3 <option>; advanced pertence ao núcleo');
  for (const name of ['marginTop', 'marginRight', 'marginBottom', 'marginLeft']) {
    assert.match(xml, new RegExp(`<field name="${name}" type="number"[^>]*min="0" max="600"`), `XML: ${name} number 0–600`);
  }

  /* ---- CSS próprio da MISSAO-02 ---- */

  const css = await readFile(new URL('../../../../src/media/mod_quote_band/css/mission.css', import.meta.url), 'utf8');
  // 1) NENHUM seletor do shell (comentários históricos não são seletor).
  const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(cssNoComments, /camap-v3-template/, 'nenhum seletor de shell fora de comentários');
  for (const selector of cssNoComments.split('}').map((rule) => rule.split('{')[0].trim()).filter(Boolean)) {
    assert.ok(selector.startsWith('.camap-v3-mission') || selector.startsWith('.camap-v3-mission ') || /\.camap-v3-mission[,+ ]/.test(selector.split('\n').join(' ').trim()),
      `todo seletor começa em .camap-v3-mission: "${selector}"`);
  }
  assert.doesNotMatch(cssNoComments, /!important/, 'CSS da extensão não usa !important');
  // 2) Sem max-width no quote (a largura vem das margens do painel).
  assert.doesNotMatch(cssNoComments, /\.camap-v3-mission__quote\{[^}]*max-width/, 'quote sem max-width');
  // O único max-width permitido é o das imagens do editor (100%).
  for (const rule of cssNoComments.split('}')) {
    if (!/max-width/.test(rule)) continue;
    assert.match(rule.split('{')[0].trim(), /\.camap-v3-mission__quote img/, 'max-width só nas imagens do editor');
    assert.match(rule, /max-width:100%/, 'o max-width permitido é 100%');
  }
  // 3) Regras da MISSAO-02.
  assert.match(cssNoComments, /\.camap-v3-mission\{[^}]*box-sizing:border-box;[^}]*background:var\(--camap-ice,#eef8f6\);[^}]*padding:72px 72px 0;[^}]*text-align:left\s*\}/, 'raiz MISSAO-03: fundo ice da faixa de Links, fallback 72/72/0 e sem clamp');
  assert.match(cssNoComments, /\.camap-v3-mission__eyebrow\{[^}]*display:block;[^}]*margin:0;[^}]*color:var\(--camap-green-dark,#006f5a\);[^}]*font:700 12px\/1 Manrope,Arial,sans-serif;[^}]*letter-spacing:\.16em;[^}]*text-transform:uppercase\s*\}/, 'eyebrow igual ao atual');
  assert.match(cssNoComments, /\.camap-v3-mission__eyebrow--center\{[^}]*text-align:center\s*\}/, 'eyebrow--center');
  assert.match(cssNoComments, /\.camap-v3-mission__eyebrow--right\{[^}]*text-align:right\s*\}/, 'eyebrow--right');
  assert.match(cssNoComments, /\.camap-v3-mission__quote\{[^}]*display:block;[^}]*margin:0;[^}]*padding:0;[^}]*border:0;[^}]*quotes:none;[^}]*color:var\(--camap-navy,#003b52\);[^}]*font:500 28px\/1\.4 Manrope,Arial,sans-serif;[^}]*letter-spacing:-\.02em\s*\}/, 'quote: baseline tipográfico do editor');
  assert.match(cssNoComments, /\.camap-v3-mission__eyebrow\+\.camap-v3-mission__quote\{[^}]*margin-top:16px\s*\}/, 'eyebrow + quote: 16px');
  assert.match(cssNoComments, /\.camap-v3-mission__quote::before,\s*\.camap-v3-mission__quote::after\{[^}]*content:none\s*\}/, 'as aspas decorativas continuam suprimidas');
  assert.match(cssNoComments, /\.camap-v3-mission__quote :where\(p,h1,h2,h3,h4,h5,h6,ul,ol,blockquote,figure,table,pre\)\{[^}]*margin:0 0 \.5em\s*\}/, 'blocos do editor com margem 0 0 .5em');
  assert.match(cssNoComments, /\.camap-v3-mission__quote>:last-child\{[^}]*margin-bottom:0\s*\}/, 'último filho sem margem residual');
  assert.match(cssNoComments, /\.camap-v3-mission__quote :where\(h1,h2,h3,h4,h5,h6\)\{[^}]*font-family:inherit;[^}]*color:inherit;[^}]*line-height:1\.2\s*\}/, 'títulos do editor herdam a faixa');
  assert.match(cssNoComments, /\.camap-v3-mission__quote :where\(ul,ol\)\{[^}]*padding-left:1\.5em\s*\}/, 'listas do editor com recuo');
  // Previa MISSAO-02: a fonte do corpo do shell (0,1,1) vencia o texto sem formatacao; a extensao herda a fonte com (0,2,1).
  assert.match(cssNoComments, /\.camap-v3-mission \.camap-v3-mission__quote :is\(p,li,dd,span\)\{\s*font-family:inherit\s*\}/, 'texto sem formatacao herda a fonte da Missao');
  assert.match(cssNoComments, /\.camap-v3-mission \.camap-v3-mission__quote :is\(h1,h2,h3,h4,h5,h6\)\{\s*font-family:inherit;\s*letter-spacing:inherit\s*\}/, 'titulos do editor sem a fonte e o letter-spacing do shell');
  assert.match(cssNoComments, /\.camap-v3-mission__quote img\{[^}]*max-width:100%;[^}]*height:auto\s*\}/, 'imagens do editor responsivas');
  assert.match(cssNoComments, /\.camap-v3-mission__quote a\{[^}]*color:var\(--camap-green-dark,#006f5a\)\s*\}/, 'links do editor no green-dark da faixa de Links');
  // MISSAO-03: o verde clarificado (#00866b / --camap-green) nao aparece em
  // nenhuma propriedade `color` do CSS da Missao, fora dos comentarios —
  // sobre o fundo ice ele reprovava o contraste AA (4,196:1 < 4,5:1).
  for (const rule of cssNoComments.split('}')) {
    const bodyMatch = rule.split('{')[1];
    if (!bodyMatch || !/color\s*:/.test(bodyMatch)) continue;
    assert.doesNotMatch(bodyMatch, /#00866b|--camap-green,/, 'MISSAO-03: nenhuma propriedade color usa #00866b ou --camap-green');
  }

  console.log('camap-v3-mission: MISSAO-03 — fundo verde-claro (o mesmo ice da faixa de Links) e rótulo e links no green-dark pelo contraste AA; além disso: editor sanitizado (HTML integral ou fallback escapado), 4 margens 0–600 inline, alinhamento do rótulo, estado vazio com ou sem imagem, escape do rótulo, manifesto 0.4.0 e CSS próprio completo, sem shell e sem !important.');
}
