/*
 * Verificador do padrão de módulos (docs/PADRAO-MODULOS.md, seções 3, 5 e 6).
 *
 * Uso por linha de comando:
 *   node scripts/padrao-modulos-check.mjs <pasta-do-modulo-ou-pacote>
 *
 *   A pasta é a raiz de um módulo no layout do pacote Joomla:
 *   - módulo solto (extensions/exemplos-spfx/modules/<mod>): `<mod>/<mod>.xml`
 *     e o CSS declarado em `<media>` resolvido a partir de `media/`;
 *   - pacote XML (CAMAP-V3): aceita tanto a raiz do pacote (com `modules/` e
 *     `media/`) quanto a subpasta `modules/<mod>`.
 *
 *   Saída: "ok" quando não há violação; caso contrário, uma linha por
 *   violação (`<mod> <regra>: <mensagem>`) e código de saída 1.
 *
 * Uso como função:
 *   await checkModuleStandard({ manifestXml, cssFiles: [{ name, text }] })
 *   => { violations: [{ rule, message }] }
 *
 * Regras auditadas (docs/PADRAO-MODULOS.md):
 *   1. `module-prefix` (seção 3): nenhum parâmetro próprio começa com
 *      `module` — prefixo reservado ao núcleo;
 *   2. `param-duplicado` (seção 3): parâmetro próprio que duplica a aba
 *      Avançado:
 *      - margem externa: nome `margin*` com rótulo fora do padrão
 *        "Espaço interno …" (espaço interno do próprio bloco é permitido);
 *      - alinhamento/largura na posição: rótulo contendo "na posição";
 *      - cor, letra ou borda de botão (tabela da seção 4): nomes como
 *        `buttonBg`, `buttonBackground*`, `buttonColor`, `buttonText*`,
 *        `buttonBorder*`, `buttonRadius`, `buttonFontSize`,
 *        `buttonFontWeight`, `letterBg`, `letterColor`, incluindo variantes
 *        com hover/ativo no próprio nome (buttonBgHover, …);
 *   3. `css-declares-var` (seção 5, regra 3): o CSS do módulo nunca declara
 *      variável CSS — nenhuma declaração cuja propriedade comece com `--`;
 *      ler `var(--…)` é permitido;
 *   4. `button-rule-specificity` / `button-rule-root-prefix` /
 *      `button-rule-reads-var` (seção 5, regras 1 e 4): toda regra que
 *      estiliza `button`, `[role=button]` ou `a`/`summary` com classe
 *      contendo `btn`, `button`, `toggle` ou `letter` — o alvo também é
 *      classificado dentro de `:is()`, `:where()`, `:not()` e `:has()`:
 *      - especificidade de pelo menos (0,2,0) para vencer
 *        `.camap-v3-template button`; `:where()` vale zero e
 *        `:is()`/`:not()`/`:has()` valem o argumento mais específico;
 *      - prefixada pela classe raiz do módulo no primeiro composto
 *        (mod_mj_glossary → .mod-mj-glossary; quando o CSS mostra a forma
 *        sem o `mod_` inicial, vale ela, ex.: .camap-v3-hero);
 *      - toda declaração das propriedades de botão lê a variável
 *        correspondente do grupo "Botões", com reserva:
 *        `background`/`background-color` e `color` → `--mj-button-bg`
 *        e `--mj-button-color` (no `:hover`/`:focus*`,
 *        `--mj-button-hover-*`; no ativo, `--mj-button-active-*`);
 *        `border-color` e a cor dentro de `border`/`border-*` →
 *        `--mj-button-border-color` (no `:hover` também
 *        `--mj-button-hover-color`; no ativo também `--mj-button-active-*`);
 *        `border-radius` e longhands → `--mj-button-radius`; `font-size`,
 *        `font-weight` e `text-transform` → `--mj-button-font-size`,
 *        `--mj-button-font-weight` e `--mj-button-text-transform`.
 *
 * EXCEÇÕES que continuam valendo (seção 5, registro no topo):
 *   - `border:0` e `border:none` não exigem variável;
 *   - `background` ou `background-color` `transparent`/`none` também não;
 *   - regra cujo alvo é `:disabled` sai do grupo "Botões": o grupo não tem
 *     cor de desabilitado, então a regra própria de visual continua valendo
 *     (ex.: a letra desabilitada do glossário).
 *
 * Lista de nomes e rótulos proibidos em parâmetros próprios (regra 2): os
 * prefixos acima aplicados ao nome em minúsculas, o rótulo "Margem …" em
 * parâmetros `margin*` que não é "Espaço interno …" e qualquer rótulo com
 * "na posição" para alinhamento/largura.
 *
 * O parser CSS é o css-tree da closure aprovada `tmp/step2/camap-source`
 * (a mesma do empacotador, scripts/prepare-xml-module-group.js). Se ela
 * faltar, o verificador recusa com mensagem clara em vez de adivinhar CSS
 * com regex.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const PROJECT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CLOSURE_ROOT = join(PROJECT, 'tmp', 'step2', 'camap-source');
const CSS_TREE_ENTRY = join(CLOSURE_ROOT, 'node_modules', 'css-tree', 'cjs', 'index.cjs');

function loadCssTree() {
  if (!existsSync(CSS_TREE_ENTRY)) {
    throw new Error([
      'padrao-modulos-check: parser CSS (css-tree) ausente.',
      `Esperado: ${CSS_TREE_ENTRY}`,
      'Instale a closure offline aprovada em tmp/step2/camap-source (docs/INSTALACAO.md, opção --deps).'
    ].join(' '));
  }
  const requireClosure = createRequire(join(CLOSURE_ROOT, 'package.json'));
  return requireClosure(CSS_TREE_ENTRY);
}

let manifestParserPromise;
function loadManifestParser() {
  manifestParserPromise ??= import(pathToFileURL(join(PROJECT, 'src', 'libraries', 'minijoomla', 'application', 'joomla-manifest.js')).href)
    .then(({ parseJoomlaManifest }) => {
      if (typeof parseJoomlaManifest !== 'function') throw new Error('padrao-modulos-check: parseJoomlaManifest não é função (joomla-manifest.js mudou?).');
      return parseJoomlaManifest;
    });
  return manifestParserPromise;
}

/* ---------------- regras 1 e 2: parâmetros próprios do manifesto ---------------- */

