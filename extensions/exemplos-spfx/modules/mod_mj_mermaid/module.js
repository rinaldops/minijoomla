/*
 * mod_mj_mermaid — desenha diagramas a partir de um texto Mermaid configurado.
 * Porta do exemplo SPFx `js-mermaid-diagram`: a biblioteca (npm `mermaid`)
 * vem empacotada como mídia do próprio pacote (build UMD, um arquivo), sem
 * CDN e sem bundler SPFx; o `bind` carrega o script uma única vez por página.
 */

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[character]));
}

/* URL da mídia do próprio pacote (mesma origem do módulo), sem CDN. */
export function mermaidScriptUrl(importMetaUrl) {
  return new URL('../../media/mod_mj_mermaid/js/mermaid.min.js', String(importMetaUrl)).href;
}

/* Largura do desenho, em porcentagem da largura do módulo (10–100). */
export function normalizeChartWidth(settings) {
  const number = Number.parseInt(String(settings?.chartWidth ?? '').trim(), 10);
  if (!Number.isFinite(number)) return 100;
  return Math.min(100, Math.max(10, number));
}

/* Zoom: limites 0,25× a 8×, sem biblioteca externa (funções puras testáveis). */
export const ZOOM_MIN = 0.25;
export const ZOOM_MAX = 8;
const ZOOM_STEP = 1.25;
const ZOOM_WHEEL_STEP = 1.1;

export function clampZoom(scale) {
  if (!Number.isFinite(Number(scale))) return 1;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, scale));
}

/* Botões/teclado: um passo por acionamento. */
export function zoomStepScale(scale, direction) {
  return clampZoom(direction >= 0 ? scale * ZOOM_STEP : scale / ZOOM_STEP);
}

/* Ctrl+roda: um passo por evento; deltaMode 1 (linhas) e 2 (página) normalizados. */
export function zoomWheelScale(scale, deltaY, deltaMode = 0) {
  const normalized = deltaMode === 1 ? deltaY * 32 : deltaMode === 2 ? deltaY * 100 : deltaY;
  if (!normalized) return clampZoom(scale);
  return clampZoom(normalized < 0 ? scale * ZOOM_WHEEL_STEP : scale / ZOOM_WHEEL_STEP);
}

/* Pan clampado (função pura, espaço de tela): com zoom, as bordas do desenho
 * não saem da viewport; conteúdo menor que a viewport fica centralizado; sem
 * zoom, devolve 0 (posição neutra). `pan` é o deslocamento aplicado no
 * transform; `base` é o canto do SVG sem transform, ambos locais à viewport. */
export function clampPanCoordinates({ scale, pan, content, viewport, base }) {
  const clampAxis = (value, baseOffset, contentSize, viewportSize) => {
    if (!(scale > 1)) return 0;
    const min = viewportSize - contentSize * scale - baseOffset;
    const max = -baseOffset;
    if (min > max) return (viewportSize - contentSize * scale) / 2 - baseOffset + 0;
    return Math.min(max, Math.max(min, value)) + 0;
  };
  return {
    x: clampAxis(pan?.x ?? 0, base?.left ?? 0, content?.width ?? 0, viewport?.width ?? 0),
    y: clampAxis(pan?.y ?? 0, base?.top ?? 0, content?.height ?? 0, viewport?.height ?? 0)
  };
}

/* Zoom (função pura): novo deslocamento de tela que mantém fixo, sob o ponto
 * `point` (coordenadas locais da viewport), o desenho que estava ali. Sem
 * `point`, centra a viewport. Model: base + pan + s·m. */
export function panForZoomAtPoint({ scale, pan, base, viewport, point, nextScale }) {
  const ratio = nextScale / scale;
  const axis = (value, baseOffset, pointValue, viewportSize) => {
    const center = pointValue ?? viewportSize / 2;
    return center - baseOffset - ratio * (center - baseOffset - value);
  };
  return {
    x: axis(pan?.x ?? 0, base?.left ?? 0, point?.x, viewport?.width ?? 0),
    y: axis(pan?.y ?? 0, base?.top ?? 0, point?.y, viewport?.height ?? 0)
  };
}

/* Cor por parâmetro type="color": o host valida #rrggbb; aqui só aceita esse
 * formato (qualquer outra coisa ⇒ '' ⇒ parâmetro ignorado, padrão do CSS). */
function safeColor(value) {
  const color = String(value ?? '').trim().toLowerCase();
  return /^#[0-9a-f]{6}$/.test(color) ? color : '';
}

/* Cores dos botões de zoom (+, −, Ajustar) por instância (lote 4): cada
 * custom property SÓ quando preenchida, inline na raiz
 * (`style="--mod-mermaid-…"`); vazio = visual atual. */
