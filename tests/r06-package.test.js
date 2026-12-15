import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CONTRIBUTOR_FILES, stageContributor, verifyContributorStage } from '../scripts/stage-contributor.js';
import { TEST_SUITES } from './run-tests.js';

const PROJECT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const R06_SUITES = [
  ['r06-visit-tracker.test.js', 'runR06VisitTrackerTests', false],
  ['r06-article-read-tracker.test.js', 'runR06ArticleReadTrackerTests', false],
  ['r06-visits-query.test.js', 'runR06VisitsQueryTests', false],
  ['r06-visits-adapter.test.js', 'runR06VisitsAdapterTests', true],
  ['r06-visits-composition.test.js', 'runR06VisitsCompositionTests', false],
  ['r06-host-opt-in.test.js', 'runR06HostOptInTests', false],
  ['r06-post-render-hook.test.js', 'runR06PostRenderHookTests', true]
];
const R06_FILES = [
  'src/libraries/minijoomla/application/article-read-tracker.js',
  'src/libraries/minijoomla/application/visit-tracker.js',
  'src/libraries/minijoomla/application/visits-query.js',
  'src/libraries/minijoomla/composition/createMiniJoomlaVisits.js',
  'src/libraries/minijoomla/infrastructure/sharepoint-visits-adapter.js',
  'tests/fixtures/r06/visits-adapter.sanitized.json',
  ...R06_SUITES.map(([file]) => `tests/${file}`),
  'tests/r06-package.test.js'
];

export async function runR06PackageTests() {
  const suites = TEST_SUITES.filter(({ file }) => file.startsWith('r06-') && file.endsWith('.test.js') && file !== 'r06-package.test.js');
  assert.deepEqual(suites.map(({ file, entryPoint, requiresSPMiddle }) => [file, entryPoint, requiresSPMiddle]), R06_SUITES);
  assert.deepEqual(TEST_SUITES.filter(({ file }) => file.startsWith('r06-') && file.endsWith('.test.js') && file !== 'r06-package.test.js' && !suites.some(suite => suite.file === file)).map(({ file }) => file), []);
  for (const path of R06_FILES) assert.ok(CONTRIBUTOR_FILES.includes(path), `Contributor source package must include ${path}`);
  for (const path of ['LICENSE.md', 'docs/licenses/GPL-2.0.txt', 'package.json']) {
    assert.ok(CONTRIBUTOR_FILES.includes(path), `Contributor selection retains project license metadata: ${path}`);
  }
  assert.equal(JSON.parse(readFileSync(join(PROJECT, 'package.json'), 'utf8')).license, 'GPL-2.0-or-later');
  assert.ok(!R06_FILES.some(path => /(?:\.env|credentials?|tokens?|\.pem|\.key)$/i.test(path)));
  const publicEntry = readFileSync(join(PROJECT, 'src/index.js'), 'utf8');
  const publicComposition = readFileSync(join(PROJECT, 'src/libraries/minijoomla/composition/createMiniJoomlaSiteApplication.js'), 'utf8');
  assert.doesNotMatch(publicEntry, /createMiniJoomlaVisits|visit-tracker|visits-query/);
  assert.doesNotMatch(publicComposition, /createMiniJoomlaVisits/,
    'Public composition must not eagerly import the opt-in tracker');
  assert.match(publicComposition, /onPageRendered: options\.onPageRendered/,
    'The public composition forwards only the optional injected hook');

  // A contributor stage must include the package surfaces, preserve bytes, and
  // execute the six R06 tests without relying on tmp/roadmap or site runtime.
  const tmp = join(PROJECT, 'tmp');
  mkdirSync(tmp, { recursive: true });
  const base = mkdtempSync(join(tmp, 'r06-package-'));
  try {
    const stage = stageContributor({ output: join(base, 'contributor') });
    const manifest = verifyContributorStage({ output: stage.output });
    for (const path of R06_FILES) {
      const entry = manifest.files.find(item => item.path === path);
      assert.ok(entry, `staged manifest includes ${path}`);
      assert.equal(readFileSync(join(stage.output, path)).length, entry.bytes);
    }
    assert.ok(!existsSync(join(stage.output, 'tmp', 'roadmap')));

    const runner = join(stage.output, 'tests', 'run-tests.js');
    const selected = JSON.stringify(R06_SUITES.map(([file]) => file));
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
      import { TEST_SUITES, runTestSuites } from ${JSON.stringify(new URL(`file:///${runner.replace(/\\/g, '/')}`).href)};
      const selected = TEST_SUITES.filter(({ file }) => ${selected}.includes(file));
      runTestSuites({ suites: selected }).then(summary => {
        if (summary.passed !== 5 || summary.skipped !== 2 || summary.failed) process.exitCode = 1;
      }).catch(error => { console.error(error); process.exitCode = 1; });
    `], { cwd: stage.output, encoding: 'utf8', timeout: 120000, maxBuffer: 4 * 1024 * 1024 });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /Suites: 5 passed, 2 skipped, 0 failed/);
    assert.equal((result.stdout.match(/^SKIP - /gm) ?? []).length, 2);
    assert.ok(result.stdout.includes('SKIP - r06-post-render-hook.test.js: optional SPMIDDLE integration; ../SPMIDDLE is absent'));
    assert.ok(result.stdout.includes('SKIP - r06-visits-adapter.test.js: optional SPMIDDLE integration; ../SPMIDDLE is absent'));

    const source = join(base, 'source');
    const releaseRoot = join(base, 'site-release');
    const packages = join(base, 'packages');
    const put = (path, data) => {
      const target = join(source, path);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, data);
    };
    // The actual public entry graph today does not import the opt-in R06
    // composition; demonstrate source-only site closure is consequently inert.
    put('index.js', "export { mountMiniJoomlaSite } from './libraries/minijoomla/composition/mountMiniJoomlaSite.js';\n");
    put('libraries/minijoomla/composition/mountMiniJoomlaSite.js', "export async function mountMiniJoomlaSite() {}\n");
    for (const path of R06_FILES.slice(0, 5)) {
      const sourcePath = path.slice('src/'.length);
      const target = join(source, sourcePath);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, readFileSync(join(PROJECT, path)));
    }
    mkdirSync(packages, { recursive: true });
    const { stageRelease } = await import('../scripts/stage-release.js');
    const site = stageRelease({ version: '0.0.0', output: releaseRoot, target: 'site', sourceRoot: source, spmiddleRoot: packages });
    assert.ok(site.manifest.files.every(({ path }) => !path.startsWith('administrator/')));
    assert.ok(!site.manifest.files.some(({ path }) => path.includes('createMiniJoomlaVisits') || path.includes('spmiddle-visits')));
    console.log('R06 package checks: contributor includes all five runtime modules, six suites, and sanitized fixture; optional adapter skips only with absent SPMIDDLE; public site fixture remains inert and excludes the R06 closure.');
  } finally {
    rmSync(base, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await runR06PackageTests();
