/*
 * Envelope de metadados de template (coluna Styles já existente — nenhuma
 * mudança de schema). Carrega: CSS (styles), declarações de parâmetros
 * (paramDefinitions) e, desde o R-01 (docs/PLANO-R-01.md §2.1), o catálogo
 * declarativo de layouts (layouts: [{ target, name, label }] — dados puros,
 * o painel nunca executa o entrypoint para montá-lo).
 *
 * CONTRATO DE INTEGRAÇÃO para o registro inicial (admin-service/
 * admin-extensions-service, fora do escopo desta frente):
 *  - `parseExtensionManifest` (manifesto JSON) devolve `layoutCatalog`
 *    (entries normalizadas, [] quando o manifesto não declara layouts);
 *  - `parseJoomlaManifest` (templateDetails.xml) devolve `layoutCatalog`
 *    no descritor de Template (`[]` sem `<layouts>`);
 *  - `createTemplateDiscoveryService` (descoberta por pasta) devolve
 *    `layoutCatalog` no entry válido;
 *  - para GRAVAR o registro com catálogo, o ponto de escrita chama
 *    `packTemplateMetadata(styles, definitions, existing, layoutCatalog)`:
 *    `layouts === undefined` preserva o catálogo atual do registro,
 *    `[]` remove e lista substitui — idêntico ao comportamento da revisão
 *    (template-revision-service.js). O limite de 64 KiB vale para o envelope
 *    INTEIRO serializado e é recusado, nunca truncado.
 *  - cruzamento catálogo×chaves realmente registradas de módulo (alvos
 *    `module:<chave>`): fica no ponto que tem as extensões (admin-service) e
 *    no runtime (buildTemplateLayoutIndex) — aqui só se valida a FORMA do
 *    alvo; inconsistência em runtime usa o desenho padrão com aviso genérico
 *    (PLANO-R-01 §2.4).
 */
import { ValidationError, ownDataValue } from '../core/contracts.js';
import { templateStyles } from './extension-input.js';
import { normalizeParamDefinitions, parseJsonObject } from './declared-params.js';
import { normalizeLayoutName, DEFAULT_LAYOUT_NAME, LAYOUT_LABEL_MAX_CHARS, LAYOUT_MAX_PER_TARGET, LAYOUT_MAX_TARGETS,
  MODULE_TARGET_PREFIX, SHELL_MODULE_TARGETS, VIEW_LAYOUT_TARGETS } from './template-layouts.js';
import { canonicalModuleKey } from './module-keys.js';

const FORMAT = 'minijoomla-template-metadata-v1';
const MAX_BYTES = 64 * 1024;
const LAYOUT_ROW_KEY = 'mod_layout_row';
const VIEW_TARGETS = new Set(VIEW_LAYOUT_TARGETS);
const SHELL_TARGETS = new Set(SHELL_MODULE_TARGETS);

function parseStyles(input) {
  if (input === undefined || input === null || input === '') return [];
  if (typeof input === 'string') {
    if (new TextEncoder().encode(input).length > MAX_BYTES) throw new ValidationError('Metadata de template excede 64 KiB.');
    const text=input.trim();
    if (!text.startsWith('[') && !text.startsWith('{')) return input;
    try { return JSON.parse(input); } catch { throw new ValidationError('Metadata de template inválida.'); }
  }
  return input;
}
/*
 * Catálogo declarativo de layouts do envelope (PLANO-R-01 §2.1): lista densa
 * `{ target, name, label }` validada como DADO em todo ponto de leitura e de
 * empacotamento. Alvo de view na lista fechada `VIEW_LAYOUT_TARGETS`;
 * `module:<chave>` com chave bem formada (o cruzamento com as chaves
 * realmente REGISTRADAS fica nos pontos que têm as extensões —
 * admin-service/instalação — e no runtime via buildTemplateLayoutIndex,
 * nunca aqui); `module:menu`/`module:breadcrumbs` somente com `default`;
 * `module:layout-row` recusado (PLANO-R-01 §2.2); rótulo 1–100; nomes
 * `^[a-z][a-z0-9-]{0,39}$`; máximo 50 alvos/50 por alvo; duplicatas
 * rejeitadas. Ausente/nulo/vazio = [] (pacote legado). Acessores nunca são
 * invocados; entradas resultantes são dados próprios congelados.
 */
