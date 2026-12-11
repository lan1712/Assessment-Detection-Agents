import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import { AppShell } from './layouts/AppShell.tsx'
import { LoginPreview } from './features/auth/LoginPreview.tsx'
import { AssignmentDetailPage, AssignmentListPage, JoinAssignmentPage, SubmitSolutionPage } from './features/student/StudentPages.tsx'
import { BatchUploadPage, CreateAssignmentPage, GradebookPage, JobMonitoringPage, LecturerDashboardPage, SubmissionReviewPage } from './features/lecturer/LecturerPages.tsx'

export default function App() {
  return (
    <BrowserRouter>
      <AppShell>
        <Routes>
          <Route path="/login" element={<LoginPreview />} />
          <Route path="/" element={<Navigate to="/student/assignments" replace />} />
          <Route path="/student/assignments" element={<AssignmentListPage />} />
          <Route path="/student/assignments/:assignmentId" element={<AssignmentDetailPage />} />
          <Route path="/student/join" element={<JoinAssignmentPage />} />
          <Route path="/student/submit/:assignmentId" element={<SubmitSolutionPage />} />
          <Route path="/lecturer" element={<LecturerDashboardPage />} />
          <Route path="/lecturer/assignments/new" element={<CreateAssignmentPage />} />
          <Route path="/lecturer/gradebook" element={<GradebookPage />} />
          <Route path="/lecturer/submissions/:submissionId" element={<SubmissionReviewPage />} />
          <Route path="/lecturer/batch-upload" element={<BatchUploadPage />} />
          <Route path="/lecturer/jobs" element={<JobMonitoringPage />} />
          <Route path="*" element={<Navigate to="/student/assignments" replace />} />
        </Routes>
      </AppShell>
    </BrowserRouter>
  )
}
