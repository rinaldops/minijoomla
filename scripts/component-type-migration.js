export function hasComponentTypeConfirmation(argv) {
  return Array.isArray(argv) && argv.includes('--confirm-component-type');
}

export async function inspectComponentTypeMigration({ probe } = {}) {
  if (typeof probe !== 'function') throw new TypeError('probe deve ser uma função.');
  const result = await probe();
  if (result.reason === 'incompatible' && result.issues.some((issue) => issue !== 'choices')) {
    throw new Error(`Migração recusada: coluna Type incompatível além das opções (${result.issues.join(', ')}). Nenhuma alteração foi feita.`);
  }
  return result;
}

export function assertComponentTypeMigrationConfirmed(initialProbe, confirmed) {
  if (!initialProbe || (initialProbe.reason !== 'compatible' && confirmed !== true)) {
    throw new Error('Migração da opção Component requer confirmação explícita: revise a prévia somente leitura e repita com --confirm-component-type. Nenhuma escrita de schema ou página foi iniciada.');
  }
}

export async function applyComponentTypeMigration({ probe, mergeChoices, initialProbe, confirmed = false } = {}) {
  if (typeof probe !== 'function' || typeof mergeChoices !== 'function' || !initialProbe) throw new TypeError('Migração Type requer probe, mergeChoices e prévia.');
  assertComponentTypeMigrationConfirmed(initialProbe, confirmed);
  let current = initialProbe;
  if (current.reason === 'list-missing' || current.reason === 'field-missing') current = await probe();
  if (current.reason === 'list-missing') throw new Error('A lista MiniJoomlaExtensions não existe após o provisionamento.');
  if (current.reason === 'field-missing') throw new Error('Campo Type ausente após provisionamento genérico.');
  if (current.reason === 'incompatible') {
    const choices = current.field?.choices;
    if (!Array.isArray(choices) || !current.issues.every((issue) => issue === 'choices')) {
      throw new Error(`Coluna Type sem evidência segura para MERGE (${current.issues.join(', ')}).`);
    }
    if (!choices.includes('Component')) await mergeChoices([...choices, 'Component']);
  } else if (current.reason !== 'compatible') {
    throw new Error(`Estado Type não suportado: ${current.reason}.`);
  } else return current;
  const readback = await probe();
  if (readback.reason !== 'compatible') {
    throw new Error(`Readback Type recusou a migração (${readback.reason}${readback.issues ? `: ${readback.issues.join(', ')}` : ''}).`);
  }
  return readback;
}
