import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { BUILTIN_MODULE_TYPES, MODULE_ADVANCED_PARAMS } from '../src/libraries/minijoomla/application/module-catalog.js';
import { metadataFromManifests, nativeModuleMetadata, serializeNativeModuleMetadata, assertNativeModuleArtifact, nativeModuleArtifact } from '../scripts/native-module-metadata.js';

export function runNativeModuleMetadataTests() {
  const result = nativeModuleMetadata();
  const expected = [...BUILTIN_MODULE_TYPES];
    assert.equal(result.types.length, 41, 'F2-c2: 17 originais + 9 CAMAP + mod_diagram + 14 SPFx (F2-c2)');
  assert.deepEqual(result.types, expected, 'XML preserves every catalog title, description, parameter and typed default');
  assert.deepEqual(result.advanced, MODULE_ADVANCED_PARAMS, 'XML preserves the complete shared advanced contract');
  // Snapshot of the complete F1a public catalog before the XML inversion.
  // F2-b: recomputado com os 9 CAMAP migrados (os 17 originais seguem
  // idênticos; o deepEqual acima prova a equivalência com BUILTIN).
  // F2-c1: recomputado com mod_diagram (mesma regra — o deepEqual acima
  // prova a equivalência; o pin acompanha a frente).
  assert.equal(createHash('sha256').update(JSON.stringify({ types: result.types, advanced: result.advanced })).digest('hex'), '7b35673a38d51afe4a4237cc7b38d6e310bb37ecc6d5fd135d0111002548475a', 'type ordering and all metadata pinned (17 F1a + 9 CAMAP + mod_diagram + 14 SPFx F2-c2)');
  assert.equal(serializeNativeModuleMetadata(), serializeNativeModuleMetadata(), 'serialization is deterministic');
  assertNativeModuleArtifact();
  assert.equal(nativeModuleArtifact(), readFileSync(new URL('../src/libraries/minijoomla/application/native-module-catalog.generated.js', import.meta.url), 'utf8'));

  const folder = 'mod_articles_latest';
  const bytes = readFileSync(new URL(`../src/modules/${folder}/${folder}.xml`, import.meta.url));
  const item = { folder, bytes };
  assert.throws(() => metadataFromManifests([item, item]), /duplicada/);
  assert.throws(() => metadataFromManifests([{ folder, bytes: '<extension' }]));
  const renamed = bytes.toString('utf8').replace('name="advanced"', 'name="other"');
  assert.throws(() => metadataFromManifests([{ folder, bytes: renamed }]), /Estrutura/);
  const alternateFolder = 'mod_articles_news';
  const alternate = readFileSync(new URL(`../src/modules/${alternateFolder}/${alternateFolder}.xml`, import.meta.url), 'utf8');
  const changedAdvanced = alternate.replace('name="moduleClass"', 'name="changedModuleClass"');
  assert.throws(() => metadataFromManifests([item, { folder: alternateFolder, bytes: changedAdvanced }]), /avançados divergentes/);
  assert.deepEqual(metadataFromManifests([item, { folder: alternateFolder, bytes: alternate }]), metadataFromManifests([{ folder: alternateFolder, bytes: alternate }, item]), 'input order does not change the catalog');
}
