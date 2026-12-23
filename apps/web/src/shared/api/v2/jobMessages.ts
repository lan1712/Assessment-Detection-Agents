import type { JobBlocker } from './types.ts'

const retryMessages = {
  JUDGE_UNAVAILABLE: 'The judge is unavailable.',
  STATIC_UNAVAILABLE: 'Static analysis is unavailable.',
  SIMILARITY_UNAVAILABLE: 'The similarity service is unavailable.',
  AI_LIMIT_REACHED: 'The AI usage limit was reached.',
  PROCESSING_INTERRUPTED: 'Processing was interrupted.',
  STORAGE_UNAVAILABLE: 'Storage is temporarily unavailable.',
} satisfies Record<import('./types.ts').RetryReason, string>

const messages: Record<JobBlocker, string> = {
  ...retryMessages,
  AI_ACCESS_UNVERIFIED: 'AI access has not been verified.',
  AI_RESULT_UNCONFIRMED: 'The AI result must be checked before another attempt.',
  INPUT_REVIEW_REQUIRED: 'The sample input needs review.',
  EVIDENCE_INVALID: 'The assessment evidence is invalid.',
  PROCESSING_ERROR: 'Processing requires investigation.',
}

export const isRetryReason = (code: string) => typeof code === 'string' && Object.hasOwn(retryMessages, code)
export const isJobBlocker = (code: string) => typeof code === 'string' && Object.hasOwn(messages, code)

// Recovery actions come from the job state, never from the message.
export function jobMessage(code: string) {
  return Object.hasOwn(messages, code) ? messages[code as JobBlocker] : messages.PROCESSING_ERROR
}
