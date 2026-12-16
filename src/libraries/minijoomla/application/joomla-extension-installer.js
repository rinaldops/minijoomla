import { ValidationError } from '../core/contracts.js';
import { normalizeParamDefinitions, normalizeParamValues, parseJsonObject } from './declared-params.js';
import { MODULE_ADVANCED_PARAMS } from './module-catalog.js';

const conflict = (message) => Object.assign(new ValidationError(message), { code: 'concurrency-conflict' });

function metadata(row) {
  try {
    const data = JSON.parse(row.manifestJson || '{}');
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
    return data;
  } catch { throw new ValidationError('Metadados instalados invalidos; nenhum dado foi alterado.'); }
}

function etagSnapshot(row, expected) {
  if (!row || typeof expected !== 'string' || !expected.trim() || expected === '*' || row.etag !== expected) throw conflict('Registro alterado; recarregue antes de continuar.');
}

function requireIdentity(row, descriptor) {
  const old = metadata(row).miniJoomla;
  if (row.type !== descriptor.type || row.key !== descriptor.key || (old?.identity && old.identity !== descriptor.identity)) throw new ValidationError('Atualizacao nao pode mudar a identidade instalada.');
}

// `textarea` e `editor` persistem o mesmo dado: texto limitado por
// maxLength (o HTML do editor e sanitizado na exibicao, nao no contrato).
const INTERCHANGEABLE_TYPES = new Map([['textarea', 'editor'], ['editor', 'textarea']]);

function comparableContract(definition) {
  // Mesmo contrato de validacao de sempre: dados, sem metadados de
  // exibicao (label/description), com as opcoes reduzidas aos valores.
  const { label: _label, description: _description, options, ...rest } = definition;
  const canonical = (value) => Array.isArray(value) ? value.map(canonical)
    : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])])) : value;
  return JSON.stringify(canonical({ ...rest, ...(options ? { options: options.map((option) => option.value) } : {}) }));
}

function requireCompatibleParams(row, descriptor) {
  // SharePoint has no transaction spanning extensions and their instances.
  // Compatible (not identical) validation contracts keep in-flight
  // old-schema saves valid too: params present in both versions keep the
  // exact same contract, additions render/save with their defaults and
  // removals are preserved as undeclared (keepUndeclared in validate
  // Instances), so rollback() still validates every saved value. The only
  // equivalence is textarea <-> editor (same text, same maxLength); any
  // other difference (type, maxLength, min/max, options, valueType,
  // default) still requires assisted migration.
  const oldParams = new Map(normalizeParamDefinitions(metadata(row).params ?? []).map((definition) => [definition.name, definition]));
  const newParams = normalizeParamDefinitions(descriptor.params);
  for (const next of newParams) {
    const previous = oldParams.get(next.name);
    if (!previous) continue; // Parametro novo: instancias usam o default ao renderizar/salvar.
    const nextContract = comparableContract(next);
    if (comparableContract(previous) === nextContract) continue;
    const equivalent = INTERCHANGEABLE_TYPES.get(previous.type) === next.type
      && comparableContract({ ...previous, type: next.type }) === nextContract;
    if (!equivalent) throw new ValidationError('Mudanca no contrato de parametros requer migracao assistida; atualizacao automatica bloqueada.');
  }
  // Parametros so na versao antiga sao permitidos: keepUndeclared preserva
  // os valores salvos como nao declarados, garantindo o rollback().
}

/*
 * R-01 aditivo (PLANO-R-01 "Aditivo â€” armazenamento seguro do layout de
 * mÃ³dulo", aprovado em 11/12/2026): a escolha de layout por instÃ¢ncia vive
 * na COLUNA INDEPENDENTE `ModuleLayout` da lista de instÃ¢ncias, NUNCA em
 * `settingsJson`. Um parÃ¢metro `moduleLayout` DECLARADO por um mÃ³dulo Ã©
 * parÃ¢metro prÃ³prio da extensÃ£o, entregue Ã­ntegro ao desenho (inclusive em
 * revisÃµes) â€” NÃƒO conflita com a coluna e o pacote NÃƒO Ã© mais recusado por
 * isso (a verificaÃ§Ã£o anterior `requireFreeModuleLayoutParams` foi REMOVIDA
 * por estar obsoleta neste contrato). A validaÃ§Ã£o de revisÃ£o continua
 * `requireCompatibleParams` + `validateInstances`, que trata `moduleLayout`
 * dentro de settings como qualquer outro parÃ¢metro declarado/nÃ£o declarado.
 */

