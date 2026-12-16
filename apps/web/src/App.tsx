import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import { AuthProvider } from './features/auth/AuthProvider.tsx'
import { AuthPage } from './features/auth/pages/AuthPage.tsx'
import { useAuth } from './features/auth/useAuth.ts'
import { AppShell } from './layouts/AppShell.tsx'
import { AuthGuard } from './shared/guards/AuthGuard.tsx'
import { RoleGuard } from './shared/guards/RoleGuard.tsx'
import { AssignmentDetailPage } from './features/student/assignments/AssignmentDetailPage.tsx'
import { AssignmentListPage } from './features/student/assignments/AssignmentListPage.tsx'
import { JoinAssignmentPage } from './features/student/assignments/JoinAssignmentPage.tsx'
import { SubmitSolutionPage } from './features/student/submissions/SubmitSolutionPage.tsx'
import { MyResultsPage } from './features/student/results/MyResultsPage.tsx'
import { CreateAssignmentPage } from './features/lecturer/assignments/CreateAssignmentPage.tsx'
import { AssignmentListPage as LecturerAssignmentListPage } from './features/lecturer/assignments/AssignmentListPage.tsx'
import { AssignmentDetailPage as LecturerAssignmentDetailPage } from './features/lecturer/assignments/AssignmentDetailPage.tsx'
import { BatchUploadPage } from './features/lecturer/batch-upload/BatchUploadPage.tsx'
import { LecturerDashboardPage } from './features/lecturer/dashboard/LecturerDashboardPage.tsx'
import { GradebookPage } from './features/lecturer/gradebook/GradebookPage.tsx'
import { JobMonitoringPage } from './features/lecturer/jobs/JobMonitoringPage.tsx'
import { FeedbackState } from './shared/components/FeedbackState.tsx'

const SubmissionReviewPage = lazy(() => import('./features/lecturer/submissions/SubmissionReviewPage.tsx').then(module => ({ default: module.SubmissionReviewPage })))

function WorkspaceRoutes() {
  const { user, mode } = useAuth()
  if (!user) return null

  return <AppShell>
    <Routes>
        <Route path="/" element={<Navigate to={user.role === 'lecturer' ? '/lecturer' : '/student/assignments'} replace />} />
        <Route path="/student/assignments" element={<RoleGuard role="student"><AssignmentListPage /></RoleGuard>} />
        <Route path="/student/assignments/:assignmentId" element={<RoleGuard role="student"><AssignmentDetailPage /></RoleGuard>} />
        <Route path="/student/submit" element={<RoleGuard role="student"><SubmitSolutionPage /></RoleGuard>} />
        <Route path="/student/join" element={<RoleGuard role="student"><JoinAssignmentPage /></RoleGuard>} />
        <Route path="/student/submit/:assignmentId" element={<RoleGuard role="student"><SubmitSolutionPage /></RoleGuard>} />
        <Route path="/student/results" element={<RoleGuard role="student"><MyResultsPage /></RoleGuard>} />
        <Route path="/lecturer" element={<RoleGuard role="lecturer"><LecturerDashboardPage /></RoleGuard>} />
        <Route path="/lecturer/assignments" element={<RoleGuard role="lecturer"><LecturerAssignmentListPage /></RoleGuard>} />
        <Route path="/lecturer/assignments/:assignmentId" element={<RoleGuard role="lecturer"><LecturerAssignmentDetailPage /></RoleGuard>} />
        <Route path="/lecturer/assignments/:assignmentId/edit" element={<RoleGuard role="lecturer"><CreateAssignmentPage /></RoleGuard>} />
        <Route path="/lecturer/assignments/new" element={<RoleGuard role="lecturer"><CreateAssignmentPage /></RoleGuard>} />
        <Route path="/lecturer/gradebook" element={<RoleGuard role="lecturer"><GradebookPage /></RoleGuard>} />
        <Route path="/lecturer/assignments/:assignmentId/submissions/:submissionId" element={
          <RoleGuard role="lecturer">
            <Suspense fallback={<FeedbackState kind="loading" title="Loading review" message="Fetching review tools." />}>
              <SubmissionReviewPage />
            </Suspense>
          </RoleGuard>
        } />
        <Route path="/lecturer/submissions/:submissionId" element={<RoleGuard role="lecturer"><Suspense fallback={<FeedbackState kind="loading" title="Loading review tools" message="Preparing the Lecturer-only review workspace." />}><SubmissionReviewPage /></Suspense></RoleGuard>} />
        <Route path="/lecturer/batch-upload" element={<RoleGuard role="lecturer"><BatchUploadPage /></RoleGuard>} />
        <Route path="/lecturer/jobs" element={<RoleGuard role="lecturer">{mode === 'mock' ? <JobMonitoringPage /> : <GradebookPage jobs />}</RoleGuard>} />
        <Route path="*" element={<Navigate replace to={user.role === 'lecturer' ? '/lecturer' : '/student/assignments'} />} />
    </Routes>
  </AppShell>
}

function GuestAuthPage({ mode }: { mode: 'login' | 'register' }) {
  const { user } = useAuth()
  if (user) return <Navigate replace to={user.role === 'lecturer' ? '/lecturer' : '/student/assignments'} />
  return <AuthPage mode={mode} />
}

function AppRoutes() {
  return <Routes>
    <Route path="/login" element={<GuestAuthPage mode="login" />} />
    <Route path="/register" element={<GuestAuthPage mode="register" />} />
    <Route path="*" element={<AuthGuard><WorkspaceRoutes /></AuthGuard>} />
  </Routes>
}

export default function App() {
  return <BrowserRouter><AuthProvider><AppRoutes /></AuthProvider></BrowserRouter>
}
