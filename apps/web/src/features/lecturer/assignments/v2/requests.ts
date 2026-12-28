import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, readError } from '../../../../shared/api/errors.ts'
import { InputError } from './model.ts'

export function useAction() {
  const lock = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function run(action: () => Promise<void>) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try { await action() }
    catch (cause) { setError(message(cause)) }
    finally { lock.current = false; setBusy(false) }
  }
  return { busy, error, run, clear: () => setError('') }
}

export function useList<T>(read: (signal: AbortSignal) => Promise<T>, describeError = readError) {
  const [value, setValue] = useState<T>()
  const [error, setError] = useState('')
  const [version, bump] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setValue(undefined)
    setError('')
    void read(signal).then(next => {
      if (!signal.aborted) setValue(next)
    }).catch(cause => { if (!signal.aborted) setError(describeError(cause)) })
    return () => controller.abort()
  }, [read, version, describeError])
  const reload = useCallback(() => bump(n => n + 1), [])
  return { value, setValue, error, reload }
}

function message(error: unknown) {
  if (error instanceof InputError) return error.message
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'SYNTHETIC_SAMPLE_REQUIRED': return 'Only the sum sample is supported for this action.'
      case 'INCORRECT_OUTPUT': return 'The expected output does not match the sample problem. Check your answer.'
      case 'INVALID_SAMPLE_INPUT': return 'Enter exactly two integers from -1000 to 1000.'
      case 'DUPLICATE_INPUT': case 'DUPLICATE_TEST': return 'This input already exists. Choose another input or delete the existing test.'
      case 'RESERVED_INPUT': return 'This input is reserved. Choose another input for a public test.'
      case 'LIMIT_REACHED': return 'This draft has 10 tests. Delete a test before generating more.'
      case 'NO_MORE_TESTS': return 'No new inputs were found. Duplicate tests were skipped.'
      case 'GEMINI_NOT_CONFIGURED': return 'Gemini is unavailable. No tests were generated.'
      case 'FREE_TIER_UNVERIFIED': return 'Free access to Gemini could not be verified. No tests were generated.'
      case 'SYNTHETIC_CONFIRMATION_REQUIRED': return 'The statement does not match the saved revision. Check the original draft.'
      case 'AI_RATE_LIMIT': return 'Gemini has reached its request limit. Try again later.'
      case 'GENERATION_CONFLICT': return 'Another generation is in progress. Refresh tests before trying again.'
      case 'AI_OUTCOME_UNKNOWN': return 'Gemini did not return a confirmed result. Refresh tests before trying again.'
      case 'NO_RECIPIENTS': return 'Add students to the class before delivery.'
      case 'INVALID_TEST_SET': return 'Choose verified tests including at least one public test.'
      case 'STALE_TEST': return 'This test has changed. Review the latest saved answer.'
      case 'STALE_PREVIEW': case 'IMMUTABLE': return 'This revision is no longer editable. Refresh assignments.'
      case 'SESSION_RENEWED': return 'Session renewed. Please submit again.'
    }
    if (error.status === 403) return 'You do not have access to this resource.'
    if (error.status === 404) return 'Resource unavailable. Check the selected revision.'
    if (error.status === 422 || error.status === 400) return 'Check the submitted values and test limits.'
  }
  return 'Could not confirm the result. Refresh the list before trying again.'
}