const BUTTON_PARAM_PREFIXES = [
  'buttonbg', 'buttonbackground', 'buttoncolor', 'buttontext', 'buttonborder',
  'buttonradius', 'buttonsize', 'buttonfontsize', 'buttonfontweight',
  'buttonletter', 'buttoncase', 'buttonhover', 'buttonactive',
  'letterbg', 'lettercolor', 'lettersize', 'lettercase',
  /* Raio da borda do botão com nome próprio genérico (o mesmo papel de
   * `moduleButtonRadius`; exceções sancionadas entram na lista do teste). */
  'borderradius'
];

/* Rótulos de alinhamento/largura "na posição" toleram acentuação (posição/posicao):
 * o verificador trabalha com o rótulo como gravado no XML do módulo. */
const POSITION_LABEL = /na posi(c|\u00e7)(a|\u00e3)o/i;
const ESPACO_INTERNO_LABEL = /^Espa(c|\u00e7)o interno\b/i;

function paramViolations(params) {
  const violations = [];
  for (const param of params ?? []) {
    const name = typeof param === 'string' ? param : param?.name;
    if (typeof name !== 'string' || !name) continue;
    const label = typeof param === 'string' ? name : String(param?.label ?? name);
    if (/^module/.test(name)) {
      violations.push({ rule: 'module-prefix', message: `parâmetro "${name}" começa com "module" (prefixo reservado ao núcleo)` });
    }
    const lower = name.toLowerCase();
    if (BUTTON_PARAM_PREFIXES.some((prefix) => lower.startsWith(prefix))) {
      violations.push({ rule: 'param-duplicado', message: `parâmetro "${name}" ("${label}") duplica cor, letra ou borda de botão da aba Avançado` });
    }
    if (/^margin/i.test(name) && !ESPACO_INTERNO_LABEL.test(label)) {
      violations.push({
        rule: 'param-duplicado',
        message: `parâmetro "${name}" ("${label}") duplica margem externa da aba Avançado — só "Espaço interno … (px)" é permitido`
      });
    }
    if (POSITION_LABEL.test(label)) {
      violations.push({
        rule: 'param-duplicado',
        message: `parâmetro "${name}" ("${label}") duplica alinhamento/largura na posição da aba Avançado`
      });
    }
  }
  return violations;
}

