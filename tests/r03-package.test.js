import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { CONTRIBUTOR_FILES, stageContributor } from '../scripts/stage-contributor.js';
import { stageRelease } from '../scripts/stage-release.js';
import { TEST_SUITES } from './run-tests.js';
import { fileURLToPath } from 'node:url';

const R03_SUITES = [
  ['r03-item-versions.test.js', 'runR03ItemVersionsTests'],
  ['r03-article-history.test.js', 'runR03ArticleHistoryTests'],
  ['r03-article-history-page.test.js', 'runR03ArticleHistoryPageTests'],
  ['r03-admin-integration.test.js', 'runR03AdminIntegrationTests']
];
const R03_PACKAGE_FILES = [
  'src/administrator/components/com_minijoomla/article-history-page.js',
  'src/libraries/minijoomla/application/article-history-service.js',
  'src/libraries/minijoomla/infrastructure/sharepoint-item-versions.js',
  'tests/fixtures/r03/r03-typed-fixture.sanitized.json',
  'tests/fixtures/r03/r03-versions-fixture.sanitized.json',
  ...R03_SUITES.map(([file]) => `tests/${file}`)
];

export async function runR03PackageTests() {
  const r03Suites = TEST_SUITES.filter(({ file }) => file.startsWith('r03-') && file.endsWith('.test.js') && file !== 'r03-package.test.js');
  assert.deepEqual(r03Suites.map(({ file, entryPoint, requiresSPMiddle }) => [file, entryPoint, requiresSPMiddle]), R03_SUITES.map(([file, entryPoint], index) => [file, entryPoint, index === 1 || index === 3]));
  assert.deepEqual(TEST_SUITES.filter(({ file }) => file.startsWith('r03-') && file.endsWith('.test.js') && file !== 'r03-package.test.js' && !r03Suites.some(suite => suite.file === file)).map(({ file }) => file), []);
  for (const path of [...R03_PACKAGE_FILES, 'tests/r03-package.test.js']) assert.ok(CONTRIBUTOR_FILES.includes(path), `Contributor source package must include ${path}`);
  assert.ok(!CONTRIBUTOR_FILES.some((path) => path.startsWith('tmp/')), 'Sanitized R03 fixtures are permanent test inputs, never tmp artifacts');
  assert.ok(!R03_PACKAGE_FILES.some((path) => /(?:\.env|credentials?|tokens?|\.pem|\.key)$/i.test(path)));

  // Stage the actual contributor selection; its tree deliberately has no
  // tmp/roadmap. Two local suites run there; service/integration suites remain
  // explicit SPMIDDLE integrations because of their actual dependency closure.
  const stageBase = mkdtempSync(join(fileURLToPath(new URL('../tmp/', import.meta.url)), 'r03-contributor-'));
  try {
    const stagedContributor = stageContributor({ output: join(stageBase, 'package') });
    const stagedRunner = join(stagedContributor.output, 'tests', 'run-tests.js');
    const selection = JSON.stringify(R03_SUITES.map(([file]) => file));
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
      import { TEST_SUITES, runTestSuites } from ${JSON.stringify(new URL(`file:///${stagedRunner.replace(/\\/g, '/')}`).href)};
      const selected = TEST_SUITES.filter(({ file }) => ${selection}.includes(file));
      runTestSuites({ suites: selected }).then(summary => {
        if (summary.passed !== 2 || summary.skipped !== 2 || summary.failed) process.exitCode = 1;
      }).catch(error => { console.error(error); process.exitCode = 1; });
    `], { cwd: stagedContributor.output, encoding: 'utf8', timeout: 120000, maxBuffer: 4 * 1024 * 1024 });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /Suites: 2 passed, 2 skipped, 0 failed/);
    assert.equal((result.stdout.match(/^SKIP - /gm) ?? []).length, 2);
    for (const file of ['r03-article-history.test.js', 'r03-admin-integration.test.js']) {
      assert.ok(result.stdout.includes(`SKIP - ${file}: optional SPMIDDLE integration; ../SPMIDDLE is absent`), `Only the missing SPMIDDLE sibling may skip ${file}`);
    }
    assert.ok(!result.stdout.includes('tmp/roadmap'));
  } finally {
    rmSync(stageBase, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
  }

  if (existsSync(fileURLToPath(new URL('../../SPMIDDLE/', import.meta.url))) && !process.env.MINIJOOMLA_RUNNER_FIXTURE) {
    const integration = spawnSync(process.execPath, ['--input-type=module', '-e', `
      import { TEST_SUITES, runTestSuites } from ${JSON.stringify(new URL('./run-tests.js', import.meta.url).href)};
      runTestSuites({ suites: TEST_SUITES.filter(({ file }) => ${JSON.stringify(R03_SUITES.filter(([,], index) => index === 1 || index === 3).map(([file]) => file))}.includes(file)) })
        .then(summary => { if (summary.passed !== 2 || summary.failed) process.exitCode = 1; })
        .catch(error => { console.error(error); process.exitCode = 1; });
    `], { cwd: fileURLToPath(new URL('../', import.meta.url)), encoding: 'utf8', timeout: 120000, maxBuffer: 4 * 1024 * 1024 });
    assert.ifError(integration.error);
    assert.equal(integration.status, 0, integration.stdout + integration.stderr);
    assert.match(integration.stdout, /Suites: 2 passed, 0 skipped, 0 failed/);
  }

  // Explicit sourceRoot feature fixture: prove the site-only graph starts at
  // the public entry and cannot pull the administrative R03 closure. This gate
  // deliberately does not depend on SPMIDDLE packages, host snippets, or a
  // full release checkout; those are covered by their own release integration.
  const tmpRoot = fileURLToPath(new URL('../tmp/', import.meta.url));
  mkdirSync(tmpRoot, { recursive: true });
  const temporary = mkdtempSync(join(tmpRoot, 'r03-package-'));
  try {
    const source = join(temporary, 'source');
    const packages = join(temporary, 'packages');
    const put = (path, contents) => {
      const destination = join(source, path);
      mkdirSync(join(destination, '..'), { recursive: true });
      writeFileSync(destination, contents);
    };
    put('index.js', "export { mountMiniJoomlaSite } from './libraries/minijoomla/composition/mountMiniJoomlaSite.js';\n");
    put('libraries/minijoomla/composition/mountMiniJoomlaSite.js', 'export function mountMiniJoomlaSite() {}\n');
    put('administrator/components/com_minijoomla/app.js', "import './article-history-page.js';\n");
    put('administrator/components/com_minijoomla/article-history-page.js', "import '../../../libraries/minijoomla/application/article-history-service.js';\n");
    put('libraries/minijoomla/application/article-history-service.js', "import '../infrastructure/sharepoint-item-versions.js';\n");
    put('libraries/minijoomla/infrastructure/sharepoint-item-versions.js', 'export function createSharePointItemVersionsPort() {}\n');
    mkdirSync(packages, { recursive: true });
    const staged = stageRelease({ version: '0.0.0', output: join(temporary, 'site'), target: 'site', sourceRoot: source, spmiddleRoot: packages });
    assert.ok(staged.manifest.files.every(({ path }) => !path.startsWith('administrator/')));
    assert.ok(!staged.manifest.files.some(({ path }) => path === 'libraries/minijoomla/application/article-history-service.js'));
    assert.ok(!staged.manifest.files.some(({ path }) => path === 'libraries/minijoomla/infrastructure/sharepoint-item-versions.js'));
    assert.ok(!staged.manifest.files.some(({ path }) => path === 'libraries/minijoomla/composition/createMiniJoomlaAdminApp.js'));
  } finally {
    rmSync(temporary, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
  }
  console.log('R03 package checks: 2 standalone suites pass without roadmap tmp; SPMIDDLE suites skip only when sibling is absent; explicit sourceRoot site-only feature fixture excludes admin/history closure.');
}

if (process.argv[1] && import.meta.url === new URL(`file:///${process.argv[1].replace(/\\/g, '/')}`).href) await runR03PackageTests();
