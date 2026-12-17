export const MAX_TEST_CASES = 30

export function invalidateWizardProgress(highestStep: number, firstInvalidStep: number): number {
  return Math.min(highestStep, firstInvalidStep)
}

export function assignmentDraftResumeStep(testCaseCount: number, rubricCriterionCount: number): number {
  if (testCaseCount === 0 || testCaseCount > MAX_TEST_CASES) return 1
  if (rubricCriterionCount === 0) return 2
  return 3
}
