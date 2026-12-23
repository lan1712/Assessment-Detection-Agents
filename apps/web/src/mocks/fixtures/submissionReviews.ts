import type { LecturerSubmissionDetail, MockSimilarityReport, MockVivaQuestion } from '../../features/lecturer/submissions/submissionReview.types.ts'

const sampleSource = `#include <iostream>
using namespace std;

int sumValues(const int values[], int count) {
    int total = 0;
    for (int i = 0; i < count; ++i) {
        total += values[i];
    }
    return total;
}

int main() {
    int values[] = {2, 3, 5};
    cout << sumValues(values, 3) << endl;
    return 0;
}`

// Separate numbered C++ reference snippets for the read-only lecturer report.
const referenceLines = ['// Reference solution', ...sampleSource.split('\n')]
export const comparisonReferences: Record<string, { name: string; lines: string[]; ranges: [number, number][] }> = {
  'submission-synthetic-01': { name: 'Synthetic reference A', lines: ['// Count positive values', 'int positives(int values[], int count) {', '    int total = 0;', '    for (int i = 0; i < count; ++i) {', '        total += values[i] > 0;', '    }', '    return total;', '}'], ranges: [[3, 5]] },
  'submission-synthetic-02': { name: 'Synthetic reference B', lines: referenceLines, ranges: [[6, 9], [13, 15]] },
  'submission-synthetic-03': { name: 'Synthetic reference C', lines: referenceLines.slice(4, 11), ranges: [[1, 5]] },
}

export const submissionReviewFixtures: Record<string, LecturerSubmissionDetail> = {
  'submission-synthetic-01': {
    submission_id: 'submission-synthetic-01', assignment_title: 'Synthetic · Array basics', learner_label: 'Synthetic Student 01',
    filename: 'solution.cpp', language: 'cpp', source: sampleSource, verdict: 'ACCEPTED',
    test_cases: [
      { name: 'Public example', verdict: 'PASSED', expected_output: '10', actual_output: '10' },
      { name: 'Single item', verdict: 'PASSED', expected_output: '2', actual_output: '2' },
      { name: 'Empty input', verdict: 'PASSED', expected_output: '0', actual_output: '0' },
    ],
    ai_score: '9.20', criterion_scores: [
      { criterion_key: 'correctness', label: 'Correctness', score: '5.00', max_score: '5.00' },
      { criterion_key: 'readability', label: 'Readability', score: '2.20', max_score: '2.50' },
      { criterion_key: 'efficiency', label: 'Efficiency', score: '2.00', max_score: '2.50' },
    ], feedback: 'Synthetic feedback: the implementation handles the provided cases and keeps the loop straightforward.',
  },
  'submission-synthetic-02': {
    submission_id: 'submission-synthetic-02', assignment_title: 'Synthetic · Array basics', learner_label: 'Synthetic Student 02',
    filename: 'answer.cpp', language: 'cpp', source: sampleSource.replace('int total = 0;', 'int total = 0; // synthetic comparison fixture'), verdict: 'ACCEPTED',
    test_cases: [
      { name: 'Public example', verdict: 'PASSED', expected_output: '10', actual_output: '10' },
      { name: 'Single item', verdict: 'PASSED', expected_output: '2', actual_output: '2' },
      { name: 'Large values', verdict: 'PASSED', expected_output: '9000', actual_output: '9000' },
    ],
    ai_score: '9.50', criterion_scores: [
      { criterion_key: 'correctness', label: 'Correctness', score: '5.00', max_score: '5.00' },
      { criterion_key: 'readability', label: 'Readability', score: '2.00', max_score: '2.50' },
      { criterion_key: 'efficiency', label: 'Efficiency', score: '2.50', max_score: '2.50' },
    ], feedback: 'Synthetic feedback: all configured cases pass. Review the similarity signal in context before publishing.',
  },
  'submission-synthetic-03': {
    submission_id: 'submission-synthetic-03', assignment_title: 'Synthetic · Loop practice', learner_label: 'Synthetic Student 03',
    filename: 'main.cpp', language: 'cpp', source: sampleSource.replace('total += values[i];', 'total = values[i];'), verdict: 'WRONG_ANSWER',
    test_cases: [
      { name: 'Small array', verdict: 'PASSED', expected_output: '3', actual_output: '3' },
      { name: 'Mixed values', verdict: 'FAILED', expected_output: '10', actual_output: '5' },
      { name: 'Single item', verdict: 'PASSED', expected_output: '7', actual_output: '7' },
    ],
    ai_score: '6.80', criterion_scores: [
      { criterion_key: 'correctness', label: 'Correctness', score: '3.00', max_score: '5.00' },
      { criterion_key: 'readability', label: 'Readability', score: '1.80', max_score: '2.50' },
      { criterion_key: 'efficiency', label: 'Efficiency', score: '2.00', max_score: '2.50' },
    ], feedback: 'Synthetic feedback: accumulation is overwritten on each loop iteration, so arrays with multiple values return the last item.',
  },
  'submission-synthetic-04': {
    submission_id: 'submission-synthetic-04', assignment_title: 'Synthetic · Loop practice', learner_label: 'Synthetic Student 04',
    filename: 'pending.cpp', language: 'cpp', source: sampleSource, verdict: 'PENDING',
    test_cases: [{ name: 'Queued case', verdict: 'NOT_RUN', expected_output: 'Pending', actual_output: null }],
    ai_score: null, criterion_scores: [], feedback: 'Synthetic status: this submission has not entered assessment yet.',
  },
}

