import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { checkModuleFolder, checkModuleStandard } from '../scripts/padrao-modulos-check.mjs';

/*
 * Sondas sintéticas do verificador endurecido (fase 2, revisão — bloqueante 1
 * e importante 1): scripts/padrao-modulos-check.mjs tem de acusar cada
 * propriedade de botão declarada SEM ler a variável do grupo "Botões"
 * (docs/PADRAO-MODULOS.md, seções 4 e 5) e aceitar a mesma declaração LENDO
 * a variável com reserva; classificar o alvo dentro de `:is()`, `:where()`,
 * `:not()` e `:has()` com a especificidade do CSS (`:where` vale zero,
 * `:is`/`:not`/`:has` valem o argumento mais específico); exigir o prefixo
 * da classe raiz no primeiro composto; e distinguir hover/ativo
 * (`--mj-button-hover-*`, `--mj-button-active-*`). As exceções registradas
 * no topo do verificador (`border:0`/`border:none` e fundo
 * `transparent`/`none`) têm de continuar aceitas.
 *
 * O módulo sintético segue o padrão `mod_probe` → raiz `.probe`/`.mod-probe`;
 * as classes-chave do alvo usam sufixo `__button`/`__letter`/`__toggle`.
 */

const PROBE_MANIFEST = `<?xml version="1.0" encoding="utf-8"?>
<extension type="module" client="site" method="upgrade">
  <name>Sonda</name><version>1.0.0</version>
  <files><filename module="mod_probe">module.js</filename></files>
</extension>`;

async function probe(cssText, element = 'mod_probe') {
  const { violations } = await checkModuleStandard({
    manifestXml: PROBE_MANIFEST.replace('mod_probe', element),
    cssFiles: [{ name: 'probe.css', text: cssText }]
  });
  return violations;
}

async function probeRules(cssText, element = 'mod_probe') {
  return (await probe(cssText, element)).map((violation) => violation.rule);
}

