import { packagePath } from './package-path.js';
import { canonicalModuleKey } from './module-keys.js';

/*
 * O mapa do host publicado é a autoridade. Chave com folha DECLARADA pelo
 * host (extensions-host.json / configuration map) nunca recebe também a
 * folha da própria versão do núcleo — as duas fontes não se somam, o host
 * publicou a dele conscientemente. `releaseStyles` (F1b) são as folhas de
 * módulos NATIVOS endereçadas pela própria versão do núcleo: caminhos
 * relativos resolvidos contra a URL deste módulo (import.meta.url), ou seja,
 * a release que o navegador executou — nunca outra release.
 *
 * Apelidos (F2-b, revisão): o host publica os mapas pelas chaves que
 * conhece — inclusive a ANTIGA (legado gravado antes da canonização). O
 * apply resolve cada chave trafegada pelo entry contra AS DUAS FORMAS: a
 * crua (posse legada, ex. `articles-featured` de extensão instalada) e a
 * canônica da crua (instância canonizada, ex. `mod_banner_hero` de
 * instância gravada como `camap-v3-hero`). Chaves do host que servem à
 * mesma identidade juntam as folhas (declarações do mesmo módulo pelo
 * mesmo host); dentro de cada lista os repetidos seguem deduplicados.
 */
