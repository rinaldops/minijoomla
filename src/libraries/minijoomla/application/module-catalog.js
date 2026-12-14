/*
 * Catálogo administrativo dos tipos de módulo (equivalente funcional à
 * tela "Selecionar um tipo de módulo" do com_modules). Metadados e
 * parâmetros declarados são dados puros; o código de renderização dos
 * módulos continua em src/modules/ e não é importado pelo painel.
 */
import { BUILTIN_MODULE_KEYS } from './extension-input.js';
import { GENERATED_NATIVE_TYPES, GENERATED_ADVANCED_PARAMS } from './native-module-catalog.generated.js';
import { canonicalModuleKey } from './module-keys.js';
import { ValidationError } from '../core/contracts.js';
import { normalizeParamDefinitions, parseJsonObject } from './declared-params.js';

export const BUILTIN_MODULE_TYPES = Object.freeze(GENERATED_NATIVE_TYPES.map((type) => Object.freeze({ ...type, params: normalizeParamDefinitions(type.params) })));

// A chave canônica (docs/PLANO-PADRONIZACAO-NOMES.md, seção 3.1) é o nome da
// pasta do Joomla: a própria chave é a pasta em NATIVE_MODULE_PACKAGES.
// Menu (0.22.0) and breadcrumbs (0.24.0) are selectable admin types AND
// packages here — the entries come from BUILTIN_MODULE_TYPES now; the number
// of generated native manifests does not change. Histórico: as chaves
// persistidas antigas (kebab) continuam válidas pela tabela de
// correspondência (module-keys.js), aplicada em todas as entradas de dados.
export const NATIVE_MODULE_PACKAGES = Object.freeze([
  ...BUILTIN_MODULE_TYPES.map((type) => Object.freeze({ ...type, folder: type.key }))
]);

/*
 * Allowlist alinhada às 9 tags realmente aceitas pela validação do
 * serviço (admin-service.js, linha `headerTag inválida`) e pelo runtime
 * público (HEADER_TAGS em src/libraries/minijoomla/modules/dynamic-modules.js e
 * src/libraries/minijoomla/modules/content-runtime.js).
 *
 * Posicionamento do módulo (0.20.0): margens, alinhamento e largura dentro
 * da posição. Tudo opcional — vazio em tudo significa "sem invólucro", com
 * HTML idêntico ao das versões anteriores. As margens e a largura são
 * números validados (nunca texto livre no style inline); o alinhamento é
 * enumeração fechada.
 */
export const MODULE_ADVANCED_PARAMS = normalizeParamDefinitions(GENERATED_ADVANCED_PARAMS);

export const MODULE_CLASS_PATTERN = /^[a-zA-Z0-9_ -]{0,120}$/;

if (BUILTIN_MODULE_TYPES.length !== BUILTIN_MODULE_KEYS.length) throw new Error('Catálogo de módulos nativos desatualizado.');

/* Junta tipos nativos com módulos registrados (`type === 'Module'`), cujos
 * parâmetros vêm do manifesto persistido. A chave antiga `articles-featured`
 * pode existir como extensão registrada legada: o nome de exibição dela
 * prevalece sobre o nativo `mod_articles_featured`, mantendo o contrato
 * anterior de posse do tipo. */
export function moduleTypeCatalog(extensions = []) {
  if (!Array.isArray(extensions)) throw new ValidationError('Catálogo de módulos deve ser uma lista.');
  const registered = extensions.filter((row) => row?.type === 'Module').map((row) => {
    const manifest = parseJsonObject(row.manifestJson, { strict: true, field: 'manifestJson' });
    const params = normalizeParamDefinitions(manifest.params);
    return Object.freeze({ key: row.key, title: row.title || row.key, description: String(manifest.description ?? ''), params, builtin: false, enabled: row.enabled !== false, version: String(manifest.version ?? '') });
  });
  const legacyFeatured=registered.some(row=>row.key==='articles-featured');
  return [...BUILTIN_MODULE_TYPES.filter(row=>row.key!=='mod_articles_featured'||!legacyFeatured), ...registered.filter((row) => !BUILTIN_MODULE_KEYS.includes(row.key)||row.key==='articles-featured')];
}

export function findModuleType(catalog, key) {
  const canonical = canonicalModuleKey(key);
  return catalog.find((type) => type.key === canonical || type.key === key) ?? null;
}
