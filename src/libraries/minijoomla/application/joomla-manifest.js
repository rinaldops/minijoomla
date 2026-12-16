import { parseXml } from '../../vendor/parse-xml/parse-xml.js';
import { ValidationError } from '../core/contracts.js';
import { extensionKey, templatePositions } from './extension-input.js';
import { normalizeParamDefinitions } from './declared-params.js';
import { packagePath, packageBase, packageAsset } from './package-path.js';
import { PLUGIN_GROUPS, componentRoutes, componentServices, componentRequires, componentAdminPages } from './extension-manifest.js';
import { layoutCatalogEntries } from './template-metadata.js';
export { packagePath, packageBase, packageAsset } from './package-path.js';

export const JOOMLA_PROFILE = 'joomla-xml-v1';
export const RUNTIME_NAMESPACE = 'urn:minijoomla:runtime:1';
export const MAX_MANIFEST_BYTES = 64 * 1024;
const BAD_NAMES = new Set(Object.getOwnPropertyNames(Object.prototype));
const unsupported = (message) => Object.assign(new ValidationError(message), { code: 'unsupported-extension' });
const children = (node, name) => (node?.children ?? []).filter((child) => child.type === 'element' && child.name === name);

function one(node, name, required = false) {
  const found = children(node, name);
  if (found.length > 1 || (required && !found.length)) throw new ValidationError(`XML: elemento ${name} ausente ou duplicado.`);
  return found[0];
}

function value(node, name, fallback = '') { return one(node, name)?.text?.trim() || fallback; }

function runtimeAttribute(node, name) {
  const values = Object.entries(node.attributes ?? {}).filter(([attribute]) => {
    const parts = attribute.split(':');
    if (parts.length !== 2 || parts[1] !== name || parts[0] === 'xmlns') return false;
    for (let current = node; current; current = current.parent) {
      const namespace = current.attributes?.[`xmlns:${parts[0]}`];
      if (namespace !== undefined) return namespace === RUNTIME_NAMESPACE;
    }
    throw new ValidationError(`XML: prefixo nao declarado (${parts[0]}).`);
  });
  if (values.length > 1) throw new ValidationError(`XML: atributo runtime duplicado (${name}).`);
  return values[0]?.[1];
}

export function manifestBytes(input) {
  if (typeof input === 'string') return new TextEncoder().encode(input);
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  throw new ValidationError('Conteudo do manifesto invalido.');
}

/*
 * Elementos do NAMESPACE RUNTIME (urn:minijoomla:runtime:1): o mesmo
 * mecanismo de resolução de prefixo do runtimeAttribute (reescrita mj:→rt:
 * continua válida pois o namespace declarado é o que decide). Usado pelo
 * perfil component (rotas/serviços/requires/admin) — dados puros.
 */
function runtimeChildren(node, name) {
  return (node?.children ?? []).filter((child) => {
    if (child.type !== 'element') return false;
    const parts = child.name.split(':');
    if (parts.length !== 2 || parts[1] !== name || parts[0] === 'xmlns') return false;
    for (let current = child; current; current = current.parent) {
      const namespace = current.attributes?.[`xmlns:${parts[0]}`];
      if (namespace !== undefined) return namespace === RUNTIME_NAMESPACE;
    }
    throw new ValidationError(`XML: prefixo nao declarado (${parts[0]}).`);
  });
}

/** Wrapper `one()` para elementos runtime: recusa duplicatas; ausente = undefined. */
function runtimeOne(node, name) {
  const found = runtimeChildren(node, name);
  if (found.length > 1) throw new ValidationError(`XML: elemento runtime duplicado (${name}).`);
  return found[0];
}