export function layoutCatalogEntries(input) {
  if (input === undefined || input === null || input === '') return [];
  let list = input;
  if (typeof list === 'string') {
    if (new TextEncoder().encode(list).length > MAX_BYTES) throw new ValidationError('Catálogo de layouts excede 64 KiB.');
    try { list = JSON.parse(list); } catch { throw new ValidationError('layouts deve ser uma lista JSON válida.'); }
  }
  if (!Array.isArray(list) || Object.getPrototypeOf(list) !== Array.prototype) throw new ValidationError('layouts deve ser uma lista.');
  const descriptors = Object.getOwnPropertyDescriptors(list);
  const keys = Reflect.ownKeys(descriptors);
  if (keys.length !== list.length + 1 || keys.some((key) => typeof key !== 'string' || key !== 'length' && !/^(0|[1-9]\d*)$/.test(key))) {
    throw new ValidationError('layouts deve ser uma lista densa de dados.');
  }
  const seen = new Set();
  const perTarget = Object.create(null);
  const entries = [];
  for (let index = 0; index < list.length; index += 1) {
    const raw = descriptors[index]?.value;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new ValidationError('layouts deve conter objetos { target, name, label }.');
    if (Object.getOwnPropertySymbols(raw).length) throw new ValidationError('layouts não deve conter chaves simbolizadas.');
    const fields = {};
    for (const field of ['target', 'name', 'label']) {
      const descriptor = Object.getOwnPropertyDescriptor(raw, field);
      if (!descriptor || !('value' in descriptor)) throw new ValidationError(`layouts.${field} deve ser uma propriedade de dados.`);
      if (!descriptor.enumerable) throw new ValidationError(`layouts.${field} deve ser uma propriedade enumerável.`);
      fields[field] = descriptor.value;
    }
    const target = fields.target;
    if (typeof target !== 'string' || !target || target.length > 100) throw new ValidationError('layouts.target deve ser um alvo de layout válido.');
    let embedded = false;
    let resolvedTarget = target;
    if (VIEW_TARGETS.has(target)) {
      // Alvo de view da lista fechada (PLANO-R-01 §2.2).
    } else if (SHELL_TARGETS.has(target)) {
      embedded = true;
      // Alvo embutido canônico (module:mod_menu/module:mod_breadcrumbs); a
      // forma antiga (module:menu/module:breadcrumbs) segue válida.
    } else if (target.startsWith(MODULE_TARGET_PREFIX)) {
      const moduleKey = canonicalModuleKey(target.slice(MODULE_TARGET_PREFIX.length));
      if (moduleKey === LAYOUT_ROW_KEY) throw new ValidationError('layouts: o alvo module:layout-row não é suportado nesta versão.');
      if (!moduleKey || typeof moduleKey !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(moduleKey)) throw new ValidationError(`layouts.target inválido: ${moduleKey || 'vazio'}.`);
      // Alvo canônico só para contar duplicatas e limites por alvo.
      resolvedTarget = MODULE_TARGET_PREFIX + moduleKey;
    } else {
      throw new ValidationError(`layouts.target inválido: ${target}.`);
    }
    const name = normalizeLayoutName(fields.name);
    if (!name) throw new ValidationError('layouts.name deve ter de 1 a 40 caracteres minúsculos, começando com letra (letras, dígitos e hífen).');
    if (embedded && name !== DEFAULT_LAYOUT_NAME) throw new ValidationError('layouts: módulos embutidos no shell (menu, breadcrumbs) só aceitam o layout default.');
    const label = typeof fields.label === 'string' ? fields.label.trim() : '';
    if (!label || label.length > LAYOUT_LABEL_MAX_CHARS) throw new ValidationError('layouts.label deve ser um texto de 1 a 100 caracteres.');
    const pairKey = `${resolvedTarget}\u0000${name}`;
    if (seen.has(pairKey)) throw new ValidationError(`Layout duplicado no catálogo: ${resolvedTarget}/${name}.`);
    const count = ownDataValue(perTarget, resolvedTarget) ?? 0;
    if (count >= LAYOUT_MAX_PER_TARGET) throw new ValidationError(`layouts aceita no máximo ${LAYOUT_MAX_PER_TARGET} entradas por alvo: ${resolvedTarget}.`);
    if (!Object.hasOwn(perTarget, resolvedTarget) && Object.getOwnPropertyNames(perTarget).length >= LAYOUT_MAX_TARGETS) {
      throw new ValidationError('layouts aceita no máximo 50 alvos.');
    }
    seen.add(pairKey);
    Object.defineProperty(perTarget, resolvedTarget, { value: count + 1, enumerable: true, writable: true, configurable: true });
    // O catálogo é preservado COMO GRAVADO (alvo antigo continua antigo); só a
    // contagem de duplicatas/limites usa o alvo canônico. A canonização para
    // resolver o layout acontece em template-layouts.js, nos dois lados.
    entries.push(Object.freeze({ target, name, label }));
  }
  return Object.freeze(entries);
}

