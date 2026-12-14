import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { prepareSubmissionSource, SubmissionInputError } from '../../src/modules/submissions/submission.validation.js';

const file = (filename: string, content: string | Buffer) => ({
  fieldName: 'file', filename, bytes: Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8')
});
const limits = { maxFileBytes: 256 * 1024 };
function rejects(parts: Parameters<typeof prepareSubmissionSource>[0], language: 'cpp' | 'python', code: string) {
  assert.throws(() => prepareSubmissionSource(parts, language, limits), (error: unknown) => error instanceof SubmissionInputError && error.code === code);
}

test('accepts exact UTF-8 source, including CRLF and non-ASCII; hash uses original bytes', () => {
  const source = '# tiếng Việt\r\nprint(1)\r\n';
  const input = file('main.py', source);
  const result = prepareSubmissionSource([input], 'python', limits);
  assert.deepEqual(result, { original_filename: 'main.py', language: 'python', source_code: source, source_sha256: createHash('sha256').update(input.bytes).digest('hex'), byte_size: input.bytes.length });
  assert.notEqual(result.source_sha256, prepareSubmissionSource([file('main.py', source.replaceAll('\r\n', '\n'))], 'python', limits).source_sha256);
});
test('accepts C++ and preserves malformed syntax for Judge to classify', () => {
  assert.equal(prepareSubmissionSource([file('main.cpp', 'int main( {')], 'cpp', limits).source_code, 'int main( {');
});
test('exactly one file part named file; no extra text or file fields', () => {
  rejects([], 'python', 'INVALID_REQUEST');
  rejects([file('a.py', '1'), file('b.py', '2')], 'python', 'INVALID_REQUEST');
  rejects([{ fieldName: 'extra', value: '1' }, file('a.py', '1')], 'python', 'INVALID_REQUEST');
  rejects([{ fieldName: 'file', value: '1' }], 'python', 'INVALID_REQUEST');
  rejects([{ ...file('a.py', '1'), fieldName: 'files' }], 'python', 'INVALID_REQUEST');
});
test('rejects unsupported extensions or mismatched assignment language', () => {
  for (const name of ['main.cpp', 'main.txt', 'main.py.exe']) rejects([file(name, 'x')], 'python', 'INVALID_FILE_TYPE');
  rejects([file('main.py', 'x')], 'cpp', 'INVALID_FILE_TYPE');
});
test('does not accept paths, control characters or filenames exceeding storage length', () => {
  for (const name of ['../main.py', 'a\\main.py', 'main\n.py', 'a'.repeat(253) + '.py']) rejects([file(name, 'x')], 'python', 'INVALID_FILE_TYPE');
});
test('accepts exact byte cap; rejects one byte over and uses configured limit', () => {
  const bytes = Buffer.alloc(limits.maxFileBytes, 97);
  assert.equal(prepareSubmissionSource([file('main.py', bytes)], 'python', limits).byte_size, bytes.length);
  rejects([file('main.py', Buffer.alloc(bytes.length + 1, 97))], 'python', 'FILE_TOO_LARGE');
  assert.throws(() => prepareSubmissionSource([file('main.py', 'é')], 'python', { maxFileBytes: 1 }), /FILE_TOO_LARGE/);
});
test('rejects empty, invalid UTF-8, BOM, NUL and lone CR without repairing bytes', () => {
  for (const content of ['', '\ufeffx', 'x\0y', 'x\ry', 'x\r', Buffer.from([0xc3, 0x28]), Buffer.from([0xed, 0xa0, 0x80])]) rejects([file('main.py', content)], 'python', 'INVALID_SOURCE_CONTENT');
});
test('keeps Unicode normalization distinct and does not trim source', () => {
  const a = prepareSubmissionSource([file('main.py', '  # é\n')], 'python', limits);
  const b = prepareSubmissionSource([file('main.py', '  # e\u0301\n')], 'python', limits);
  assert.notEqual(a.source_sha256, b.source_sha256);
  assert.equal(a.source_code, '  # é\n');
});
test('rejects invalid size configuration without accepting a file', () => {
  for (const maxFileBytes of [0, -1, NaN, Infinity, 1.5]) assert.throws(() => prepareSubmissionSource([file('main.py', 'x')], 'python', { maxFileBytes }), RangeError);
});
