import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  delivery,
  deliveryId,
  queueFor,
  cents,
  correctness,
  mockOrigin,
  serviceOrigin
} from '../../src/processing/policy.js';

test('Redis receives only immutable job coordinates, never source or credentials', () => {
  const job = { id: 'job', generation: 1, fencing_token: 9007199254740993n, source_code: 'private' };
  const msg = delivery(job);
  assert.deepEqual(msg, { job_id: 'job', generation: 1, expected_fence: '9007199254740993' });
  assert.match(deliveryId(msg), /^[0-9a-f]{64}$/);
  assert.notEqual(deliveryId(msg), deliveryId({ ...msg, generation: 2 }));
  assert.notEqual(deliveryId(msg), deliveryId({ ...msg, expected_fence: '1' }));
  assert.equal(queueFor.SIMILARITY, queueFor.ASSESS);
  assert.equal(new Set(Object.values(queueFor)).size, 3);
});
test('correctness from equal-weight tests, rounded once in cents', () => {
  assert.equal(correctness(1, 3, '5.00'), '1.67');
  assert.equal(correctness(1, 8, '5.00'), '0.63');
  assert.throws(() => correctness(4, 3, '6.00'));
  assert.throws(() => correctness(0, 0, '6.00'));
  for (const value of ['10.01', '-1.00', '1.009', 'abc']) assert.throws(() => cents(value));
});
test('only explicit HTTP mock origins on local ports', () => {
  assert.equal(mockOrigin('http://127.0.0.1:8011'), 'http://127.0.0.1:8011');
  for (const url of ['https://example.org', 'http://127.0.0.1:99/x', 'http://user@127.0.0.1:99']) {
    assert.throws(() => mockOrigin(url));
  }
});
test('serviceOrigin enforces local HTTP in MOCK mode and allows internal/WSL endpoints in SANDBOX mode', () => {
  assert.equal(serviceOrigin('http://127.0.0.1:8011', true), 'http://127.0.0.1:8011');
  assert.throws(() => serviceOrigin('http://172.25.16.1:8011', true));
  assert.equal(serviceOrigin('http://172.25.16.1:8011', false), 'http://172.25.16.1:8011');
  assert.equal(serviceOrigin('https://judge.internal.local', false), 'https://judge.internal.local');
  assert.throws(() => serviceOrigin('http://172.25.16.1:8011/v1', false));
});