export function resolveZoomButtonTokens(settings = {}) {
  const tokens = [];
  const map = [
    ['buttonBackgroundColor', '--mod-mermaid-btn-bg'],
    ['buttonTextColor', '--mod-mermaid-btn-fg'],
    ['buttonHoverBackgroundColor', '--mod-mermaid-btn-hover-bg'],
    ['buttonHoverTextColor', '--mod-mermaid-btn-hover-fg']
  ];
  for (const [name, token] of map) {
    const color = safeColor(settings[name]);
    if (color) tokens.push(`${token}: ${color}`);
  }
  return tokens;
}

/* O render entrega o texto escapado num <pre> (visível sem JS), a barra de
 * zoom (quando habilitada, revelada pelo `bind` após desenhar) e um contêiner
 * vazio para o SVG com a largura escolhida. Texto vazio ⇒ '' (a seção sai da
 * composição). */
export function renderMermaid(context = {}) {
  const settings = context.settings ?? {};
  const text = String(settings.mermaidText ?? '').trim();
  if (!text) return '';
  const title = String(settings.title ?? '').trim();
  const width = normalizeChartWidth(settings);
  const zoomOff = settings.zoomControls === '0' || settings.zoomControls === false || settings.zoomControls === 0;
  const heading = title ? `<h2 class="mod-mj-mermaid__heading">${escapeHtml(title)}</h2>` : '';
  const zoomBar = zoomOff ? '' : '<div class="mod-mj-mermaid__zoom" data-mermaid-zoom hidden role="group" aria-label="Controles de zoom do diagrama"><button type="button" class="mod-mj-mermaid__zoom-btn" data-mermaid-zoom-in aria-label="Ampliar o diagrama">+</button><button type="button" class="mod-mj-mermaid__zoom-btn" data-mermaid-zoom-out aria-label="Reduzir o diagrama">−</button><button type="button" class="mod-mj-mermaid__zoom-btn" data-mermaid-zoom-fit aria-label="Restaurar o tamanho original do diagrama">Ajustar</button></div>';
  const tokens = resolveZoomButtonTokens(settings);
  const rootStyle = tokens.length ? ` style="${tokens.join('; ')}"` : '';
  return `<section class="mod-mj-mermaid" data-mj-module="mod_mj_mermaid"${rootStyle}>${heading}<pre class="mod-mj-mermaid__source">${escapeHtml(text)}</pre>${zoomBar}<div class="mod-mj-mermaid__target" data-mermaid-target style="width:${width}%" aria-live="polite"></div><p class="mod-mj-mermaid__error" data-mermaid-error hidden>Não foi possível desenhar o diagrama.</p></section>`;
}

/* Carrega a biblioteca uma única vez por página; reaproveita globalThis.mermaid. */
let scriptLoad = null;

function loadMermaid(documentRef, src) {
  if (typeof globalThis.mermaid === 'object' && globalThis.mermaid !== null) return Promise.resolve(globalThis.mermaid);
  if (scriptLoad) return scriptLoad;
  scriptLoad = new Promise((resolve, reject) => {
    const script = documentRef.createElement('script');
    script.src = src;
    script.onload = () => resolve(globalThis.mermaid);
    script.onerror = () => { scriptLoad = null; reject(new Error('mermaid-load-failed')); };
    documentRef.head.appendChild(script);
  });
  return scriptLoad;
}

/* Bind: carrega a biblioteca, inicializa e desenha cada instância da página.
 * `options.pending` (opcional) permite ao host cancelar o desenho pendente.
 * Após desenhar, liga os controles de zoom/pan (ativos só para a instância).
 * A limpeza devolvida é síncrona: marca o cancelamento, remove todos os
 * listeners e limpa os timers — o desenho já concluído permanece no DOM. */
export async function bindMermaid(root, context = {}, { documentRef = globalThis.document, importMetaUrl = import.meta.url, pending = { cancelled: false } } = {}) {
  const instances = root?.querySelectorAll ? [...root.querySelectorAll('[data-mj-module="mod_mj_mermaid"]')] : [];
  if (!instances.length) return () => {};
  const cleanups = [];
  const isCancelled = () => pending.cancelled === true;
  try {
    const mermaid = await loadMermaid(documentRef ?? globalThis.document, context.mermaidScriptUrl ?? mermaidScriptUrl(importMetaUrl));
    if (isCancelled() || !mermaid || typeof mermaid.render !== 'function') return () => {};
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' });
    let counter = 0;
    for (const instance of instances) {
      if (isCancelled()) break;
      const source = instance.querySelector('.mod-mj-mermaid__source');
      const target = instance.querySelector('[data-mermaid-target]');
      const error = instance.querySelector('[data-mermaid-error]');
      if (!source || !target) continue;
      const id = `mod-mj-mermaid-${Date.now().toString(36)}-${(counter += 1)}`;
      try {
        const { svg } = await mermaid.render(id, source.textContent ?? '');
        if (isCancelled()) break;
        target.innerHTML = svg;
        source.setAttribute('hidden', 'hidden');
        cleanups.push(attachZoomControls(instance, target));
      } catch {
        if (isCancelled()) break;
        if (error) error.removeAttribute('hidden');
      }
    }
  } catch {
    /* Biblioteca indisponível: mantém o código-fonte visível. */
  }
  return () => {
    pending.cancelled = true;
    for (const cleanup of cleanups.splice(0)) cleanup();
  };
}