export const similarityFixtures: Record<string, MockSimilarityReport> = {
  'submission-synthetic-01': { submission_id: 'submission-synthetic-01', report_reference: 'MOCK-SIM-001', risk: 'Low', similarity_percent: 12, compared_with: 'Synthetic reference A', explanation: 'Low overlap in common loop structure. This signal is shown for practice only.', matched_ranges: [{ start_line: 5, end_line: 7, reason: 'Common loop pattern' }] },
  'submission-synthetic-02': { submission_id: 'submission-synthetic-02', report_reference: 'MOCK-SIM-002', risk: 'High', similarity_percent: 87, compared_with: 'Synthetic reference B', explanation: 'Several code regions overlap in this synthetic fixture. Review the highlighted lines and context; this is not a conclusion.', matched_ranges: [{ start_line: 5, end_line: 8, reason: 'Matching accumulation loop' }, { start_line: 12, end_line: 14, reason: 'Matching sample output block' }] },
  'submission-synthetic-03': { submission_id: 'submission-synthetic-03', report_reference: 'MOCK-SIM-003', risk: 'Medium', similarity_percent: 43, compared_with: 'Synthetic reference C', explanation: 'Moderate overlap in a short common implementation. Compare the highlighted lines in context.', matched_ranges: [{ start_line: 4, end_line: 8, reason: 'Partially matching loop structure' }] },
  'submission-synthetic-04': { submission_id: 'submission-synthetic-04', report_reference: 'MOCK-SIM-004', risk: 'No result', similarity_percent: null, compared_with: null, explanation: 'No similarity result is available in this synthetic preview.', matched_ranges: [] },
}

export const vivaFixtures: Record<string, MockVivaQuestion[]> = {
  'submission-synthetic-01': [
    { id: 'viva-01-a', question: 'Why does the loop begin at index zero?', expected_answer: 'C++ arrays use zero-based indexing, so the first element is at index zero.' },
    { id: 'viva-01-b', question: 'What is the time complexity as the array grows?', expected_answer: 'The loop visits each element once, so runtime grows linearly with the number of elements: O(n).' },
  ],
  'submission-synthetic-02': [
    { id: 'viva-02-a', evidence_lines: [{ from_line: 5, to_line: 6 }], question: 'Explain how your solution handles an empty array.', expected_answer: 'The accumulator starts at zero and the loop performs no iterations, so the result remains zero.' },
    { id: 'viva-02-b', evidence_lines: [{ from_line: 5, to_line: 5 }], question: 'What change would avoid integer overflow for very large inputs?', expected_answer: 'Use a wider integer type for the accumulator and confirm its range against the input constraints.' },
    { id: 'viva-02-c', evidence_lines: [{ from_line: 6, to_line: 8 }], question: 'Walk through one loop iteration with a sample value.', expected_answer: 'The current element is added to the running total, then the index advances to the next element.' },
  ],
  'submission-synthetic-03': [
    { id: 'viva-03-a', question: 'What value does total contain after the second iteration?', expected_answer: 'With accumulation it should contain the sum of the first two values; assigning instead of adding overwrites the earlier value.' },
    { id: 'viva-03-b', question: 'How would you test the accumulation behavior?', expected_answer: 'Use a multi-element input with distinct values and compare the result against their sum.' },
  ],
  'submission-synthetic-04': [],
}