/* ---------------- regras 3 e 4: CSS ---------------- */

/*
 * Regra 4: "toda regra que estiliza `button`, `[role=button]`, ou `a`/`summary`
 * com classe contendo `btn`, `button`, `toggle` ou `letter`". O elemento
 * estilizado por um seletor é o último COMPOSTO (nodes entre combinadores):
 * é nele que o TypeSelector `button`/`a`/`summary`, o atributo `[role=button]`
 * ou a classe com a palavra-chave precisa aparecer — inclusive quando o
 * alvo vem embrulhado em `:is()`, `:where()`, `:not()` ou `:has()`
 * (seção 5: `:where()` vale zero e `:is()`/`:not()`/`:has()` valem o
 * argumento mais específico).
 * Seletores de CONTAINER
 * cujo nome apenas contém "button" (ex.: a raiz `.mod-mj-enhanced-button`,
 * a grade `.grid--buttons`, a faixa `.mod-mj-glossary__letters`) não são regra
 * de botão: o elemento alvo não é botão e o composto não traz a classe-chave.
 * Palavra-chave de botão como SEGMENTO do nome da classe no alvo
 * (`__letter`, `__zoom-btn`, `__button`, `__toggle`): o limite por
 * não-letra-não-dígito existe para não confundir o CONTAINER
 * (`.mod-mj-glossary__letters`, `.grid--buttons`) com o botão.
 */
const BUTTON_CLASS_KEYWORDS = /(?:^|[^a-z0-9])(?:btn|button|toggle|letter)(?![a-z0-9])/i;
const PSEUDO_FUNCTIONS = new Set(['is', 'where', 'not', 'has']);
const HOVER_PSEUDO = /^(hover|focus|focus-visible|focus-within)$/i;
/* Estado ativo (seção 5, regra 2): `aria-pressed="true"`, `aria-current`
 * (qualquer valor), `aria-selected="true"` ou classe de ativo do módulo. */
const ACTIVE_ATTRIBUTE = /^aria-(pressed|selected)$/i;
const ACTIVE_CLASS_KEYWORDS = /(?:active|current|selected)/i;
const BACKGROUND_PROPERTIES = new Set(['background', 'background-color']);
const BORDER_COLOR_PROPERTIES = new Set([
  'border-color', 'border-top-color', 'border-right-color',
  'border-bottom-color', 'border-left-color',
  /* Lógicas (quarta revisão). */
  'border-block-color', 'border-inline-color',
  'border-block-start-color', 'border-block-end-color',
  'border-inline-start-color', 'border-inline-end-color'
]);
const BORDER_RADIUS_PROPERTIES = new Set([
  'border-radius', 'border-top-left-radius', 'border-top-right-radius',
  'border-bottom-right-radius', 'border-bottom-left-radius',
  'border-start-start-radius', 'border-start-end-radius',
  'border-end-start-radius', 'border-end-end-radius'
]);
const BORDER_SHORTHAND_PROPERTIES = new Set(['border', 'border-top', 'border-right', 'border-bottom', 'border-left',
  'border-block', 'border-inline', 'border-block-start', 'border-block-end', 'border-inline-start', 'border-inline-end']);
