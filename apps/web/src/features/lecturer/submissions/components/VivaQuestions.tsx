import { FeedbackState } from '../../../../shared/components/FeedbackState.tsx'
import { Panel } from '../../../../shared/components/Panel.tsx'
import { validRange } from '../../similarity.ts'
import type { LineRange } from '../review.api.ts'

type Question = { question: string; expected_answer: string; evidence_lines?: LineRange[] }

export function VivaQuestions({ questions, source, emptyMessage }: {
  questions: Question[]; source?: string; emptyMessage?: string
}) {
  const lineCount = source ? source.replace(/\n$/, '').split('\n').length : 0
  const prompts = questions.filter(item => typeof item?.question === 'string' && item.question.trim())
  return <div id="viva" tabIndex={-1}>
    <Panel title="Viva questions" description="Expected answers are for lecturers only.">
      {prompts.length ? <ol className="viva-question-list">{prompts.map((item, index) => {
        const lines = Array.isArray(item.evidence_lines) ? item.evidence_lines.filter(line => validRange(line, lineCount)) : []
        return <li key={index + item.question}>
          <strong>Question {index + 1}</strong>
          <p>{item.question}</p>
          {lines.length > 0 && <p>Evidence lines: {lines.map(line => line.from_line + '–' + line.to_line).join(', ')}</p>}
          {typeof item.expected_answer === 'string' && item.expected_answer.trim()
            ? <details><summary>Expected answer (Lecturer only)</summary><p>{item.expected_answer}</p></details>
            : <p>Expected answer unavailable.</p>}
        </li>
      })}</ol> : <FeedbackState kind="empty" title="No Viva questions" message={emptyMessage ?? 'No questions were provided for this assessment.'} />}
    </Panel>
  </div>
}