/* Escreve o transform no SVG e a classe de estado no contêiner. */
function paintTransform(svg, target, scale, pan) {
  if (typeof svg.style === 'object' && svg.style !== null) {
    svg.style.transform = `translate(${pan.x.toFixed(2)}px, ${pan.y.toFixed(2)}px) scale(${scale.toFixed(3)})`;
    svg.style.transformOrigin = '0 0';
  }
  if (typeof target.classList === 'object' && target.classList !== null && typeof target.classList.toggle === 'function') {
    target.classList.toggle('mod-mj-mermaid__target--zoomed', scale !== 1 || pan.x !== 0 || pan.y !== 0);
  }
}

/*
 * Controles de zoom/pan de uma instância (ativos só para ela), sem
 * biblioteca externa. Modelo (coordenadas locais à viewport do diagrama):
 * ponto de tela = base + pan + scale·m, com `base` medido sem transform.
 * `translate(pan) scale(scale)` com transform-origin 0 0 reproduz a fórmula.
 * Base, viewport e tamanho do conteúdo são medidos uma única vez no attach
 * (depois o transform interferiria nas medidas).
 */
function attachZoomControls(instance, target) {
  const detach = [];
  const zoomBar = instance.querySelector('[data-mermaid-zoom]');
  if (!zoomBar) return () => {};
  const svg = target.querySelector('svg');
  if (!svg) return () => {};
  const rect = (node, fallback) => {
    const box = typeof node?.getBoundingClientRect === 'function' ? node.getBoundingClientRect() : null;
    if (!box || typeof box.width !== 'number' || Number.isNaN(box.width)) return fallback;
    return { left: box.left, top: box.top, width: box.width, height: box.height };
  };
  const targetRectNow = rect(target, { left: 0, top: 0, width: 0, height: 0 });
  const svgRectNow = rect(svg, { left: targetRectNow.left, top: targetRectNow.top, width: 0, height: 0 });
  const viewport = { width: targetRectNow.width, height: targetRectNow.height };
  const base = { left: svgRectNow.left - targetRectNow.left, top: svgRectNow.top - targetRectNow.top };
  const content = { width: svgRectNow.width, height: svgRectNow.height };
  let scale = 1;
  let pan = { x: 0, y: 0 };
  let dragging = null;

  const applyZoom = (nextScale, point) => {
    const clampedScale = clampZoom(nextScale);
    if (clampedScale === 1) {
      scale = 1;
      pan = { x: 0, y: 0 };
    } else {
      const next = panForZoomAtPoint({ scale, pan, base, viewport, point, nextScale: clampedScale });
      const clamped = clampPanCoordinates({ scale: clampedScale, pan: next, content, viewport, base });
      scale = clampedScale;
      pan = { x: clamped.x, y: clamped.y };
    }
    paintTransform(svg, target, scale, pan);
  };

  const applyPan = (nextPan) => {
    const clamped = clampPanCoordinates({ scale, pan: nextPan, content, viewport, base });
    pan = { x: clamped.x, y: clamped.y };
    paintTransform(svg, target, scale, pan);
  };

  const addListener = (node, type, handler, options) => {
    node.addEventListener(type, handler, options);
    detach.push(() => node.removeEventListener(type, handler, options));
  };

  const zoomIn = zoomBar.querySelector('[data-mermaid-zoom-in]');
  const zoomOut = zoomBar.querySelector('[data-mermaid-zoom-out]');
  const zoomFit = zoomBar.querySelector('[data-mermaid-zoom-fit]');
  if (zoomIn) addListener(zoomIn, 'click', () => applyZoom(zoomStepScale(scale, 1)));
  if (zoomOut) addListener(zoomOut, 'click', () => applyZoom(zoomStepScale(scale, -1)));
  if (zoomFit) addListener(zoomFit, 'click', () => applyZoom(1));

  /* Ctrl+roda amplia/reduz mantendo fixo o ponto sob o cursor (coordenadas
   * locais da viewport); roda sem Ctrl não é capturada e rola a página. */
  addListener(target, 'wheel', (event) => {
    if (!event.ctrlKey && !event.metaKey) return;
    if (event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    applyZoom(zoomWheelScale(scale, event.deltaY, event.deltaMode ?? 0), { x: event.clientX - targetRectNow.left, y: event.clientY - targetRectNow.top });
  }, { passive: false });

  /* Arrastar com o botão esquerdo move o desenho somente quando há zoom. */
  addListener(target, 'mousedown', (event) => {
    if (event.button !== 0 || scale === 1) return;
    event.preventDefault();
    dragging = { x: event.clientX - pan.x, y: event.clientY - pan.y };
  });
  addListener(target, 'mousemove', (event) => {
    if (!dragging) return;
    event.preventDefault();
    applyPan({ x: event.clientX - dragging.x, y: event.clientY - dragging.y });
  });
  const stopDrag = () => { dragging = null; };
  addListener(target, 'mouseup', stopDrag);
  addListener(target, 'mouseleave', stopDrag);

  /* Teclado com foco no diagrama: +/−/0 e setas. */
  if (typeof target.setAttribute === 'function') {
    target.setAttribute('tabindex', '0');
    target.setAttribute('role', 'img');
  }
  addListener(target, 'keydown', (event) => {
    if (event.defaultPrevented) return;
    let handled = true;
    const stepPx = 40;
    switch (event.key) {
      case '+':
      case '=':
        applyZoom(zoomStepScale(scale, 1));
        break;
      case '-':
      case '_':
        applyZoom(zoomStepScale(scale, -1));
        break;
      case '0':
        applyZoom(1);
        break;
      case 'ArrowLeft':
        applyPan({ x: pan.x + stepPx, y: pan.y });
        break;
      case 'ArrowRight':
        applyPan({ x: pan.x - stepPx, y: pan.y });
        break;
      case 'ArrowUp':
        applyPan({ x: pan.x, y: pan.y + stepPx });
        break;
      case 'ArrowDown':
        applyPan({ x: pan.x, y: pan.y - stepPx });
        break;
      default:
        handled = false;
    }
    if (handled) event.preventDefault();
  });

  zoomBar.removeAttribute('hidden');
  return () => {
    for (const remove of detach.splice(0).reverse()) remove();
    dragging = null;
    if (typeof target.removeAttribute === 'function') target.removeAttribute('tabindex');
    if (typeof target.classList === 'object' && target.classList !== null && typeof target.classList.remove === 'function') target.classList.remove('mod-mj-mermaid__target--zoomed');
    if (typeof svg.style === 'object' && svg.style !== null) {
      svg.style.transform = '';
      svg.style.transformOrigin = '';
    }
  };
}
/* Processa uma única instância (função pura para teste): decide o resultado
 * do desenho a partir do mermaid falso, sem tocar o DOM real. */
export function drawInstance(mermaid, sourceText, id) {
  return mermaid.render(id, sourceText)
    .then((result) => ({ ok: true, svg: result.svg }))
    .catch(() => ({ ok: false, svg: '' }));
}

export default {
  name: 'mod_mj_mermaid',
  settings: { title: '', mermaidText: '', chartWidth: 100, zoomControls: true, buttonBackgroundColor: '', buttonTextColor: '', buttonHoverBackgroundColor: '', buttonHoverTextColor: '' },
  settingsSchema: [
    { name: 'title', type: 'text', label: 'Título' },
    { name: 'mermaidText', type: 'textarea', label: 'Definição do diagrama Mermaid' },
    { name: 'chartWidth', type: 'number', label: 'Largura do desenho, em porcentagem (10 a 100)' },
    { name: 'zoomControls', type: 'boolean', label: 'Mostrar controles de zoom' },
    { name: 'buttonBackgroundColor', type: 'color', label: 'Cor de fundo dos botões de zoom (vazio usa o padrão)' },
    { name: 'buttonTextColor', type: 'color', label: 'Cor do texto dos botões de zoom (vazio usa o padrão)' },
    { name: 'buttonHoverBackgroundColor', type: 'color', label: 'Cor de fundo dos botões de zoom no hover (vazio usa o padrão)' },
    { name: 'buttonHoverTextColor', type: 'color', label: 'Cor do texto dos botões de zoom no hover (vazio usa o padrão)' }
  ],
  render: renderMermaid,
  /* O host chama o `bind` e guarda a limpeza; o desenho em si é assíncrono
   * (carregar o script/biblioteca), mas a função devolvida é síncrona,
   * cancela o trabalho pendente e remove todos os listeners de zoom. */
  bind: (root, context) => {
    const controller = { cancelled: false };
    bindMermaid(root, context, { pending: controller }).catch(() => {});
    return () => { controller.cancelled = true; };
  }
};
