// Local questions for the five-line C++ excerpt in the lecturer review.
const recursiveExample = [
  { line: 3, question: 'When does the function stop recursing?', answer: 'When value is at most one.' },
  { line: 4, question: 'How does each call move toward the base case?', answer: 'It subtracts one from value.' },
]

export function questionsFor(submissionId: string) {
  return submissionId === 'learner-02' ? recursiveExample : []
}