const FONT_PROPERTIES = new Set(['font-size', 'font-weight', 'text-transform']);
const BORDER_NONE_VALUE = /^\s*(?:0|none)\s*$/i;
const TRANSPARENT_VALUE = /^\s*(?:transparent|none)\s*$/i;
const readsButtonVar = (valueText) => /var\(\s*--mj-button-/.test(valueText);

/*
 * Propriedade de botão → variável do grupo "Botões" (tabela da seção 4).
 * No hover vale a variável de hover; no ativo, a de ativo. A cor da borda
 * acompanha o mesmo estado do texto (o grupo não tem variável própria de
 * borda para hover/ativo: os módulos usam `--mj-button-hover-color` na
 * borda do hover e `--mj-button-active-*` na borda do ativo, como as
 * regras próprias do exemplos-spfx que chegaram na fase 2).
 */
function buttonVarFor(property, { hover = false, active = false } = {}) {
  /* Devolve a lista de variáveis aceitas (qualquer uma serve) ou null.
   * Raio e letra não têm variável por estado: valem as mesmas do repouso
   * também no hover e no ativo (segunda revisão, 12/12/2026). Borda por
   * estado: regra 1a de docs/PADRAO-MODULOS.md. `font` abreviado só passa
   * com palavra-chave global (inherit/initial/unset/revert) ou lendo as
   * variáveis de letra; valor fixo sobrescreveria tamanho e peso. */
  const isBorderColor = BORDER_COLOR_PROPERTIES.has(property) || BORDER_SHORTHAND_PROPERTIES.has(property);
  if (BORDER_RADIUS_PROPERTIES.has(property)) return ['--mj-button-radius'];
  if (property === 'font-size') return ['--mj-button-font-size'];
  if (property === 'font-weight') return ['--mj-button-font-weight'];
  if (property === 'text-transform') return ['--mj-button-text-transform'];
  if (property === 'font') return ['--mj-button-font-size', '--mj-button-font-weight'];
  if (hover) {
    if (BACKGROUND_PROPERTIES.has(property)) return ['--mj-button-hover-bg'];
    if (property === 'color') return ['--mj-button-hover-color'];
    if (isBorderColor) return ['--mj-button-hover-color'];
    return null;
  }
  if (active) {
    if (BACKGROUND_PROPERTIES.has(property)) return ['--mj-button-active-bg'];
    if (property === 'color') return ['--mj-button-active-color'];
    if (isBorderColor) return ['--mj-button-active-bg', '--mj-button-active-color'];
    return null;
  }
  if (BACKGROUND_PROPERTIES.has(property)) return ['--mj-button-bg'];
  if (property === 'color') return ['--mj-button-color'];
  if (isBorderColor) return ['--mj-button-border-color'];
  return null;
}


/* Divide os nós do complex selector em compostos, separando pelos combinadores. */
function compoundsOf(complex) {
  const compounds = [[]];
  for (const node of complex.children) {
    if (node.type === 'Combinator') compounds.push([]);
    else compounds[compounds.length - 1].push(node);
  }
  return compounds;
}

/*
 * Especificidade de seletor CSS: `:where()` vale zero;
 * `:is()`/`:not()`/`:has()` valem o argumento mais específico (Selectors 4).
 * O walker do css-tree desceria nos argumentos das funções seletoras —
 * por isso o argumento é contado aqui, uma única vez, e a subárvore é
 * pulada com `this.skip()`.
 */
function specificityOf(selector, css) {
  let ids = 0;
  let classes = 0;
  let elements = 0;
  css.walk(selector, {
    enter: function walkSpecificity(node) {
      if (node.type === 'IdSelector') ids += 1;
      else if (node.type === 'ClassSelector' || node.type === 'AttributeSelector') classes += 1;
      else if (node.type === 'TypeSelector') elements += 1;
      else if (node.type === 'PseudoClassSelector' && PSEUDO_FUNCTIONS.has(node.name.toLowerCase()) && node.children) {
        const name = node.name.toLowerCase();
        if (name !== 'where') {
          let bestIds = 0;
          let bestClasses = 0;
          let bestElements = 0;
          for (const selectorList of node.children) {
            for (const nested of [...selectorList.children]) {
              const { ids: candidateIds, classes: candidateClasses, elements: candidateElements } = specificityOf(nested, css);
              if (candidateIds > bestIds
                || (candidateIds === bestIds && candidateClasses > bestClasses)
                || (candidateIds === bestIds && candidateClasses === bestClasses && candidateElements > bestElements)) {
                bestIds = candidateIds;
                bestClasses = candidateClasses;
                bestElements = candidateElements;
              }
            }
          }
          ids += bestIds;
          classes += bestClasses;
          elements += bestElements;
        }
        return css.walk.skip;
      }
    }
  });
  return { ids, classes, elements };
}

/*
 * Classifica o alvo no composto: botão (TypeSelector `button`,
 * `[role=button]`), classe-chave, estado (`:hover` e família, ativo) e
 * `:disabled`. A CLASSE RAIZ do módulo não é classe-chave (a raiz é o
 * container do módulo, não um botão). Funções seletoras propagam o ALVO
 * do argumento (`:is(button)` estiliza botão); o `:not()` NÃO propaga
 * estado (o estado negado não vale para o alvo — um botão "que não está
 * em hover" é o estado base).
 */
function classifyCompound(compound, css, element, rootClasses) {
  let typeButton = false;
  let anchor = false;
  let keywordClass = false;
  let hover = false;
  let active = false;
  let disabled = false;
  for (const node of compound) {
    if (node.type === 'TypeSelector') {
      const name = node.name.toLowerCase();
      if (name === 'button') typeButton = true;
      if (name === 'a' || name === 'summary') anchor = true;
    }
    else if (node.type === 'AttributeSelector') {
      const name = String(node.name?.name ?? '').toLowerCase();
      const value = String(node.value?.value ?? node.value ?? '').trim();
      if (name === 'role' && value.toLowerCase() === 'button') typeButton = true;
      else if (name === 'disabled') disabled = true;
      else if (ACTIVE_ATTRIBUTE.test(name) && /^true$/i.test(value)) active = true;
      else if (name === 'aria-current' && value) active = true;
    }
    else if (node.type === 'ClassSelector') {
      /* A palavra-chave vale no nome do ELEMENTO (`.probe__button`) — não na
       * raiz que entra no nome da classe do descendente
       * (`.mod-mj-enhanced-button__icon`): o segmento "button" aí vem do
       * nome do módulo, e o elemento é o ícone, não o botão. */
      const className = node.name.toLowerCase();
      const elementRoot = [...rootClasses].find((root) => className.startsWith(`${root}__`) || className.startsWith(`${root}--`)) ?? null;
      const elementPart = elementRoot ? className.slice(elementRoot.length) : className;
      if (BUTTON_CLASS_KEYWORDS.test(elementPart) && !rootClasses.has(className)) keywordClass = true;
      if (ACTIVE_CLASS_KEYWORDS.test(elementPart) && !rootClasses.has(className)) active = true;
    }
    else if (node.type === 'PseudoClassSelector') {
      const name = node.name.toLowerCase();
      if (HOVER_PSEUDO.test(name)) hover = true;
      else if (name === 'disabled') disabled = true;
      else if (name !== 'not' && PSEUDO_FUNCTIONS.has(name) && node.children) {
        for (const selectorList of node.children) {
          /* `node.children` de `:is()`/`:where()`/`:has()` é uma lista de
           * nós SelectorList (um por argumento); cada SelectorList traz
           * os compostos do argumento como nós Selector. */
          const compoundNodes = [];
          for (const selector of selectorList.children) {
            for (const simple of selector.children) compoundNodes.push(simple);
          }
          const classified = classifyCompound(compoundNodes, css, element, rootClasses);
          if (name === 'has') {
            typeButton ||= classified.typeButton;
            keywordClass ||= classified.keywordClass;
          } else {
            typeButton ||= classified.typeButton;
            anchor ||= classified.anchor;
            keywordClass ||= classified.keywordClass;
            hover ||= classified.hover;
            active ||= classified.active;
            disabled ||= classified.disabled;
          }
        }
      }
    }
  }
  return { typeButton, anchor, keywordClass, hover, active, disabled };
}

/*
 * O último composto é o elemento que a regra estila. Devolve a classificação
 * quando a regra é de botão; `null` caso contrário. Regra cujo alvo é
 * `:disabled` NÃO é regra do grupo "Botões" (o grupo não tem variável de
 * desabilitado; a regra própria de visual continua valendo).
 */
function stylesButtonLike(selector, css, element) {
  const rootClasses = rootClassesOf(element);
  const compounds = compoundsOf(selector);
  const subject = compounds[compounds.length - 1] ?? [];
  /* Compound vazio (seletor só de combinadores) não estiliza botão. */
  if (!subject.length) return null;
  const classified = classifyCompound(subject, css, element, rootClasses);
  const isButton = classified.typeButton || classified.keywordClass;
  if (!isButton || classified.disabled) return null;
  return classified;
}
/*
 * Prefixo de raiz (seção 5, regra 4): o primeiro composto precisa conter a
 * classe raiz do módulo, a do elemento com `data-mj-module`. Convenção do
 * padrão: `mod_mj_glossary` → `.mod-mj-glossary`; pacotes CAMAP usam a
 * forma sem o `mod_` inicial (`mod_camap_v3_hero` → `.camap-v3-hero`), e
 * as duas formas são aceitas — a estrutura `mod_c_a_m_p...` não existe no
 * MINIJOOMLA, então os dois candidatos não se confundem.
 */
function rootClassesOf(element) {
  const dashed = element.replace(/_/g, '-');
  const names = new Set([dashed]);
  if (element.startsWith('mod_')) names.add(dashed.replace(/^mod-/, ''));
  return names;
}

function rootPrefixMissing(selector, element) {
  const compounds = compoundsOf(selector);
  const first = compounds[0] ?? [];
  const candidates = rootClassesOf(element);
  /* A raiz pode vir MODIFICADA no primeiro composto (`.raiz--icone`) ou com
   * a raiz de outro elemento do módulo (`.raiz__submodule`): continua
   * prefixado pela raiz do módulo. */
  return !first.some((node) => node.type === 'ClassSelector'
    && [...candidates].some((root) => node.name.toLowerCase() === root || node.name.toLowerCase().startsWith(`${root}--`) || node.name.toLowerCase().startsWith(`${root}__`)));
}

/* Modo `template` (segunda revisão, 12/12/2026): auditoria de folha de
 * TEMPLATE, não de módulo. Três exceções documentadas:
 *   (a) o template declara as próprias variáveis (`--cassiopeia-*` etc.):
 *       a proibição de declarar vale para CSS de módulo;
 *   (b) regras dentro de `@media (forced-colors…)` ou `@media print` usam
 *       cores de sistema/impressão por acessibilidade e ficam de fora;
 *   (c) variantes SEMÂNTICAS escolhidas pelo autor no HTML
 *       (`.btn-secondary|success|info|warning|danger|light|dark|link`)
 *       mantêm a cor do significado e não seguem o grupo Botões. */
const SEMANTIC_VARIANT = /\.btn-(?:secondary|success|info|warning|danger|light|dark|link)\b/;
const EXEMPT_MEDIA = /forced-colors|print/i;
function cssViolations(cssFiles, css, element, { kind = 'module' } = {}) {
  const violations = [];
  for (const { name, text } of cssFiles ?? []) {
    const label = name ?? '(css)';
    let ast;
    try {
      ast = css.parse(text, { positions: true, onParseError(error) { throw error; } });
    } catch (error) {
      violations.push({ rule: 'css-parse', message: `${label}: CSS inválido (${error.message})` });
      continue;
    }
    css.walk(ast, {
      enter: function (node) {
        if (kind === 'template' && this.atrule && this.atrule.name === 'media' && EXEMPT_MEDIA.test(css.generate(this.atrule.prelude ?? { type: 'Raw', value: '' }))) return;
        if (kind !== 'template' && node.type === 'Declaration' && typeof node.property === 'string' && node.property.startsWith('--')) {
          violations.push({
            rule: 'css-declares-var',
            message: `${label}:${node.loc?.start?.line ?? 0} declara a variável "${node.property}" — CSS de módulo só lê, nunca declara`
          });
        }
        if (node.type !== 'Rule') return;
        const line = node.loc?.start?.line ?? 0;
        for (const selector of node.prelude.children) {
          /* Variante semântica (modo template): só as CORES ficam isentas; raio e
           * letra continuam exigindo as variáveis (terceira revisão). */
          /* Só o elemento-ALVO (último composto) conta: classe semântica num
           * ancestral não isenta o botão (quarta revisão). */
          const subjectText = (compoundsOf(selector).at(-1) ?? []).map((part) => css.generate(part)).join('');
          const semanticVariant = kind === 'template' && SEMANTIC_VARIANT.test(subjectText);
          const classified = stylesButtonLike(selector, css, element);
          if (!classified) continue;
          const selectorText = css.generate(selector).replace(/\s+/g, ' ');
          const { ids, classes, elements } = specificityOf(selector, css);
          if (!(ids > 0 || classes >= 2)) {
            violations.push({
              rule: 'button-rule-specificity',
              message: `${label}:${line} seletor "${selectorText}" estiliza botão com especificidade (${ids},${classes},${elements}); o mínimo é (0,2,0)`
            });
          }
          if (rootPrefixMissing(selector, element)) {
            violations.push({
              rule: 'button-rule-root-prefix',
              message: `${label}:${line} seletor "${selectorText}" não vem prefixado pela classe raiz do módulo (.${[...rootClassesOf(element)].join(' /.')})`
            });
          }
          for (const declaration of node.block.children) {
            if (declaration.type !== 'Declaration') continue;
            const property = declaration.property.toLowerCase();
            const valueText = css.generate(declaration.value).trim();
            const state = { hover: classified.hover, active: classified.active };
            const expectedVars = buttonVarFor(property, state);
            const expectedVar = expectedVars ? expectedVars.join(' ou ') : null;
            /* Só as propriedades da tabela da seção 4 têm variável exigida. */
            if (!expectedVar) continue;
            /* Exceções (registradas no topo do arquivo): `border:0`/`border:none`
             * e fundo `transparent`/`none` não leem variável. */
            if (BORDER_SHORTHAND_PROPERTIES.has(property) && BORDER_NONE_VALUE.test(valueText)) continue;
            if (BACKGROUND_PROPERTIES.has(property) && TRANSPARENT_VALUE.test(valueText)) continue;
            if (semanticVariant && (property === 'color' || BACKGROUND_PROPERTIES.has(property) || BORDER_COLOR_PROPERTIES.has(property) || BORDER_SHORTHAND_PROPERTIES.has(property))) continue;
            if (property === 'font' && /^\s*(?:inherit|initial|unset|revert)\s*$/i.test(valueText)) continue;
            const declarationLine = declaration.loc?.start?.line ?? line;
            const readsVar = readsButtonVar(valueText);
            /* `font` abreviado precisa ler TAMANHO e PESO (terceira revisão): uma só
             * variável deixaria a outra parte fixa. Demais propriedades: qualquer uma. */
            /* Nome COMPLETO da variável: `--mj-button-bg-extra` não vale como
             * `--mj-button-bg` (quarta revisão). */
            const readsExpected = expectedVars[property === 'font' ? 'every' : 'some']((name) => new RegExp(`var\\(\\s*${name.replace(/[-]/g, '\\-')}\\s*[,)]`).test(valueText));
            if (!readsVar || !readsExpected) {
              violations.push({
                rule: 'button-rule-reads-var',
                message: `${label}:${declarationLine} "${selectorText}" declara ${property} sem ler var(${expectedVar}, …): ${valueText}`
              });
            }
          }
        }
      }
    });
  }
  return violations;
}

/* ---------------- entrada pública ---------------- */

/* Elemento `mod_*` declarado no manifesto, para o manifestPath exigido pelo parser. */
function manifestElement(manifestXml) {
  const entry = /<filename\s+module="(mod_[a-z0-9_]+)"/.exec(manifestXml);
  if (entry) return entry[1];
  const media = /<media\s+destination="(mod_[a-z0-9_]+)"/.exec(manifestXml);
  return media ? media[1] : 'mod_padrao';
}

export async function checkModuleStandard({ manifestXml, cssFiles = [], kind = 'module' } = {}) {
  if (typeof manifestXml !== 'string' || !manifestXml.trim()) {
    throw new Error('checkModuleStandard: manifestXml é obrigatório (texto do manifesto XML do módulo).');
  }
  const parseJoomlaManifest = await loadManifestParser();
  const element = manifestElement(manifestXml);
  const manifest = parseJoomlaManifest(manifestXml, {
    baseUrl: '/padrao/',
    manifestPath: `modules/${element}/${element}.xml`
  });
  const css = loadCssTree();
  const violations = [...paramViolations(manifest.params), ...cssViolations(cssFiles, css, element, { kind })];
  return { violations };
}

/* ---------------- uso por linha de comando ---------------- */

/* Localiza a raiz do módulo: pacote completo (modules/ + media/) ou módulo solto. */
export function locateModulePackage(target) {
  const root = resolve(target);
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    throw new Error(`padrao-modulos-check: pasta não encontrada: ${root}`);
  }
  const modulesDir = join(root, 'modules');
  if (existsSync(modulesDir) && statSync(modulesDir).isDirectory()) {
    for (const entry of readdirSync(modulesDir)) {
      const nested = join(modulesDir, entry);
      if (statSync(nested).isDirectory() && existsSync(join(nested, `${entry}.xml`))) {
        return { name: entry, dir: nested, manifestPath: join(nested, `${entry}.xml`), mediaRoot: join(root, 'media') };
      }
    }
  }
  const manifestName = readdirSync(root).find((entry) => /^mod_[a-z0-9_]+\.xml$/.test(entry));
  if (!manifestName) {
    throw new Error(`padrao-modulos-check: nenhum manifesto modules/<mod>/<mod>.xml ou <mod>/<mod>.xml em ${root}`);
  }
  return {
    name: manifestName.replace(/\.xml$/, ''),
    dir: root,
    manifestPath: join(root, manifestName),
    mediaRoot: join(root, 'media')
  };
}

