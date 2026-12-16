import assert from 'node:assert/strict';
import {
  applyComponentTypeMigration, assertComponentTypeMigrationConfirmed,
  hasComponentTypeConfirmation, inspectComponentTypeMigration
} from '../scripts/component-type-migration.js';
import { runDeploy } from './deploy-pages-scope.test.js';

export async function runComponentTypeMigrationTests() {
  const events = [];
  let state = {
    reason: 'incompatible', issues: ['choices'],
    field: { choices: ['Module', 'Plugin', 'LegacyChoice'] }
  };
  const probe = async () => { events.push('probe'); return structuredClone(state); };
  const preview = await inspectComponentTypeMigration({ probe });
  assert.deepEqual(preview.field.choices, ['Module', 'Plugin', 'LegacyChoice']);
  assert.deepEqual(events, ['probe'], 'prévia é somente leitura');
  assert.equal(hasComponentTypeConfirmation(['--version', '1.0.0', '--confirm-component-type']), true);
  assert.equal(hasComponentTypeConfirmation(['--confirm-component-types']), false);
  assert.throws(() => assertComponentTypeMigrationConfirmed(preview, false), /prévia somente leitura/);

  let writes = 0;
  await assert.rejects(() => applyComponentTypeMigration({
    initialProbe: preview, probe, confirmed: false,
    mergeChoices: async () => { writes += 1; }
  }), /confirmação explícita/);
  assert.equal(writes, 0, 'sem a confirmação específica não há MERGE');

  const result = await applyComponentTypeMigration({
    initialProbe: preview, confirmed: true, probe,
    mergeChoices: async (choices) => {
      events.push('merge');
      writes += 1;
      assert.deepEqual(choices, ['Module', 'Plugin', 'LegacyChoice', 'Component'], 'preserva opções legadas e acrescenta apenas Component');
      state = { reason: 'compatible', evidence: { choices } };
    }
  });
  assert.equal(result.reason, 'compatible', 'readback é obrigatório antes do sucesso');
  assert.deepEqual(events, ['probe', 'merge', 'probe']);
  assert.equal(writes, 1);

  await assert.rejects(() => inspectComponentTypeMigration({
    probe: async () => ({ reason: 'incompatible', issues: ['type', 'choices'], field: { choices: ['Module'] } })
  }), /além das opções/);
  await assert.rejects(() => applyComponentTypeMigration({
    initialProbe: preview, confirmed: true,
    probe: async () => ({ reason: 'incompatible', issues: ['choices'] }),
    mergeChoices: async () => { writes += 1; }
  }), /Readback Type recusou/);

  const missingConfirmation = await runDeploy(['--admin-only', '--skip-provision', '--activate-existing'], { componentType: 'legacy' });
  assert.notEqual(missingConfirmation.status, 0, 'deploy real recusa a coluna Type legada sem flag');
  assert.match(`${missingConfirmation.stdout}${missingConfirmation.stderr}`, /prévia somente leitura/);
  assert.equal(missingConfirmation.componentTypeMerges, 0, 'CLI sem confirmação não executa MERGE Type');
  assert.deepEqual(missingConfirmation.written, [], 'gate Type recusa antes de escrever páginas');
  const confirmedMigration = await runDeploy(['--admin-only', '--skip-provision', '--activate-existing', '--confirm-component-type'], { componentType: 'legacy' });
  assert.equal(confirmedMigration.status, 0, `CLI confirmou, mesclou e leu Type antes da publicação: ${confirmedMigration.stderr}`);
  assert.equal(confirmedMigration.componentTypeMerges, 1, 'CLI faz uma atualização específica das opções');
  assert.equal(confirmedMigration.componentTypeState, 'compatible', 'CLI só continua após readback de Type compatível');
  const typeMergeIndex = confirmedMigration.seen.findIndex((expression) => expression.includes(`fields/getbyinternalnameortitle('Type')`) && expression.includes('X-HTTP-Method') && expression.includes('MERGE'));
  const pageWriteIndex = confirmedMigration.seen.findIndex((expression) => expression.includes('X-HTTP-Method') && !expression.includes(`fields/getbyinternalnameortitle('Type')`));
  assert.ok(typeMergeIndex >= 0 && pageWriteIndex > typeMergeIndex, 'readback/migração Type precede a primeira publicação de página');
  assert.match(confirmedMigration.stdout, /prévia somente leitura da coluna Type: incompatível/);
  assert.match(confirmedMigration.stdout, /opção Component confirmada por readback estrito/);
  console.log('ok - migração Type: prévia somente leitura, confirmação específica, preservação de Choices e readback obrigatório');
}