function param(field, { strictMetadata = false } = {}) {
  const a = field.attributes;
  if (strictMetadata && (typeof a.name !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(a.name)
    || (a.label !== undefined && a.label.length > 200) || (a.description !== undefined && a.description.length > 500))) {
    throw new ValidationError('XML: metadados de parametro requerem correcao explicita, sem normalizacao ou truncamento.');
  }
  if (!a.name || BAD_NAMES.has(a.name)) throw new ValidationError('XML: nome de parametro invalido ou reservado.');
  const runtimeType = runtimeAttribute(field, 'type');
  const type = runtimeType ?? ({ list: 'select', radio: 'select' }[a.type] ?? a.type ?? 'text');
  const options = children(field, 'option').map((option) => ({ value: option.attributes.value ?? '', label: option.text.trim() }));
  const boolean = a.type === 'radio' && !runtimeType && options.length === 2 && options.every((option) => ['0', '1'].includes(option.value)) && new Set(options.map((option) => option.value)).size === 2;
  const result = { name: a.name, type: boolean ? 'checkbox' : type, label: a.label || a.name };
  if (a.description !== undefined) result.description = a.description;
  if (a.default !== undefined) result.default = a.default;
  if (result.type === 'select') result.options = options;
  if (a.maxlength !== undefined) result.maxLength = Number(a.maxlength);
  if (result.type === 'number') for (const bound of ['min', 'max']) if (a[bound] !== undefined) result[bound] = a[bound];
  if (result.type === 'json') {
    result.valueType = runtimeAttribute(field, 'valueType');
    if (a.default !== undefined) {
      try { result.default = JSON.parse(a.default); } catch { throw new ValidationError(`XML: default JSON invalido (${a.name}).`); }
    }
  }
  if (a.multiple === 'true' || a.multiple === '1' || a.required === 'true' || a.required === '1' || a.addfieldpath || a.validate || a.filter || a.showon) throw unsupported(`Campo ${a.name} requer comportamento nao suportado.`);
  if (children(field, 'field').length || (field.children ?? []).some((child) => child.type === 'element' && child.name !== 'option')) throw unsupported('Estrutura de campo XML nao suportada.');
  return result;
}