export function createModuleStyles({ moduleStyles = {}, moduleStyleRevisions = {}, releaseStyles = {}, documentRef } = {}) {
  if (!moduleStyles || typeof moduleStyles !== 'object' || Array.isArray(moduleStyles)) throw new TypeError('moduleStyles deve mapear chaves para listas CSS.');
  function resource(value, suffix) {
    if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) throw new TypeError('Recurso deve ser server-relative.');
    packagePath(value.slice(1));
    const base = new URL(documentRef?.baseURI);
    const url = new URL(value, base);
    if (!['https:', 'http:'].includes(url.protocol) || url.origin !== base.origin || !url.pathname.endsWith(suffix)) throw new TypeError('Recurso nao aprovado para esta origem.');
    return url.href;
  }
  function css(styles) {
    if (!Array.isArray(styles)) throw new TypeError('Lista de estilos invalida.');
    return [...new Set(styles.map((style) => resource(style, '.css')))];
  }
  const approved = new Map();
  for (const [key, styles] of Object.entries(moduleStyles)) {
    approved.set(key, [...(approved.get(key) ?? []), ...css(styles)]);
  }
  /* Índice de apelidos (F2-b): chaves do host que servem à MESMA
   * identidade (a publicada e as que canonizam nela) juntam-se na apply;
   * a validação `resource()` por chave continua NA CRIAÇÃO (contrato do
   * host: origem aprovada, server-relative) — nada XPath de entrada nova. */
  const servingHostKeys = new Map();
  for (const key of approved.keys()) {
    for (const lookup of new Set([key, canonicalModuleKey(key)])) {
      if (!servingHostKeys.has(lookup)) servingHostKeys.set(lookup, []);
      if (!servingHostKeys.get(lookup).includes(key)) servingHostKeys.get(lookup).push(key);
    }
  }
  const approvedOf = (lookup) => [...new Set((servingHostKeys.get(lookup) ?? []).flatMap((entry) => approved.get(entry) ?? []))];
  const fromRelease = new Map();
  if (!releaseStyles || typeof releaseStyles !== 'object' || Array.isArray(releaseStyles)) throw new TypeError('releaseStyles deve mapear chaves para caminhos CSS.');
  for (const [key, styles] of Object.entries(releaseStyles)) {
    if (!Array.isArray(styles)) throw new TypeError('Lista de estilos da release invalida.');
    fromRelease.set(key, [...new Set(styles.map((style) => {
      // F2: caminho da própria release é EXPLICITAMENTE relativo (./ ou ../)
      // — sem origem externa (//… resolve para outra origem), sem protocolo
      // (scheme), sem drive/barra invertida (Windows), sem fragmento/query
      // e sem percentual (escapes %2f/%5c de URL NÃO são decodificados
      // aqui, mas caminho com % é recusado na entrada: paridade com
      // resource() do host e com localPath() do stage-release).
      if (typeof style !== 'string' || !/^[^:#?%]*\.css$/i.test(style) || !/^\.{1,2}\//.test(style) || style.includes('\\') || /\/\//.test(style)) throw new TypeError('Caminho CSS da release invalido.');
      return new URL(style, import.meta.url).href;
    }))]);
  }
  const links = new Map();
  const revisionMaps = new Map();
  if (!moduleStyleRevisions || typeof moduleStyleRevisions !== 'object' || Array.isArray(moduleStyleRevisions)) throw new TypeError('Revisoes CSS invalidas.');
  /* Apelidos nas revisões (F2-b): o host publica o mapa de revisões pela
   * chave que gravou (antiga inclusive); a apply chega com a chave da
   * ENTRY (crua para posse legada, canônica para instância canonizada).
   * Um registro serve à revisão pela SUA chave crua OU pela canônica dela
   * (instância canonizada + registro legado na mesma página). */
  const servingRevisionKeys = new Map();
  for (const [key, revisions] of Object.entries(moduleStyleRevisions)) {
    if (!revisions || typeof revisions !== 'object' || Array.isArray(revisions)) throw new TypeError('Mapa de revisoes CSS invalido.');
    const map = new Map();
    for (const [url, styles] of Object.entries(revisions)) {
      resource(url, '.js');
      map.set(url, css(styles));
    }
    for (const lookup of new Set([key, canonicalModuleKey(key)])) {
      if (!servingRevisionKeys.has(lookup)) servingRevisionKeys.set(lookup, []);
      if (!servingRevisionKeys.get(lookup).includes(key)) servingRevisionKeys.get(lookup).push(key);
    }
    revisionMaps.set(key, map);
  }
  const revisionOf = (lookup, records) => {
    const servedEntries = servingRevisionKeys.get(lookup) ?? [];
    let anyRecord = false;
    const sheets = servedEntries.flatMap((hostKey) => {
      const map = revisionMaps.get(hostKey);
      const entryUrls = [...new Set([...new Set([hostKey, canonicalModuleKey(hostKey)]), lookup, canonicalModuleKey(lookup)]
        .flatMap((recordKey) => records.filter((row) => row.key === recordKey).map((row) => row.entryPointUrl)))];
      if (entryUrls.length) anyRecord = true;
      return entryUrls.flatMap((entryPointUrl) => map.get(entryPointUrl) ?? []);
    });
    /* Revisão ÓRFÃ (F2-b, regressão da revisão): nenhum registro serve às
     * chaves publicadas — devolve null para o apply cair no approved/release
     * da identidade (o host publicou revisões para um módulo que não está
     * registrado nesta página; a folha da release da canônica volta a ser
     * aplicada, o comportamento anterior à revisão). Com registro presente
     * a revisão é a AUTORIDADE por versão exata: entryPointUrl não mapeado
     * devolve lista vazia e SUPRIME o CSS (fail-closed, regra imutável das
     * revisões por versão). */
    return anyRecord ? sheets : null;
  };
  function clear() { for (const link of links.values()) link.remove(); links.clear(); }
  function apply(keys, records = []) {
    if (!documentRef?.head?.appendChild || !documentRef.createElement) return;
    const wanted = new Set(keys.flatMap((key) => {
      /* Revisão: com mapa servindo à entry (crua OU canônica). ÓRFÃ devolve
       * null (fall-through para approved/release); revisão com registro é a
       * autoridade — lista vazia (versão não mapeada) SUPRIME o CSS. */
      if (revisionMaps.size && (servingRevisionKeys.has(key) || servingRevisionKeys.has(canonicalModuleKey(key)))) {
        const revisionSheets = revisionOf(key, records);
        if (revisionSheets !== null) return revisionSheets;
      }
      return approvedOf(key).length ? approvedOf(key) : fromRelease.get(key) ?? [];
    }));
    for (const [url, link] of links) if (!wanted.has(url)) { link.remove(); links.delete(url); }
    for (const url of wanted) if (!links.has(url)) {
      const link = documentRef.createElement('link');
      link.rel = 'stylesheet'; link.href = url;
      link.setAttribute('data-mj-module-style', '');
      link.addEventListener?.('error', () => console.warn('MINIJOOMLA: falha no CSS de modulo.'), { once: true });
      links.set(url, link); documentRef.head.appendChild(link);
    }
  }
  return Object.freeze({ apply, clear });
}
