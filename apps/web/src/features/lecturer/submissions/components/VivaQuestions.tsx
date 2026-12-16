import { FeedbackState } from '../../../../shared/components/FeedbackState.tsx'
import { Panel } from '../../../../shared/components/Panel.tsx'
import type { MockVivaQuestion } from '../submissionReview.types.ts'

export function VivaQuestions({ questions }: { questions: MockVivaQuestion[] }) {
  return <Panel title="Viva questions" description="Lecturer-only mock prompts and expected answers. Do not share these answers with students.">
    {questions.length ? <ol className="viva-question-list">{questions.map((item, index) => <li key={item.id}><strong>Question {index + 1}</strong><p>{item.question}</p><details><summary>Show expected answer (Lecturer only)</summary><p>{item.expected_answer}</p></details></li>)}</ol> : <FeedbackState kind="empty" title="No Viva questions" message="There are no synthetic prompts for this submission." />}
  </Panel>
}
