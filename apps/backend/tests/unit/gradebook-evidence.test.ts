import test from 'node:test';
import assert from 'node:assert/strict';
import { evidenceRefs } from '../../src/modules/gradebook/gradebook.data.js';

test('Worker aggregate references retain their scope and disclose no private evidence', () => {
  assert.deepEqual(evidenceRefs(['sandbox', 'static', 'source', 'similarity', 'problem', 'rubric']), [
    { kind: 'SANDBOX_TEST', reference: 'sandbox' },
    { kind: 'STATIC_METRIC', reference: 'static' },
    { kind: 'SOURCE_LINE', reference: 'source' },
    { kind: 'SIMILARITY_LINE', reference: 'similarity' }
  ]);
  const existing = { kind: 'SOURCE_LINE', reference: 'L3' };
  assert.deepEqual(evidenceRefs([existing, 'static']), [existing, { kind: 'STATIC_METRIC', reference: 'static' }]);
});
test('Unknown Worker references and invalid public references stay blocked', () => {
  for (const value of [['raw-log'], ['__proto__'], ['constructor'], Array(11).fill('static'),
    [{kind: 'STATIC_METRIC', reference: 's'.repeat(129)}]]) {
    assert.throws(() => evidenceRefs(value), /Invalid evidence references/);
  }
});
