import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { parseJoomlaManifest } from '../../src/libraries/minijoomla/application/joomla-manifest.js';
import { NATIVE_MODULE_STYLES } from '../../src/libraries/minijoomla/modules/native-module-loader.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

export const MIGRATED_MODULES = Object.freeze({
  mod_mj_hero: ['mod_articles_showcase', 'hero.css'],
  mod_mj_content_rollup: ['mod_content_rollup', 'content-rollup.css'],
  mod_mj_news: ['mod_news_feed', 'news.css'],
  mod_mj_news_banner: ['mod_news_banner', 'news-banner.css'],
  mod_mj_global_news: ['mod_news_external', 'global-news.css'],
  mod_mj_custom_links: ['mod_links_list', 'custom-links.css'],
  mod_mj_quick_links_grid: ['mod_links_grid', 'quick-links-grid.css'],
  mod_mj_quick_links_hierarchy: ['mod_links_tree', 'quick-links-hierarchy.css'],
  mod_mj_quick_links_pro: ['mod_links_styles', 'quick-links-pro.css'],
  mod_mj_enhanced_button: ['mod_button', 'enhanced-button.css'],
  mod_mj_glossary: ['mod_glossary', 'glossary.css'],
  mod_mj_birthdays: ['mod_birthdays', 'birthdays.css'],
  mod_mj_org_chart: ['mod_org_chart', 'org-chart.css'],
  mod_mj_group_viewer: ['mod_site_groups', 'group-viewer.css'],
  mod_mj_mermaid: ['mod_diagram', 'mermaid.css']
});

export function migratedPaths(legacyKey) {
  const [canonicalKey, cssName] = MIGRATED_MODULES[legacyKey] ?? [];
  if (!canonicalKey) throw new Error(`Módulo SPFx sem mapeamento de migração: ${legacyKey}`);
  return Object.freeze({
    legacyKey,
    canonicalKey,
    module: join(ROOT, 'src', 'modules', canonicalKey, `${canonicalKey}.js`),
    xml: join(ROOT, 'src', 'modules', canonicalKey, `${canonicalKey}.xml`),
    css: join(ROOT, 'src', 'media', canonicalKey, 'css', cssName),
    manifestPath: `modules/${canonicalKey}/${canonicalKey}.xml`
  });
}

/* These suites exercise module behavior against the canonical release assets.
 * Source-vs-migration byte comparisons intentionally live in the F2 audit
 * suites while originals remain available; they are not runtime module tests. */
export async function loadMigratedModule(legacyKey) {
  const paths = migratedPaths(legacyKey);
  const imported = await import(new URL(`../../src/modules/${paths.canonicalKey}/${paths.canonicalKey}.js`, import.meta.url).href);
  const xml = readFileSync(paths.xml, 'utf8');
  const module = imported.default ?? imported[Object.keys(imported).find((key) => key.endsWith('Module'))];
  if (module?.name !== paths.canonicalKey) throw new Error(`${paths.canonicalKey}: module.name não é a chave canônica`);
  const manifest = parseMigratedManifest(legacyKey, xml);
  return {
    ...paths,
    namespace: imported,
    module,
    xml,
    css: readFileSync(paths.css, 'utf8'),
    manifest
  };
}

export function parseMigratedManifest(legacyKey, xml, baseUrl = '/x/releases/0.25.0') {
  const { canonicalKey, manifestPath } = migratedPaths(legacyKey);
  return parseCanonicalManifest(xml, { baseUrl, manifestPath, canonicalKey });
}

export function basicFieldsXml(xml) {
  const basicStart = xml.indexOf('<fieldset name="basic"');
  const basicEnd = xml.indexOf('</fieldset>', basicStart);
  if (basicStart < 0 || basicEnd < 0) throw new Error('fieldset basic ausente');
  return xml.slice(basicStart, basicEnd);
}

// Native XML supplies parameters; the runtime catalog supplies CSS. Check the
// actual catalog and on-disk assets, rather than inventing XML media entries.
export function parseCanonicalManifest(xml, options) {
  const descriptor = parseJoomlaManifest(xml, options);
  const ownFields = new Set([...basicFieldsXml(xml).matchAll(/<field name="([^"]+)"/g)].map((match) => match[1]));
  const styles = (NATIVE_MODULE_STYLES[descriptor.key] ?? []).map(path => {
    const relative = path.replace(/^\.\.\/\.\.\/\.\.\//, '');
    readFileSync(join(ROOT, 'src', relative));
    return `${options.baseUrl.replace(/\/$/, '')}/${relative}`;
  });
  return { ...descriptor, styles, requiredFiles: [...descriptor.requiredFiles, ...styles.map(url => url.slice(options.baseUrl.replace(/\/$/, '').length + 1))], params: descriptor.params.filter(param => ownFields.has(param.name)), element: descriptor.key };
}