/* Lê os CSS declarados em <media> a partir da raiz informada. */
export function locateCssFiles(manifestXml, { dir, mediaRoot }) {
  const cssFiles = [];
  const mediaMatch = /<media\s+destination="([^"]+)"[^>]*>([\s\S]*?)<\/media>/.exec(manifestXml);
  if (!mediaMatch) return cssFiles;
  const destination = mediaMatch[1];
  for (const fileMatch of mediaMatch[2].matchAll(/<filename>([^<]+)<\/filename>/g)) {
    const relative = fileMatch[1].trim();
    if (!relative.endsWith('.css')) continue;
    const candidates = [
      join(mediaRoot, destination, relative),
      join(dir, 'media', destination, relative),
      join(dir, '..', 'media', destination, relative),
      join(dir, '..', '..', 'media', destination, relative)
    ];
    const found = candidates.find((candidate) => existsSync(candidate));
    if (!found) {
      throw new Error(`padrao-modulos-check: CSS declarado no manifesto não encontrado: ${relative} (procurado em ${candidates.join('; ')})`);
    }
    cssFiles.push({ name: relative, text: readFileSync(found, 'utf8') });
  }
  return cssFiles;
}

/* Auditoria de uma pasta: devolve o nome do módulo e as violações encontradas. */
export async function checkModuleFolder(target) {
  const located = locateModulePackage(target);
  const manifestXml = readFileSync(located.manifestPath, 'utf8');
  const cssFiles = locateCssFiles(manifestXml, located);
  const { violations } = await checkModuleStandard({ manifestXml, cssFiles });
  return { name: located.name, violations };
}

async function main() {
  const [, , target] = process.argv;
  if (!target) {
    console.error('Uso: node scripts/padrao-modulos-check.mjs <pasta-do-modulo-ou-pacote>');
    process.exitCode = 1;
    return;
  }
  const { name, violations } = await checkModuleFolder(target);
  if (!violations.length) {
    console.log(`ok - ${name}`);
    return;
  }
  for (const violation of violations) console.log(`${name} ${violation.rule}: ${violation.message}`);
  process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