/** The transport must enforce uniqueness atomically; client preflight is not a lock. */
export function createJoomlaExtensionInstaller({ discovery, admin, repositories, assertAtomicKey } = {}) {
  if (!discovery?.verify || !admin?.extensions || !repositories?.extensions) throw new TypeError('Composicao do instalador XML invalida.');
  async function installedForKey(key) {
    const rows = await admin.extensions.list();
    const matches = rows.filter((row) => row.key === key);
    if (matches.length > 1) throw conflict('Chave instalada duplicada; corrija a integridade do catalogo.');
    return matches.length ? admin.extensions.get(matches[0].id) : null;
  }

  async function install(candidate, options = {}) {
    const descriptor = await discovery.verify(candidate, options);
    const current = await installedForKey(descriptor.key);
    if (current) {
      requireIdentity(current, descriptor);
      if (current.entryPointUrl === descriptor.entryPointUrl && metadata(current).miniJoomla?.fingerprint === candidate.fingerprint) return current;
      throw conflict('Modulo ja instalado; use a acao Atualizar.');
    }
    if (typeof assertAtomicKey !== 'function' || await assertAtomicKey() !== true) throw new ValidationError('Instalacao bloqueada: unicidade de Key nao foi comprovada no armazenamento.');
    const rows = await admin.extensions.list();
    if (rows.some((row) => metadata(row).miniJoomla?.identity === descriptor.identity && row.key !== descriptor.key)) throw conflict('Identidade ja instalada com outra chave.');
    if (options.isCurrent && options.isCurrent() !== true) throw new ValidationError('A tela de instalação foi encerrada.');
    try {
      return await admin.extensions.create({ key: descriptor.key, type: descriptor.type, title: descriptor.title,
        entryPointUrl: descriptor.entryPointUrl, manifestJson: descriptor.manifestJson,
        discoveredFrom: candidate.discoveredFrom, enabled: false });
    } catch (error) {
      const raced = await installedForKey(descriptor.key);
      if (raced && raced.entryPointUrl === descriptor.entryPointUrl && metadata(raced).miniJoomla?.fingerprint === candidate.fingerprint) return raced;
      throw error;
    }
  }

  async function validateInstances(current, descriptor) {
    if (descriptor.type === 'Component') {
      const settings = parseJsonObject(current.paramsJson, { strict: true, field: 'paramsJson' });
      normalizeParamValues(descriptor.params, settings, { keepUndeclared: true });
      return;
    }
    if (descriptor.type === 'Plugin') {
      // Plugin parameters live on the extension row itself (paramsJson),
      // validated against the newly verified manifest's own declarations â€”
      // never module-only MODULE_ADVANCED_PARAMS, which do not apply here.
      const settings = parseJsonObject(current.paramsJson, { strict: true, field: 'paramsJson' });
      normalizeParamValues(descriptor.params, settings, { keepUndeclared: true });
      return;
    }
    const instances = await admin.moduleInstances.list();
    for (const row of instances.filter((item) => item.extensionKey === descriptor.key)) {
      // Validate every persisted instance, including disabled/trashed rows.
      // Legacy absence is allowed; nonobject JSON must not become defaults.
      // Normalization is validation only: never rewrite the stored wire data.
      const settings = parseJsonObject(row.settingsJson, { strict: true, field: 'settingsJson' });
      normalizeParamValues([...descriptor.params, ...MODULE_ADVANCED_PARAMS], settings, { keepUndeclared: true });
    }
  }

  const matchesPatch = (row, patch) => Boolean(row) && Object.entries(patch).every(([field, value]) => row[field] === value);
  async function applyRevisionSwap(id, patch, etag) {
    let updated;
    try {
      updated = await admin.extensions.update(id, patch, { etag, revisionSwap: true });
    } catch (error) {
      if (error?.name === 'ValidationError' || error?.code === 'concurrency-conflict') throw error;
      let observed = null;
      try { observed = await admin.extensions.get(id); } catch { /* The result remains explicitly uncertain. */ }
      if (matchesPatch(observed, patch)) return { row: observed, ownEtag: null };
      throw new ValidationError('Resultado da troca de revisão incerto; nenhum replay foi feito. Releia o registro e decida a reconciliação manualmente.');
    }
    if (updated?.etag) return { row: updated, ownEtag: updated.etag };
    let observed;
    try { observed = await admin.extensions.get(id); }
    catch {
      throw new ValidationError('A troca foi aceita, mas o readback falhou; resultado incerto. Nenhum replay ou rollback automático foi feito.');
    }
    if (!matchesPatch(observed, patch)) {
      throw new ValidationError('A troca foi aceita sem recibo ETag e o readback não confirmou a revisão; resultado incerto. Nenhum replay ou rollback automático foi feito.');
    }
    return { row: observed, ownEtag: null };
  }

  async function revalidateInstancesAfterSwap(id, descriptor, previousPatch, swapEtag) {
    if (descriptor.type === 'Component') {
      const current = await admin.extensions.get(id);
      if (!current) throw new ValidationError('Componente removido durante a atualização; estado da operação requer reconciliação.');
      const settings = parseJsonObject(current.paramsJson, { strict: true, field: 'paramsJson' });
      try {
        normalizeParamValues(descriptor.params, settings, { keepUndeclared: true });
      } catch (error) {
        if (!swapEtag) throw new ValidationError(`Revisão manual necessária: os parâmetros do componente ficaram inválidos (${error.message}) e a escrita não devolveu ETag próprio. Não houve reversão automática.`);
        try {
          await admin.extensions.update(id, previousPatch, { etag: swapEtag, revisionSwap: true });
        } catch (undoError) {
          if (undoError?.code === 'concurrency-conflict') throw new ValidationError(`Reversão manual necessária: ${error.message}; o componente foi alterado durante a reversão.`);
          throw undoError;
        }
        throw new ValidationError(`Parâmetros do componente inválidos para a nova revisão: ${error.message}`);
      }
      return;
    }
    // A swap window exists between validateInstances and the extension
    // update: an instance saved in that window was validated by the OLD
    // schema (requireModuleConfiguration reads the still-old extension row),
    // so undeclared values can slip in. This post-swap revalidation closes
    // it: every save AFTER the swap is validated by the new schema because
    // requireModuleConfiguration reads the already-swapped row, and every
    // save BEFORE the swap (or racing it) is caught right here â€” together
    // with the extension-etag re-check on the save path, which covers a
    // write that was validated by the old schema but persisted only after
    // this revalidation read. When any instance fails, the extension row is
    // undone with the ETag RETURNED BY OUR OWN UPDATE: a fresh read could
    // carry someone else's concurrent edit, and undoing with that ETag would
    // erase it. When the repository returns no ETag (SPMIDDLE data-core
    // delivers MERGE 204 as null with no body), there is no verifiable
    // receipt of our own write, so the undo is refused and the registry
    // stays on the new revision pending manual review.
    const instances = await admin.moduleInstances.list();
    for (const row of instances.filter((item) => item.extensionKey === descriptor.key)) {
      try {
        const settings = parseJsonObject(row.settingsJson, { strict: true, field: 'settingsJson' });
        normalizeParamValues([...descriptor.params, ...MODULE_ADVANCED_PARAMS], settings, { keepUndeclared: true });
      } catch (error) {
        if (!swapEtag) throw new ValidationError(`Revisao manual necessaria: a instancia ${row.id} ficou invalida para a nova revisao (${error.message}) e o armazenamento nao devolveu recibo (ETag) da propria troca, sem o qual um desfazer seguro nao e possivel.`);
        try {
          await admin.extensions.update(id, previousPatch, { etag: swapEtag, revisionSwap: true });
        } catch (undoError) {
          if (undoError?.code === 'concurrency-conflict') throw new ValidationError(`ReversÃ£o manual necessÃ¡ria: ${error.message} (instÃ¢ncia ${row.id}); a extensÃ£o foi alterada durante a reversÃ£o.`);
          throw undoError;
        }
        throw new ValidationError(`Instancia ${row.id} invalida para a nova revisao: ${error.message}`);
      }
    }
  }

  async function upgrade(id, candidate, { etag, signal } = {}) {
    const current = await admin.extensions.get(id);
    etagSnapshot(current, etag);
    const descriptor = await discovery.verify(candidate, { signal });
    requireIdentity(current, descriptor);
    requireCompatibleParams(current, descriptor);
    await validateInstances(current, descriptor);
    const before = metadata(current);
    if (!before.miniJoomla?.fingerprint || !before.miniJoomla?.inventoryHash) throw new ValidationError('Modulo JSON legado requer migracao assistida; atualizacao XML sem revisao reversivel foi bloqueada.');
    // Revalidate the old immutable package before recording a rollback target.
    const previous = await discovery.verifyRevision(before.miniJoomla, { signal });
    if (previous.entryPointUrl !== current.entryPointUrl) throw new ValidationError('Revisao instalada diverge do pacote aprovado.');
    if (before.miniJoomla) {
      const { previousRevision: _previous, ...priorRuntime } = before.miniJoomla;
      before.miniJoomla = priorRuntime;
    }
    const replacement = JSON.parse(descriptor.manifestJson);
    const merged = { ...before, ...replacement, miniJoomla: { ...replacement.miniJoomla,
      previousRevision: { entryPointUrl: current.entryPointUrl, manifest: before } } };
    // The captured ETag is deliberately not replaced after verifying package bytes.
    const previousPatch = { entryPointUrl: current.entryPointUrl, manifestJson: current.manifestJson };
    const revisionPatch = { entryPointUrl: descriptor.entryPointUrl, manifestJson: JSON.stringify(merged) };
    const { row: swapped, ownEtag } = await applyRevisionSwap(id, revisionPatch, etag);
    // Only the ETag returned by our own update authorizes the undo; a null
    // (MERGE 204) means no receipt and the undo becomes manual-only.
    await revalidateInstancesAfterSwap(id, descriptor, previousPatch, ownEtag);
    return swapped;
  }

  async function rollback(id, { etag, signal } = {}) {
    const current = await admin.extensions.get(id);
    etagSnapshot(current, etag);
    const prior = metadata(current).miniJoomla?.previousRevision;
    if (!prior?.manifest?.miniJoomla) throw new ValidationError('Nao ha revisao XML anterior disponivel para reverter.');
    const descriptor = await discovery.verifyRevision(prior.manifest.miniJoomla, { signal });
    requireIdentity(current, descriptor);
    requireCompatibleParams(current, descriptor);
    if (descriptor.entryPointUrl !== prior.entryPointUrl) throw new ValidationError('A revisao anterior nao corresponde ao pacote aprovado.');
    await validateInstances(current, descriptor);
    const previousPatch = { entryPointUrl: current.entryPointUrl, manifestJson: current.manifestJson };
    const revisionPatch = { entryPointUrl: prior.entryPointUrl, manifestJson: JSON.stringify(prior.manifest) };
    const { row: swapped, ownEtag } = await applyRevisionSwap(id, revisionPatch, etag);
    // Same rule as upgrade(): only our own write's ETag authorizes the undo.
    await revalidateInstancesAfterSwap(id, descriptor, previousPatch, ownEtag);
    return swapped;
  }

  async function remove(id, options) { return admin.extensions.remove(id, options); }
  return Object.freeze({ install, upgrade, rollback, remove });
}

