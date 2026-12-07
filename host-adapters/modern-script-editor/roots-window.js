/*
 * Janela de montagem de raízes do host MSE: monta TODAS as raízes
 * [data-minijoomla-site] da página, inclusive as que aparecem depois
 * (o SharePoint renderiza as web parts de forma assíncrona), dentro de uma
 * janela de tempo; a raiz do painel ([data-minijoomla-admin-root]) continua
 * única. Cada raiz é montada uma só vez, marcada com data-minijoomla-mounted,
 * e a falha de uma raiz nunca impede as outras.
 *
 * Sem dependência de navegador: quem chama fornece documentRef e, se quiser
 * observar o DOM, uma referência de MutationObserver; sem observer, a janela
 * ainda resolve as raízes presentes nas varreduras inicial/final.
 */
export function createMountWindow({
  documentRef = globalThis.document ?? null,
  siteSelector = '[data-minijoomla-site]',
  adminSelector = '[data-minijoomla-admin-root]',
  mountedAttribute = 'data-minijoomla-mounted',
  timeoutMs = 8000,
  MutationObserverRef = globalThis?.MutationObserver,
  setTimeoutRef = globalThis?.setTimeout?.bind(globalThis),
  clearTimeoutRef = globalThis?.clearTimeout?.bind(globalThis),
  onRootError = ({ root, error }) => {
    try {
      console.error('MINIJOOMLA: falha ao iniciar no host.', error);
      root.textContent = 'Não foi possível iniciar o MINIJOOMLA.';
      root.setAttribute?.('role', 'alert');
    } catch { /* uma raiz não pode derrubar as outras */ }
  }
} = {}) {
  const isSiteRoot = (root) => {
    try { return root?.matches?.(siteSelector) === true; } catch { return false; }
  };
  const scan = () => {
    const pending = [];
    for (const root of documentRef?.querySelectorAll?.(siteSelector) ?? []) if (pending.indexOf(root) < 0) pending.push(root);
    const admin = documentRef?.querySelector?.(adminSelector);
    if (admin && pending.indexOf(admin) < 0) pending.push(admin);
    return pending.filter((root) => !root.hasAttribute?.(mountedAttribute));
  };
  const reserve = (roots) => { for (const root of roots) root?.setAttribute?.(mountedAttribute, ''); return roots; };

  async function run(onRoot) {
    if (typeof onRoot !== 'function') throw new TypeError('A janela de montagem exige um callback por raiz.');
    const running = [];
    const dispatch = () => {
      for (const root of reserve(scan())) {
        running.push((async () => {
          try { await onRoot(root); }
          catch (error) { onRootError({ root, error }); }
        })());
      }
    };
    dispatch();
    if (typeof MutationObserverRef !== 'function') {
      // Sem observer (contexto sem DOM real, ex.: fixture de teste) não há como
      // detectar raízes tardias: a janela fecha com as raízes já presentes,
      // mesmo comportamento do host legado quando a raiz já existe.
      await Promise.all(running);
      return running.length;
    }
    let observer = null;
    try {
      observer = new MutationObserverRef(() => dispatch());
      observer.observe(documentRef.documentElement, { childList: true, subtree: true });
    } catch {
      observer?.disconnect?.();
      observer = null;
    }
    try {
      if (observer) await new Promise((resolve) => {
        // Sem setTimeout utilizável, a janela fecha com as raízes já encontradas.
        if (typeof setTimeoutRef !== 'function') { resolve(); return; }
        setTimeoutRef(resolve, timeoutMs);
      });
      dispatch();
    } finally {
      observer?.disconnect?.();
    }
    await Promise.all(running);
    return running.length;
  }

  return Object.freeze({ run });
}