const PROBE_TEMPLATE_MANIFEST = '<?xml version="1.0" encoding="utf-8"?><extension type="module" client="site" method="upgrade"><name>Sonda template</name><version>1.0.0</version><files><filename module="mod_tpl_template">module.js</filename></files></extension>';
export async function runPadraoModulosVerificadorTests() {
  /* Modo template (segunda revisão): exceções documentadas e o que continua acusado. */
  const templateRules = async (cssText) => (await checkModuleStandard({ manifestXml: PROBE_TEMPLATE_MANIFEST, cssFiles: [{ name: 'tpl.css', text: cssText }], kind: 'template' })).violations.map((v) => v.rule);
  assert.deepEqual(await templateRules(':root { --tpl-cor: #000 }'), [], 'template pode declarar as próprias variáveis');
  assert.deepEqual(await templateRules('@media (forced-colors: active) { .tpl-template button { color: ButtonText; background: ButtonFace } }'), [], 'forced-colors fica de fora');
  assert.deepEqual(await templateRules('.tpl-template .x .btn-danger { color: #fff; background-color: #dc3545 }'), [], 'variante semântica fica de fora');
  assert.ok((await templateRules('.tpl-template .x .btn-primary { background-color: #0d6efd }')).includes('button-rule-reads-var'), '.btn-primary fixo no template continua acusado');
  assert.ok((await templateRules('.tpl-template .x .btn-danger { border-radius: 12px }')).includes('button-rule-reads-var'), 'variante semântica: raio fixo continua acusado (só a cor é isenta)');
  assert.ok((await templateRules('.tpl-template .x .btn-danger { font-weight: 700 }')).includes('button-rule-reads-var'), 'variante semântica: peso fixo continua acusado');
  assert.ok((await probeRules('.mod-probe .mod-probe__btn { font: var(--mj-button-font-size, 16px) 700 serif }')).includes('button-rule-reads-var'), 'font com só a variável de tamanho (peso fixo) é acusado');
  assert.ok((await probeRules('.mod-probe .mod-probe__btn { font: var(--mj-button-font-weight, 400) 16px serif }')).includes('button-rule-reads-var'), 'font com só a variável de peso (tamanho fixo) é acusado');
  assert.ok(!(await probeRules('.mod-probe .mod-probe__btn { font: var(--mj-button-font-weight, 400) var(--mj-button-font-size, 16px) serif }')).includes('button-rule-reads-var'), 'font com as duas variáveis passa');
  /* Quarta revisão: nome completo da variável, alvo da exceção semântica e bordas lógicas. */
  assert.ok((await probeRules('.mod-probe .mod-probe__button { background:var(--mj-button-bg-extra,red) }')).includes('button-rule-reads-var'), 'variável com sufixo não vale como --mj-button-bg');
  assert.ok(!(await probeRules('.mod-probe .mod-probe__button { background:var( --mj-button-bg ,red) }')).includes('button-rule-reads-var'), 'nome exato com espaços passa');
  assert.ok((await templateRules('.tpl-template .btn-danger .x .btn-primary { background-color:#123456 }')).includes('button-rule-reads-var'), 'classe semântica em ancestral não isenta o alvo .btn-primary');
  assert.ok((await templateRules('.tpl-template .x .btn-primary { border-block-color:#123456 }')).includes('button-rule-reads-var'), 'border-block-color fixo é acusado');
  assert.ok((await templateRules('.tpl-template .x .btn-primary { border-inline:1px solid #123456 }')).includes('button-rule-reads-var'), 'border-inline fixo é acusado');
  assert.ok(!(await templateRules('.tpl-template .x .btn-primary { border-block:1px solid var(--mj-button-border-color,#000) }')).includes('button-rule-reads-var'), 'border-block lendo a variável passa');
  /* Sugestão da revisão de fechamento: cada atalho e longhand lógico direcional, um a um. */
  for (const lado of ['block-start', 'block-end', 'inline-start', 'inline-end']) {
    assert.ok((await templateRules(`.tpl-template .x .btn-primary { border-${lado}-color:#123456 }`)).includes('button-rule-reads-var'), `border-${lado}-color fixo é acusado`);
    assert.ok((await templateRules(`.tpl-template .x .btn-primary { border-${lado}:1px solid #123456 }`)).includes('button-rule-reads-var'), `border-${lado} fixo é acusado`);
    assert.ok(!(await templateRules(`.tpl-template .x .btn-primary { border-${lado}:1px solid var(--mj-button-border-color,#000) }`)).includes('button-rule-reads-var'), `border-${lado} lendo a variável passa`);
  }
  assert.ok((await probeRules(':root { --x: 1 } .mod-probe .mod-probe__btn { background: var(--mj-button-bg, red) }')).includes('css-declares-var'), 'em módulo, declarar variável continua acusado');
  /* ---- Bloqueante 1: cada propriedade fixa é acusada; a variável é aceita. ---- */
  const propertyCases = [
    ['background', { fixed: 'background:#fff', var: 'background:var(--mj-button-bg,#fff)' }],
    ['background-color', { fixed: 'background-color:#fff', var: 'background-color:var(--mj-button-bg,#fff)' }],
    ['color', { fixed: 'color:#000', var: 'color:var(--mj-button-color,#000)' }],
    ['border-color', { fixed: 'border-color:#ccc', var: 'border-color:var(--mj-button-border-color,#ccc)' }],
    ['border (cor embutida)', { fixed: 'border:1px solid #ccc', var: 'border:1px solid var(--mj-button-border-color,#ccc)' }],
    ['border-top (cor embutida)', { fixed: 'border-top:1px solid #ccc', var: 'border-top:1px solid var(--mj-button-border-color,#ccc)' }],
    ['border-radius', { fixed: 'border-radius:0', var: 'border-radius:var(--mj-button-radius,0)' }],
    ['border-top-left-radius (longhand)', { fixed: 'border-top-left-radius:0', var: 'border-top-left-radius:var(--mj-button-radius,0)' }],
    ['font-size', { fixed: 'font-size:16px', var: 'font-size:var(--mj-button-font-size,16px)' }],
    ['font-weight', { fixed: 'font-weight:700', var: 'font-weight:var(--mj-button-font-weight,700)' }],
    ['text-transform', { fixed: 'text-transform:uppercase', var: 'text-transform:var(--mj-button-text-transform,none)' }]
  ];
  for (const [name, { fixed, var: withVar }] of propertyCases) {
    const fixedRules = await probeRules(`.mod-probe .mod-probe__button { ${fixed}; }`);
    assert.ok(fixedRules.includes('button-rule-reads-var'), `${name} declarado sem variável é acusado (recebi: ${fixedRules.join(', ')})`);
    const varRules = await probeRules(`.mod-probe .mod-probe__button { ${withVar}; }`);
    assert.ok(!varRules.includes('button-rule-reads-var'), `${name} lendo a variável é aceito (recebi: ${varRules.join(', ')})`);
  }
  console.log('ok - verificador: cada propriedade de botão fixa é acusada e a leitura da variável é aceita');

  /* Variável ERRADA (bg no lugar de border-color) não passa: a leitura tem
   * de ser da variável correspondente. */
  const wrongVar = await probeRules('.mod-probe .mod-probe__button { border-color:var(--mj-button-bg,#ccc); }');
  assert.ok(wrongVar.includes('button-rule-reads-var'), 'ler a variável ERRADA continua acusado');
  console.log('ok - verificador: a variável lida tem de ser a correspondente da propriedade');

  /* ---- Exceções que continuam valendo (registradas no topo do verificador). ---- */
  const exempt = await probeRules('.mod-probe .mod-probe__button { border:0; background:transparent; background-color:none; }');
  assert.deepEqual(exempt, [], 'border:0/border:none e fundo transparent/none não exigem variável');
  console.log('ok - verificador: exceções border:0 e fundo transparent/none continuam aceitas');

  /* ---- Hover e ativo: variáveis próprias do estado (seção 4). ---- */
  const hoverCases = [
    ['background', 'background:var(--mj-button-bg,#fff)'],
    ['background-color', 'background-color:var(--mj-button-color,#fff)'],
    ['color', 'color:var(--mj-button-color,#000)'],
    ['border-color', 'border-color:var(--mj-button-border-color,#ccc)']
  ];
  for (const [name, fixedDeclaration] of hoverCases) {
    const rules = await probeRules(`.mod-probe .mod-probe__button:hover { ${fixedDeclaration}; }`);
    assert.ok(rules.includes('button-rule-reads-var'), `hover declarando ${name} com a variável do estado BASE continua acusado`);
  }
  const hoverOk = await probeRules('.mod-probe .mod-probe__button:hover { background:var(--mj-button-hover-bg,#fff); color:var(--mj-button-hover-color,#000); border-color:var(--mj-button-hover-color,#000); }');
  assert.deepEqual(hoverOk, [], 'hover lendo as variáveis de hover é aceito');
  const focusOk = await probeRules('.mod-probe .mod-probe__button:focus-visible { background:var(--mj-button-hover-bg,#fff); }');
  assert.deepEqual(focusOk, [], ':focus-visible é tratado como hover (mesma família de estado)');

  const activeCases = [
    ['[aria-pressed="true"]', '.mod-probe .mod-probe__letter[aria-pressed="true"]'],
    ['[aria-current="page"]', '.mod-probe .mod-probe__letter[aria-current="page"]'],
    ['[aria-selected="true"]', '.mod-probe .mod-probe__letter[aria-selected="true"]'],
    ['.is-active', '.mod-probe .mod-probe__letter.is-active']
  ];
  for (const [name, selector] of activeCases) {
    const fixedRules = await probeRules(`${selector} { background:#000; }`);
    assert.ok(fixedRules.includes('button-rule-reads-var'), `estado ativo ${name} com fundo fixo é acusado (recebi: ${fixedRules.join(', ')})`);
    const varRules = await probeRules(`${selector} { background:var(--mj-button-active-bg,#000); color:var(--mj-button-active-color,#fff); }`);
    assert.ok(!varRules.includes('button-rule-reads-var'), `estado ativo ${name} lendo --mj-button-active-* é aceito (recebi: ${varRules.join(', ')})`);
  }
  console.log('ok - verificador: hover e ativo exigem as variáveis do próprio estado');

  /* ---- Importante 1: seletores avançados. ---- */
  /* `:is()` propaga o alvo: `.probe :is(button)` estiliza botão. */
  const isButton = await probe('.probe :is(button) { background:red }');
  assert.ok(isButton.some((violation) => violation.rule === 'button-rule-reads-var'), ':is(button) com fundo fixo é acusado');
  assert.ok(isButton.some((violation) => violation.rule === 'button-rule-specificity'), ':is(button) com (0,1,1) não passa o mínimo');
  const isVar = await probeRules('.mod-probe :is(button) { background:var(--mj-button-bg,red) }');
  assert.ok(!isVar.includes('button-rule-reads-var'), ':is(button) lendo a variável é aceito para reads-var');

  /* `:where()` vale ZERO: nunca soma especificidade (Selectors 4). */
  const whereSpec = await probeRules('.mod-probe :where(button, #x) { background:var(--mj-button-bg,red) }');
  assert.ok(whereSpec.filter((rule) => rule === 'button-rule-specificity').length === 1, ':where(...) conta zero na especificidade e (0,1,0) falha o mínimo');

  /* `:is()`/`:not()`/`:has()` valem o argumento MAIS ESPECÍFICO. */
  const isMostSpecific = await probeRules('.mod-probe :is(#a, .b.c) { background:var(--mj-button-bg,red) }');
  assert.deepEqual(isMostSpecific.filter((rule) => rule === 'button-rule-specificity'), [], ':is(#a,.b.c) conta (1,3,0) e passa o mínimo');
  const notMostSpecific = await probeRules('.mod-probe :not(#x) button { background:var(--mj-button-bg,red) }');
  assert.deepEqual(notMostSpecific.filter((rule) => rule === 'button-rule-specificity'), [], ':not(#x) conta o id e (1,2,1) passa o mínimo');
  const hasMostSpecific = await probeRules('.mod-probe :has(> .mod-probe__letter) { border-radius:var(--mj-button-radius,0) }');
  assert.ok(hasMostSpecific.includes('button-rule-reads-var') === false, ':has() com alvo classe-chave é classificado');
  /* Segunda revisão: o `:has()` precisa ser RECONHECIDO (valor fixo acusa). */
  const hasFixed = await probeRules('.mod-probe :has(> .mod-probe__letter) { border-radius:12px }');
  assert.ok(hasFixed.includes('button-rule-reads-var'), ':has() com alvo classe-chave e raio fixo é acusado');

  /* Segunda revisão: raio e letra fixos no hover/ativo, atalho `border` no
   * ativo e atalho `font` são acusados; `font: inherit` passa. */
  for (const [label, rule] of [
    ['raio fixo no hover', '.mod-probe .mod-probe__btn:hover { border-radius:0 }'],
    ['tamanho fixo no hover', '.mod-probe .mod-probe__btn:hover { font-size:18px }'],
    ['peso fixo no ativo', '.mod-probe .mod-probe__btn[aria-pressed="true"] { font-weight:700 }'],
    ['caixa fixa no ativo', '.mod-probe .mod-probe__btn[aria-pressed="true"] { text-transform:uppercase }'],
    ['atalho border fixo no hover', '.mod-probe .mod-probe__btn:hover { border:1px solid #000 }'],
    ['atalho border fixo no ativo', '.mod-probe .mod-probe__btn[aria-pressed="true"] { border:1px solid #000 }'],
    ['atalho font fixo', '.mod-probe .mod-probe__btn { font:700 16px serif }']
  ]) {
    const found = await probeRules(rule);
    assert.ok(found.includes('button-rule-reads-var'), `${label} é acusado`);
  }
  for (const [label, rule] of [
    ['font: inherit', '.mod-probe .mod-probe__btn { font:inherit }'],
    ['raio pela variável no hover', '.mod-probe .mod-probe__btn:hover { border-radius:var(--mj-button-radius,4px) }'],
    ['borda do ativo por active-bg', '.mod-probe .mod-probe__btn[aria-pressed="true"] { border-color:var(--mj-button-active-bg,#000) }']
  ]) {
    const found = await probeRules(rule);
    assert.ok(!found.includes('button-rule-reads-var'), `${label} passa`);
  }

  /* Alvo dentro de `:not()` não é botão: o estado/elemento negado não vale
   * para o alvo (`.probe__letter` continua o alvo, `:not(button)` nega
   * button). A classificação tem de olhar o composto de FORA também. */
  const notSubject = await probeRules('.mod-probe .mod-probe__letter:not(:disabled) { background:var(--mj-button-bg,red) }');
  assert.deepEqual(notSubject, [], 'alvo é a classe-chave; :not(:disabled) nega o disabled, não o alvo');

  /* ---- Prefixo de raiz: primeiro composto com a classe raiz do módulo. ---- */
  const noRoot = await probe('#fora button { background:var(--mj-button-bg,red) }');
  assert.ok(noRoot.some((violation) => violation.rule === 'button-rule-root-prefix'), '#fora button sem a raiz do módulo é acusado');
  const withRoot = await probeRules('.mod-probe .mod-probe__toggle { background:var(--mj-button-bg,red) }');
  assert.deepEqual(withRoot, [], 'regra prefixada pela raiz é aceita');

  /* CAMAP: a classe raiz vem sem o mod_ inicial (mod_camap_v3_hero →
   * .camap-v3-hero) — o verificador aceita as duas formas. */
  const camapRoot = await probeRules('.camap-v3-hero .camap-v3-hero__toggle { background:var(--mj-button-bg,red) }', 'mod_camap_v3_hero');
  assert.deepEqual(camapRoot, [], 'raiz .camap-v3-hero do pacote CAMAP é aceita para mod_camap_v3_hero');
  const camapNoRoot = await probeRules('.generic .camap-v3-hero__toggle { background:var(--mj-button-bg,red) }', 'mod_camap_v3_hero');
  assert.ok(camapNoRoot.includes('button-rule-root-prefix'), 'sem a raiz .camap-v3-* o prefixo falta e é acusado');

  /* Raiz MODIFICADA no primeiro composto continua prefixada
   * (`.raiz--variante .raiz__button`). */
  const rootModifier = await probeRules('.mod-probe--compact .mod-probe__button { background:var(--mj-button-bg,red) }');
  assert.deepEqual(rootModifier, [], 'raiz com modificador (.raiz--compact) continua prefixo válido');
  console.log('ok - verificador: :is/:where/:not/:has classificados com a especificidade do CSS; prefixo de raiz exigido e raiz CAMAP aceita');

  /* ---- Regressão do cenário concreto da revisão: container não é botão. ---- */
  const container = await probeRules('.mod-probe .mod-probe__grid--buttons { display:grid; grid-template-columns:repeat(2,1fr); }');
  assert.deepEqual(container, [], 'container .grid--buttons (palavra no plural) não é regra de botão');
  const rootRule = await probeRules('.mod-probe { display:flex; font-size:16px; font-weight:700; text-transform:uppercase; }');
  assert.deepEqual(rootRule, [], 'a própria raiz (.mod-probe) não é regra de botão, mesmo declarando tipografia');

  /* ---- Auditoria real: as regras do exemplos-spfx passam no verificador. ---- */
  const { readFileSync } = await import('node:fs');
  const { violations } = await checkModuleStandard({
    manifestXml: '<?xml version="1.0"?><extension type="module"><name>Glossário</name><version>1.0.0</version><files><filename module="mod_mj_glossary">module.js</filename></files></extension>',
    cssFiles: [{ name: 'glossary.css', text: readFileSync(join(process.cwd(), 'src', 'media', 'mod_glossary', 'css', 'glossary.css'), 'utf8') }]
  });
  assert.deepEqual(violations, [], 'glossário (violacao real corrigida no hover da letra) passa limpo');
  console.log('ok - verificador: sondas sintéticas provam as regras das seções 4 e 5 (bloqueante 1 e importante 1 da revisão)');
}

if (process.argv[1] && pathToFileURL(process.argv[1] ?? '').href === import.meta.url) {
  runPadraoModulosVerificadorTests().catch((error) => { console.error(error); process.exitCode = 1; });
}