/** Parse metadata only: neither XML references nor JavaScript are executed. */
export function parseJoomlaManifest(input, { baseUrl, manifestPath, strictMetadata = false } = {}) {
  const bytes = manifestBytes(input);
  if (bytes.byteLength > MAX_MANIFEST_BYTES) throw new ValidationError('XML excede 64 KiB.');
  let text, doc;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    doc = parseXml(text, { preserveDocumentType: true, preserveXmlDeclaration: true });
  } catch { throw new ValidationError('Manifesto XML invalido ou UTF-8 invalido.'); }
  const stack = [[doc, 0]];
  let nodes = 0;
  while (stack.length) {
    const [node, depth] = stack.pop();
    if (depth > 32 || ++nodes > 5000) throw new ValidationError('XML excede os limites de estrutura.');
    if (['doctype', 'pi'].includes(node.type)) throw unsupported('DTD, entidades externas e instrucoes de processamento nao sao suportadas.');
    if (node.type === 'xmldecl' && node.encoding && !/^utf-8$/i.test(node.encoding)) throw unsupported('Somente UTF-8 e suportado.');
    if (['scriptfile', 'sql'].includes(node.name)) throw unsupported('PHP, SQL e scripts de instalacao nao sao executados pelo MiniJoomla.');
    for (const child of node.children ?? []) stack.push([child, depth + 1]);
  }
  const root = doc.root;
  if (root?.name !== 'extension' || root.attributes.xmlns) throw new ValidationError('XML deve possuir raiz extension sem namespace padrao.');
  const extensionType = root.attributes.type;
  if (!['module', 'plugin', 'template', 'component'].includes(extensionType) || (extensionType === 'module' && (root.attributes.client ?? 'site') !== 'site'))
    throw unsupported('Perfil atual suporta modulos JavaScript de site, plugins, templates ou componentes.');
  const templateClient = extensionType === 'template' ? (root.attributes.client ?? 'site') : undefined;
  if (extensionType === 'template' && !['site', 'administrator'].includes(templateClient)) throw unsupported('Template XML requer client site ou administrator.');
  if (root.attributes.method !== undefined && !['install', 'upgrade'].includes(root.attributes.method)) throw new ValidationError('Metodo XML invalido.');
  const path = packagePath(manifestPath);
  let element, prefix, folder, group;
  if (extensionType === 'module') {
    const match = /^modules\/(mod_[a-z0-9_]+)\/\1\.xml$/.exec(path);
    if (!match) throw new ValidationError('Modulo deve usar modules/mod_nome/mod_nome.xml.');
    element = match[1];
    prefix = `modules/${element}/`;
  } else if (extensionType === 'plugin') {
    group = root.attributes.group;
    if (!PLUGIN_GROUPS.includes(group)) throw new ValidationError(`Plugin: group deve ser um de ${PLUGIN_GROUPS.join(', ')}.`);
    const match = /^plugins\/([a-z0-9_]+)\/([a-z0-9_]+)\/\2\.xml$/.exec(path);
    if (!match || match[1] !== group) throw new ValidationError('Plugin deve usar plugins/<group>/<nome>/<nome>.xml, com a pasta correspondendo ao group declarado.');
    element = match[2];
    folder = group;
    prefix = `plugins/${group}/${element}/`;
  } else if (extensionType === 'component') {
    // Perfil component (CONTRATO-COMPONENTES-EXTERNOS §2.1): a UNICA convencao
    // aceita e components/com_<elemento>/com_<elemento>.xml; entrypoint
    // <filename component="com_<elemento>"> apontando .m?js.
    const match = /^components\/(com_[a-z][a-z0-9_]{2,39})\/\1\.xml$/.exec(path);
    if (!match) throw new ValidationError('Componente deve usar components/com_nome/com_nome.xml.');
    element = match[1];
    prefix = `components/${element}/`;
  } else {
    const templateRoot = templateClient === 'administrator' ? 'administrator/templates' : 'templates';
    const match = new RegExp(`^${templateRoot.replace('/', '\\/')}\\/([a-z0-9][a-z0-9_-]*)\\/templateDetails\\.xml$`).exec(path);
    if (!match) throw new ValidationError(`Template ${templateClient} deve usar ${templateRoot}/<nome>/templateDetails.xml.`);
    element = match[1];
    prefix = `${templateRoot}/${element}/`;
  }
  const explicitElement = value(root, 'element');
  if (explicitElement && explicitElement !== element) throw new ValidationError('Elemento XML difere da pasta da extensao.');
  const files = one(root, 'files', true);
  let entry;
  if (extensionType === 'template') {
    const candidates = children(files, 'filename').filter((file) => packagePath(file.text.trim()) === 'index.js');
    if (candidates.length !== 1) throw new ValidationError('Template requer exatamente um filename index.js como entrypoint.');
    entry = 'index.js';
  } else {
    const entryAttribute = extensionType === 'module' ? 'module' : extensionType === 'component' ? 'component' : 'plugin';
    const entries = children(files, 'filename').filter((file) => file.attributes[entryAttribute] !== undefined);
    if (children(files, 'folder').some((folderEntry) => folderEntry.attributes[entryAttribute] !== undefined)) throw unsupported('Provider PHP nao e um entrypoint JavaScript.');
    if (entries.length !== 1 || entries[0].attributes[entryAttribute] !== element) throw new ValidationError('Entry point/atributo de extensao ausente ou divergente.');
    entry = packagePath(entries[0].text.trim());
  }
  if (!/\.m?js$/.test(entry)) throw unsupported('Extensao requer adaptador JavaScript; entrypoints PHP nao sao executaveis.');
  const version = value(root, 'version');
  if (!version || version.length > 40) throw new ValidationError('Versao XML ausente ou invalida.');
  const requiredFiles = children(files, 'filename').map((file) => `${prefix}${packagePath(file.text.trim())}`);
  const requiredFolders = children(files, 'folder').map((folderEntry) => `${prefix}${packagePath(folderEntry.text.trim())}/`);
  const styles = [];
  const media = one(root, 'media');
  if (media) {
    const destination = packagePath(media.attributes.destination || element);
    const mediaPrefix = `media/${destination}/`;
    for (const file of children(media, 'filename')) {
      const name = `${mediaPrefix}${packagePath(file.text.trim())}`;
      requiredFiles.push(name);
      if (name.endsWith('.css')) styles.push(packageAsset(baseUrl, name));
    }
    for (const folderEntry of children(media, 'folder')) requiredFolders.push(`${mediaPrefix}${packagePath(folderEntry.text.trim())}/`);
  }
  const config = one(root, 'config');
  const fields = config ? children(config, 'fields') : [];
  if (config && (config.children ?? []).some((node) => node.type === 'element' && node.name !== 'fields')) throw unsupported('Estrutura de configuracao XML nao suportada.');
  if (fields.some((field) => field.attributes.name !== 'params')) throw unsupported('Grupo de configuracao XML nao suportado.');
  const definitions = fields.flatMap((fieldGroup) => {
    if ((fieldGroup.children ?? []).some((node) => node.type === 'element' && !['field', 'fieldset'].includes(node.name))) throw unsupported('Parametros XML aninhados nao sao suportados.');
    for (const set of children(fieldGroup, 'fieldset')) if ((set.children ?? []).some((node) => node.type === 'element' && node.name !== 'field')) throw unsupported('Fieldsets XML aninhados nao sao suportados.');
    return [...children(fieldGroup, 'field'), ...children(fieldGroup, 'fieldset').flatMap((set) => children(set, 'field'))].map(field => param(field, { strictMetadata }));
  });
  const params = normalizeParamDefinitions(definitions);
  const key = extensionKey(runtimeAttribute(root, 'key') ?? element);
  const title = value(root, 'name', element);
  const description = value(root, 'description');
  const author = value(root, 'author');
  if (title.length > 200 || description.length > 1000 || author.length > 200) throw new ValidationError('Metadados XML excedem o tamanho permitido.');
  const entryPointUrl = packageAsset(baseUrl, `${prefix}${entry}`);
  if (extensionType === 'component') {
    /*
     * Perfil component (CONTRATO-COMPONENTES-EXTERNOS §§2.1/3): rotas, serviços,
     * dependências e páginas administrativas são declaradas em elementos do
     * NAMESPACE RUNTIME (xmlns:mj="urn:minijoomla:runtime:1") — o MESMO usado
     * para mj:key/mj:type. Dados puros: nada é executado aqui. O path declarado
     * é o identificador da rota (DISTINTO do nome da view; persistido
     * literalmente no ManifestJson e nos itens de menu).
     */
    const routesNode = runtimeOne(root, 'routes');
    if (routesNode) {
      // <mj:routes> só aceita <mj:route>; qualquer outro elemento é recusado.
      const extras = (routesNode.children ?? []).filter((node) => node.type === 'element' && !runtimeChildren(routesNode, 'route').includes(node));
      if (extras.length) throw unsupported('Estrutura de rotas XML nao suportada.');
    }
    const declaredRoutes = runtimeChildren(routesNode, 'route').map((node) => {
      const routePath = (node.attributes.path ?? '').trim();
      const view = (node.attributes.view ?? '').trim();
      const menu = node.attributes.menu === 'true' || node.attributes.menu === '1';
      if (!routePath || !view) throw new ValidationError('XML: rota de componente requer path e view.');
      return { path: routePath, view, menu };
    });
    const routes = componentRoutes(declaredRoutes);
    const servicesNode = runtimeOne(root, 'services');
    if (servicesNode) {
      const extras = (servicesNode.children ?? []).filter((node) => node.type === 'element' && !runtimeChildren(servicesNode, 'service').includes(node));
      if (extras.length) throw unsupported('Estrutura de servicos XML nao suportada.');
    }
    const declaredServices = runtimeChildren(servicesNode, 'service').map((node) => {
      const id = (node.attributes.id ?? '').trim();
      const api = node.attributes.api;
      if (!id) throw new ValidationError('XML: servico requer id.');
      return { id, api };
    });
    const services = componentServices(declaredServices);
    const requiresNode = runtimeOne(root, 'requires');
    if (requiresNode) {
      const extras = (requiresNode.children ?? []).filter((node) => node.type === 'element' && !runtimeChildren(requiresNode, 'require').includes(node));
      if (extras.length) throw unsupported('Estrutura de requires XML nao suportada.');
    }
    const declaredRequires = runtimeChildren(requiresNode, 'require').map((node) => {
      const serviceId = (node.attributes.service ?? '').trim();
      const api = node.attributes.api;
      const required = node.attributes.required === 'true' || node.attributes.required === '1';
      if (!serviceId) throw new ValidationError('XML: require requer service.');
      return { service: serviceId, api, required };
    });
    const requires = componentRequires(declaredRequires, services);
    const adminNode = runtimeOne(root, 'admin');
    if (adminNode) {
      const extras = (adminNode.children ?? []).filter((node) => node.type === 'element' && !runtimeChildren(adminNode, 'page').includes(node));
      if (extras.length) throw unsupported('Estrutura de admin XML nao suportada.');
    }
    const declaredAdminPages = runtimeChildren(adminNode, 'page').map((node) => {
      const id = (node.attributes.id ?? '').trim();
      const pageTitle = (node.text ?? '').trim();
      if (!id || !pageTitle) throw new ValidationError('XML: pagina admin requer id e texto de titulo.');
      return { id, title: pageTitle };
    });
    const adminPages = componentAdminPages(declaredAdminPages);
    const identity = `component:site::${element}`;
    const metadata = { version, description, author, params, styles: [...styles],
      element, routes: routes.map((route) => ({ path: route.path, view: route.view, menu: route.menu })),
      services: services.map((service) => ({ id: service.id, api: service.api })),
      requires: requires.map((require) => ({ service: require.service, api: require.api, required: require.required })),
      adminPages: adminPages.map((page) => ({ id: page.id, title: page.title })),
      miniJoomla: { profile: JOOMLA_PROFILE, key, identity, element, client: 'site', group: '', manifestPath: path, baseUrl: packageBase(baseUrl) } };
    return Object.freeze({ key, title, type: 'Component', version, identity, element, entryPointUrl,
      styles: Object.freeze(styles), params, routes, services, requires, adminPages,
      requiredFiles: Object.freeze([...new Set(requiredFiles)]), requiredFolders: Object.freeze([...new Set(requiredFolders)]), manifestJson: JSON.stringify(metadata) });
  }
  if (extensionType === 'template') {
    const identity = `template:${templateClient}::${element}`;
    const positionsNode = one(root, 'positions');
    const declaredPositions = children(positionsNode, 'position').map((node) => node.text.trim());
    if (!declaredPositions.length) throw new ValidationError('Template requer ao menos uma posicao declarada em <positions>.');
    const positions = JSON.parse(templatePositions(declaredPositions));
    // Catálogo declarativo de layouts (PLANO-R-01 §2.1): <layouts> opcional com
    // <layout target="..." name="...">Rótulo</layout>; dados puros, o mesmo
    // contrato { target, name, label } do manifesto JSON e do envelope.
    // Sem <layouts> o template legado tem layoutCatalog vazio.
    const layoutsNode = one(root, 'layouts');
    if (layoutsNode && (layoutsNode.children ?? []).some((node) => node.type === 'element' && node.name !== 'layout')) {
      throw unsupported('Estrutura de layouts XML nao suportada.');
    }
    const declaredLayouts = children(layoutsNode, 'layout').map((node) => {
      const { target, name } = node.attributes;
      const label = (node.text ?? '').trim();
      if (!target || !name || !label) throw new ValidationError('XML: layout requer target, name e label.');
      return { target, name, label };
    });
    const layoutCatalog = layoutCatalogEntries(declaredLayouts);
    return Object.freeze({ key, title, type: 'Template', version, identity, element, client: templateClient, entryPointUrl,
      styles: Object.freeze(styles), positions: Object.freeze(positions), paramDefinitions: params, layoutCatalog,
      requiredFiles: Object.freeze([...new Set(requiredFiles)]), requiredFolders: Object.freeze([...new Set(requiredFolders)]) });
  }
  const identity = extensionType === 'module' ? `module:site::${element}` : `plugin:${group}::${element}`;
  const metadata = { version, description, author: value(root, 'author'), params,
    miniJoomla: { profile: JOOMLA_PROFILE, key, identity, element, client: 'site', group: folder ?? '', manifestPath: path, baseUrl: packageBase(baseUrl) } };
  const result = { key, title, type: extensionType === 'module' ? 'Module' : 'Plugin', version, identity, element, entryPointUrl,
    styles: Object.freeze(styles), params, requiredFiles: Object.freeze([...new Set(requiredFiles)]),
    requiredFolders: Object.freeze([...new Set(requiredFolders)]), manifestJson: JSON.stringify(metadata) };
  if (extensionType === 'plugin') result.group = folder;
  return Object.freeze(result);
}