function cssList(input) {
  if(Array.isArray(input)) {
    if(Object.getPrototypeOf(input)!==Array.prototype || input.length>50)throw new ValidationError('Lista CSS de template inválida.');
    const descriptors=Object.getOwnPropertyDescriptors(input),keys=Reflect.ownKeys(descriptors);
    if(keys.length!==input.length+1 || keys.some(key=>typeof key!=='string' || key!=='length'&&!/^(0|[1-9]\d*)$/.test(key)))throw new ValidationError('Lista CSS deve conter somente dados densos.');
    const copied=[];
    for(let i=0;i<input.length;i++){const d=descriptors[i];if(!d?.enumerable||!Object.hasOwn(d,'value')||typeof d.value!=='string')throw new ValidationError('Lista CSS deve conter somente URLs.');copied.push(d.value);}
    input=copied;
  }
  const encoded=templateStyles(input);
  const values=encoded ? JSON.parse(encoded) : [];
  if (values.length>50) throw new ValidationError('Metadata de template aceita até 50 estilos CSS.');
  if(new TextEncoder().encode(JSON.stringify(values)).length>MAX_BYTES)throw new ValidationError('Metadata de template excede 64 KiB.');
  return values;
}
export function readTemplateMetadata(record = {}) {
  const parsed=parseStyles(ownDataValue(record,'styles'));
  if (!parsed || typeof parsed!=='object' || Array.isArray(parsed)) return {styles:cssList(parsed),definitions:[],layouts:[],metadataPresent:false};
  const value=parseJsonObject(parsed,{strict:true,field:'Metadata de template'});
  if(new TextEncoder().encode(JSON.stringify(value)).length>MAX_BYTES)throw new ValidationError('Metadata de template excede 64 KiB.');
  if (!Object.hasOwn(value,'format') || value.format!==FORMAT || !Object.hasOwn(value,'styles') || !Object.hasOwn(value,'paramDefinitions')) throw new ValidationError('Formato de metadata de template não suportado.');
  if (!Array.isArray(value.styles) || !Array.isArray(value.paramDefinitions)) throw new ValidationError('Metadata de template requer listas CSS e definições.');
  const layouts = Object.hasOwn(value, 'layouts') ? layoutCatalogEntries(value.layouts) : [];
  return {styles:cssList(value.styles),definitions:normalizeParamDefinitions(value.paramDefinitions),layouts,metadataPresent:true};
}
/** One existing Styles column holds CSS, declared parameters and the declared
 * layouts catalog (PLANO-R-01 §2.1); no schema migration. `layouts` undefined
 * preserves the catalog already present in `existing`; a supplied value
 * (including []) replaces it. The 64 KiB limit applies to the serialized
 * envelope as a whole: oversized input is REJECTED, never truncated. */
export function packTemplateMetadata(styles, definitions, existing, layouts) {
  const previous=parseStyles(existing);
  let retained={};
  if (previous && typeof previous==='object' && !Array.isArray(previous)) {
    readTemplateMetadata({styles:previous});
    retained=parseJsonObject(previous,{strict:true,field:'Metadata de template'});
  }
  const css=styles===undefined ? readTemplateMetadata({styles:existing}).styles : readTemplateMetadata({styles}).styles;
  const value={...retained,format:FORMAT,styles:css,paramDefinitions:normalizeParamDefinitions(definitions===undefined&&Object.hasOwn(retained,'paramDefinitions')?retained.paramDefinitions:definitions)};
  if (layouts !== undefined) {
    const entries = layoutCatalogEntries(layouts);
    if (entries.length) value.layouts = entries;
    else delete value.layouts; // catálogo vazio = pacote legado: a chave não é gravada
  }
  const encoded=JSON.stringify(value);
  if(new TextEncoder().encode(encoded).length>MAX_BYTES)throw new ValidationError('Metadata de template excede 64 KiB.');
  return encoded;
}