/*
 * Templates register through admin.templates, not admin.extensions, and
 * have no module-like instances to validate. This is register-only: no
 * upgrade/rollback contract exists yet for templates (see
 * docs/CONTRATOS.md#evoluÃ§Ã£o-xml--contratos-e-gates-aprovados) â€” a template already registered with
 * the same key is reported as already installed, same as the manual JSON
 * discovery path in com_templates/src/Controller/discover.js.
 */
export function createJoomlaTemplateInstaller({ discovery, admin } = {}) {
  if (!discovery?.verify || !admin?.templates) throw new TypeError('Composicao do instalador XML de templates invalida.');

  async function install(candidate, options = {}) {
    const descriptor = await discovery.verify(candidate, options);
    const rows = await admin.templates.list();
    if (rows.some((row) => row.key === descriptor.key)) throw conflict('Template ja registrado; use a tela de Estilos de template.');
    return admin.templates.create({
      title: descriptor.title, key: descriptor.key, version: descriptor.version, entryPointUrl: descriptor.entryPointUrl,
      styles: [...descriptor.styles], positions: [...descriptor.positions],
      ...(descriptor.paramDefinitions.length ? { paramDefinitions: [...descriptor.paramDefinitions] } : {}),
      ...(descriptor.layoutCatalog.length ? { layoutCatalog: descriptor.layoutCatalog.map((entry) => ({ ...entry })) } : {}),
      discoveredFrom: candidate.discoveredFrom, enabled: true
    });
  }

  return Object.freeze({ install });
}
