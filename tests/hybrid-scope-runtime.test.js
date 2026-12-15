import assert from 'node:assert/strict';
import { createApplication } from '../src/libraries/minijoomla/index.js';

export function runHybridScopeRuntimeTests() {
  let reads = 0;
  for (const scope of ['header', 'footer', 'invalid']) {
    const documentRef = { body: { innerHTML: 'host content' } };
    assert.throws(() => createApplication({ scope, autoStart: false, documentRef,
      adapter: { listMenus: async () => { reads++; return []; } },
      onPageRendered: () => assert.fail('retired scopes cannot report a successful render')
    }), /Escopos parciais foram aposentados/);
    assert.equal(documentRef.body.innerHTML, 'host content');
  }
  assert.equal(reads, 0);
  console.log('ok - retired partial scopes reject before reads, host DOM changes or R06 callbacks');
}
