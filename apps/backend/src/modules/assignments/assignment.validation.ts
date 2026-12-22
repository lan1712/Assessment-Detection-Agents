import type { AssignmentInput, AssignmentTestCase, RubricCriterion } from './assignment.types.js';

export function objectWithKeys(value: unknown, allowed: string[]): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).every(key => allowed.includes(key));
}

export function validTests(value: unknown): value is AssignmentTestCase[] {
  // Count/byte policy chưa chốt trong contract; dùng trần JSON 1 MiB hiện hữu.
  return Array.isArray(value) && value.every(item => objectWithKeys(item, ['input_text', 'expected_output', 'is_public'])
    && typeof item.input_text === 'string' && typeof item.expected_output === 'string' && typeof item.is_public === 'boolean');
}

export function validRubric(value: unknown): value is RubricCriterion[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 10) return false;
  const keys = new Set<string>();
  let cents = 0;
  for (const item of value) {
    if (!objectWithKeys(item, ['criterion_key', 'label', 'description', 'max_score'])
        || typeof item.criterion_key !== 'string' || !item.criterion_key.trim() || [...item.criterion_key].length > 64 || item.criterion_key !== item.criterion_key.trim()
        || typeof item.label !== 'string' || !item.label.trim() || [...item.label].length > 160
        || typeof item.description !== 'string' || Buffer.byteLength(item.description, 'utf8') > 65535
        || typeof item.max_score !== 'string' || !/^(?:[0-9](?:\.[0-9]{1,2})?|10(?:\.0{1,2})?)$/.test(item.max_score)) return false;
    // Cột criterion_key dùng utf8mb4_bin; phân biệt hoa/thường và dấu.
    const key = item.criterion_key;
    if (keys.has(key)) return false;
    keys.add(key);
    const [whole, fraction = ''] = item.max_score.split('.');
    const score = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
    if (score <= 0) return false;
    cents += score;
  }
  return cents === 1000 && keys.has('correctness');
}

export function validMetadata(body: Record<string, unknown>, partial: boolean): boolean {
  if (!partial && !['title', 'statement', 'language'].every(key => key in body)) return false;
  return (!('title' in body) || (typeof body.title === 'string' && !!body.title.trim() && [...body.title].length <= 255))
    && (!('statement' in body) || (typeof body.statement === 'string' && !!body.statement.trim() && [...body.statement].length <= 20000 && Buffer.byteLength(body.statement, 'utf8') <= 65535))
    && (!('language' in body) || body.language === 'cpp' || body.language === 'python')
    && (!('template_code' in body) || (typeof body.template_code === 'string' && Buffer.byteLength(body.template_code, 'utf8') <= 262144));
}

export function metadata(body: Record<string, unknown>, deadline: Date | null): Partial<AssignmentInput> {
  const result: Partial<AssignmentInput> = {};
  if ('title' in body) result.title = body.title as string;
  if ('statement' in body) result.statement = body.statement as string;
  if ('language' in body) result.language = body.language as AssignmentInput['language'];
  if ('template_code' in body) result.template_code = body.template_code as string;
  if ('deadline_at' in body) result.deadline_at = deadline;
  return result;
}
