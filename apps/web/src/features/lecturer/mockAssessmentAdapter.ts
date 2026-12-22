import type { MockLoadOptions } from './submissions/submissionReview.types.ts'

export async function resolveMock<T>(
  feature: string,
  options: MockLoadOptions,
  value: T,
  emptyValue: T,
): Promise<T> {
  await new Promise(resolve => setTimeout(resolve, Math.max(0, options.delayMs ?? 180)))
  if (options.scenario === 'error') throw new Error(`Synthetic mock error loading ${feature}.`)
  return options.scenario === 'empty' ? emptyValue : value
}
