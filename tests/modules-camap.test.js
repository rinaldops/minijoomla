import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const CASES = [
  ['hero', 'runHeroTests'], ['feature-band', 'runFeatureBandTests'],
  ['mission', 'runMissionTests'], ['category-cards', 'runCategoryCardsTests'],
  ['news-band', 'runNewsBandTests'], ['links-band', 'runLinksBandTests'],
  ['footer', 'runFooterTests'], ['page-toc', 'runPageTocTests'],
  ['page-header', 'runPageHeaderTests']
];
export async function runModulesCamapTests() {
  const failures = [];
  for (const [name, entry] of CASES) {
    try {
      const module = await import(`./modules/camap/${name}/${name}.test.js`);
      assert.equal(typeof module[entry], 'function');
      await module[entry]();
      console.log(`ok - canonical CAMAP ${name}`);
    } catch (error) { failures.push(new Error(`${name}: ${error.message}`, { cause: error })); }
  }
  if (failures.length) throw new AggregateError(failures, 'CAMAP behavioral coverage failed');
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) await runModulesCamapTests();
