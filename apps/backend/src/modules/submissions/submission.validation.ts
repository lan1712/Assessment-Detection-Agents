import { createHash } from 'node:crypto';
import { TextDecoder } from 'node:util';

export type SubmissionLanguage = 'cpp' | 'python';
export type SubmissionPart = { fieldName: string; filename: string; bytes: Buffer } | { fieldName: string; value: string };
export type SubmissionInputErrorCode = 'INVALID_REQUEST' | 'INVALID_FILE_TYPE' | 'FILE_TOO_LARGE' | 'INVALID_SOURCE_CONTENT';

export class SubmissionInputError extends Error {
  readonly code: SubmissionInputErrorCode;
  constructor(code: SubmissionInputErrorCode) {
    super(code);
    this.name = 'SubmissionInputError';
    this.code = code;
  }
}

/** Called only after a bounded multipart parser has collected the exact raw file bytes.
 * No execution, filesystem write, DB mutation or filename-based language inference. */
export function prepareSubmissionSource(parts: readonly SubmissionPart[], language: SubmissionLanguage, limits: { maxFileBytes: number }) {
  if (!Number.isSafeInteger(limits.maxFileBytes) || limits.maxFileBytes < 1) throw new RangeError('Invalid file limit');
  const part = parts[0];
  if (parts.length !== 1 || !part || part.fieldName !== 'file' || !('bytes' in part) || !Buffer.isBuffer(part.bytes)) {
    throw new SubmissionInputError('INVALID_REQUEST');
  }
  const { filename, bytes } = part;
  const extension = language === 'cpp' ? '.cpp' : '.py';
  if (typeof filename !== 'string' || [...filename].length > 255 || filename.length <= extension.length || /[\x00-\x1f\x7f/\\]/u.test(filename) || !filename.endsWith(extension)) {
    throw new SubmissionInputError('INVALID_FILE_TYPE');
  }
  if (bytes.length > limits.maxFileBytes) throw new SubmissionInputError('FILE_TOO_LARGE');
  if (bytes.length === 0 || (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf)) {
    throw new SubmissionInputError('INVALID_SOURCE_CONTENT');
  }
  let source: string;
  try { source = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); }
  catch { throw new SubmissionInputError('INVALID_SOURCE_CONTENT'); }
  if (source.includes('\0') || /\r(?!\n)/u.test(source) || !Buffer.from(source, 'utf8').equals(bytes)) {
    throw new SubmissionInputError('INVALID_SOURCE_CONTENT');
  }
  return { original_filename: filename, language, source_code: source, source_sha256: createHash('sha256').update(bytes).digest('hex'), byte_size: bytes.length };
}