/*
 * Navegação SPA do SharePoint: num clique para outra página moderna do mesmo
 * site, o SharePoint troca o conteúdo sem recarregar a página. O host.js já
 * carregado não reexecuta e as raízes da página nova ficam sem montar (só um
 * F5 resolve). Os links desta raiz que levam a OUTRO documento recebem
 * data-interception="off", a saída documentada do SharePoint, e passam a
 * fazer carga completa. Links do próprio documento com hash (#/rota) ficam
 * como estão; o próprio caminho sem hash (ex.: o item corrente do menu na
 * página híbrida) também recebe a marca.
 * Um MutationObserver limitado à raiz cobre os links renderizados depois.
 */
export function disableSpaInterception({
  root,
  locationRef = globalThis.location,
  MutationObserverRef = globalThis?.MutationObserver
} = {}) {
  if (!root?.querySelectorAll) return () => {};
  // Caminhos comparados já normalizados pelo URL (sem decode, que lança com
  // escape inválido) e sem diferenciar maiúsculas.
  let current = null;
  try { current = new URL(locationRef?.href); } catch { /* sem location: tudo é outro documento */ }
  const samePath = (url) => current !== null && url.origin === current.origin
    && url.pathname.toLowerCase() === current.pathname.toLowerCase();
  // Marcas criadas por esta função: só elas são removidas quando o href passa a
  // ser local; um data-interception escrito pelo autor nunca é tocado.
  const ours = new WeakSet();
  const crossDocument = (href) => {
    let url;
    try { url = new URL(href, current?.href); } catch { return false; }
    // Mesmo documento com hash (#/rota) é navegação interna e fica como está; o
    // mesmo caminho SEM hash recarrega a página e também precisa da marca.
    return (url.protocol === 'https:' || url.protocol === 'http:') && !(samePath(url) && url.hash);
  };
  const markAnchor = (anchor) => {
    try {
      const href = anchor.getAttribute?.('href');
      const wanted = href ? crossDocument(href) : false;
      if (ours.has(anchor)) {
        // O autor sobrescreveu a nossa marca: a partir daí ela é dele e fica.
        if (anchor.getAttribute?.('data-interception') !== 'off') { ours.delete(anchor); return; }
        if (!wanted) { anchor.removeAttribute?.('data-interception'); ours.delete(anchor); }
        return;
      }
      if (wanted && !anchor.hasAttribute?.('data-interception')) {
        anchor.setAttribute('data-interception', 'off');
        ours.add(anchor);
      }
    } catch { /* um link problemático nunca impede a montagem nem os demais links */ }
  };
  const mark = (node) => {
    if (node?.nodeType !== undefined && node.nodeType !== 1) return;
    if (node.matches?.('a[href]')) markAnchor(node);
    for (const anchor of node.querySelectorAll?.('a[href]') ?? []) markAnchor(anchor);
  };
  mark(root);
  if (typeof MutationObserverRef !== 'function') return () => {};
  const observer = new MutationObserverRef((records) => {
    for (const record of records) {
      // href alterado ou removido: reclassifica o próprio <a> (com ou sem href).
      if (record.type === 'attributes' && record.target?.matches?.('a')) markAnchor(record.target);
      for (const node of record.addedNodes ?? []) mark(node);
    }
  });
  observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] });
  return () => observer.disconnect();
}

/*
 * Leitura das extensões instaladas: uma vez por página e compartilhada por
 * todas as raízes (site full/header/footer e painel). O escopo header também
 * resolve módulos atribuídos às posições de cabeçalho, então recebe a leitura
 * como as demais raízes. Se a página tem raiz do painel, a leitura é feita com
 * o guard de escrita que o painel exige.
 */
export function createSharedExtensionsReader({
  read,
  documentRef = null,
  adminSelector = '[data-minijoomla-admin-root]'
} = {}) {
  if (typeof read !== 'function') throw new TypeError('O leitor de extensões exige a função de leitura.');
  let shared = null;
  let sharedWritable = false;
  return function extensionsForRoot(root) {
    const doc = documentRef ?? globalThis.document ?? null;
    const writable = root?.matches?.(adminSelector) === true || Boolean(doc?.querySelector?.(adminSelector));
    if (!shared || (writable && !sharedWritable)) {
      shared = read({ writable });
      sharedWritable = writable;
    }
    return shared;
  };
}
