import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export function runModulesSpfxTests() {
  const result = spawnSync(process.execPath, ['--test', 'tests/exemplos-spfx/*.test.js'], {
    cwd: fileURLToPath(new URL('../', import.meta.url)), encoding: 'utf8', timeout: 60000
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /(?:#|ℹ) fail 0/);
  assert.match(result.stdout, /(?:#|ℹ) skipped 0/);
  console.log('ok - canonical SPFx module behavior, CSS, manifests and bindings');
}
