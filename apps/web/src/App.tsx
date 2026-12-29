import { useLanguage } from './i18n/LanguageProvider.tsx'
import { lazy, Suspense } from 'react'
import { createBrowserRouter, matchPath, Link, Navigate, Route, RouterProvider, Routes, useLocation, useParams } from 'react-router'
import { AuthProvider } from './features/auth/AuthProvider.tsx'
import { AuthPage } from './features/auth/pages/AuthPage.tsx'
import { useAuth } from './features/auth/useAuth.ts'
import { AppShell, WorkspaceError } from './layouts/AppShell.tsx'
import { isUuid } from './shared/api/v2/response.ts'
import { V2Overview } from './app/V2Overview.tsx'
import { homeFor } from './app/navigation.ts'
import { StudentDashboard } from './features/student/StudentDashboard.tsx'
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

const DeliveryWorkspace = lazy(() => import('./mocks/DeliveryWorkspace.tsx'))
const V2Results = lazy(() => import('./features/student/results/V2Results.tsx'))
const V2Submission = lazy(() => import('./features/student/submissions/V2Submission.tsx'))
const V2Gradebook = lazy(() => import('./features/lecturer/gradebook/V2Gradebook.tsx'))
const V2Assignments = lazy(() => import('./features/lecturer/assignments/v2/Assignments.tsx'))
const V2Classes = lazy(() => import('./features/classes/V2Classes.tsx'))
const ClassWorkspace = lazy(() => import('./mocks/ClassWorkspace.tsx'))
const LanguageWorkspace = lazy(() => import('./mocks/LanguageWorkspace.tsx'))

const SubmissionReviewPage = lazy(() => import('./features/lecturer/submissions/SubmissionReviewPage.tsx').then(module => ({ default: module.SubmissionReviewPage })))

function AssignmentLink({ target }: { target: 'gradebook' | 'jobs' | 'review' | 'submit' }) {
  const params = useParams()
  const id = encodeURIComponent(params.assignmentId!)
  const { hash } = useLocation()
  const path = target === 'submit' ? '/student/submit/' + id
    : target === 'review' ? '/lecturer/assignments/' + id + '/submissions/' + encodeURIComponent(params.submissionId!)
    : '/lecturer/' + target + '?assignment=' + id
  return <Navigate replace to={path + hash} />
}

const Stage = lazy(()=>import('./Stage.tsx').then(m=>({default:m.Stage})))

function WorkspaceRoutes() {
  const { ui } = useLanguage()
  const { user, mode, workspace, v2 } = useAuth()
  const location = useLocation()
  if (!user) return null
  if (workspace === 'stage') {
    const denied = location.pathname.startsWith(user.role==='student'?'/lecturer':'/student')
    return <AppShell>{denied ? <WorkspaceError role={user.role} code={403}/> : <Suspense fallback={<p>{ui('Loading…')}</p>}><Stage key={user.id}/></Suspense>}</AppShell>
  }

  if (workspace === 'v2') {
    const resultId = matchPath('/student/assignments/:deliveryId/result', location.pathname)?.params.deliveryId
    const deliveryId = matchPath('/student/assignments/:deliveryId', location.pathname)?.params.deliveryId
    const home = homeFor(user.role)
    const denied = location.pathname.startsWith(user.role === 'student' ? '/lecturer' : '/student')
    return <AppShell>
      {location.pathname === '/' ? <Navigate replace to={home} />
        : denied || location.pathname === '/403' ? <WorkspaceError role={user.role} code={403} />
        : location.pathname === '/student/join' ? <Navigate replace to="/student/classes" />
        : location.pathname === '/lecturer/batch-upload' ? <Navigate replace to="/lecturer/assignments" />
        : v2 && user.role === 'student' && (location.pathname === '/student/results' || isUuid(resultId))
          ? <Suspense fallback={<p role="status">{ui('Loading results…')}</p>}>
              <V2Results key={user.id + location.pathname} api={v2} id={resultId} />
            </Suspense>
        : v2 && user.role === 'student' && isUuid(deliveryId)
          ? <Suspense fallback={<p role="status">{ui('Loading assignment…')}</p>}>
              <V2Submission userId={user.id} key={JSON.stringify([user.id, deliveryId])} api={v2} id={deliveryId} />
            </Suspense>
        : v2 && user.role === 'lecturer' && ['/lecturer/gradebook', '/lecturer/similarity-viva', '/lecturer/jobs', '/lecturer/deliveries'].includes(location.pathname)
          ? <Suspense fallback={<p role="status">{ui('Loading workspace…')}</p>}>
              <V2Gradebook key={user.id} api={v2} jobs={location.pathname.endsWith('/jobs')}
                deliveries={location.pathname.endsWith('/deliveries')} evidence={location.pathname.endsWith('/similarity-viva')} />
            </Suspense>
        : v2 && user.role === 'lecturer' && ['/lecturer/assignments', '/lecturer/assignments/new'].includes(location.pathname)
          ? <Suspense fallback={<p role="status">{ui('Loading assignments…')}</p>}>
              <V2Assignments key={user.id} userId={user.id} api={v2} create={location.pathname.endsWith('/new')} />
            </Suspense>
        : v2 && location.pathname === '/' + user.role + '/classes' ? <Suspense fallback={<p role="status">{ui('Loading classes…')}</p>}>
            <V2Classes key={user.id} api={v2} role={user.role} />
          </Suspense>
        : v2 && (location.pathname === home || (user.role === 'student' && ['/student/assignments', '/student/submit'].includes(location.pathname))) ? <V2Overview key={user.id} api={v2} role={user.role}
            view={location.pathname === '/student/submit' ? 'submit' : location.pathname === '/student/assignments' ? 'assignments' : 'overview'} />
        : <section className="panel workspace-error">
            <h1>{ui('Not available in TV5 v2 yet')}</h1>
            <p>{ui('This page is not connected to the v2 API.')}</p>
            <Link className="button button-primary" to={home}>{ui('Back to overview')}</Link>
          </section>}
    </AppShell>
  }

  const results = mode === 'mock' ? <Suspense fallback={<p role="status">{ui('Loading results...')}</p>}>
    <LanguageWorkspace results />
  </Suspense> : <MyResultsPage />

  const mockAssignments = (create = false) => <Suspense fallback={<p role="status">{ui('Loading mock assignments...')}</p>}>
    <LanguageWorkspace create={create} />
  </Suspense>

  return <AppShell>
    <Routes>
        <Route path="/" element={<Navigate to={homeFor(user.role)} replace />} />
        {mode === 'mock' && <Route path={'/' + user.role + '/classes'} element={
          <Suspense fallback={<p role="status">{ui('Loading classes...')}</p>}>
            <ClassWorkspace key={user.role + ':' + user.username} actor={user} />
          </Suspense>
        } />}
        {mode === 'mock' && user.role === 'lecturer' && <Route path="/lecturer/deliveries" element={
          <Suspense fallback={<p role="status">{ui('Loading schedule...')}</p>}>
            <DeliveryWorkspace key={user.username} owner={user.username.toLowerCase()} />
          </Suspense>
        } />}
        <Route path="/403" element={<WorkspaceError role={user.role} code={403} />} />
        <Route path="/student/dashboard" element={<RoleGuard role="student">{mode === 'mock' ? mockAssignments() : <StudentDashboard />}</RoleGuard>} />
        <Route path="/student/assignments/join" element={<RoleGuard role="student"><Navigate replace to="/student/join" /></RoleGuard>} />
        <Route path="/student/assignments/:assignmentId/submit" element={<RoleGuard role="student"><AssignmentLink target="submit" /></RoleGuard>} />
        <Route path="/student/assignments/:assignmentId/result" element={<RoleGuard role="student">{results}</RoleGuard>} />
        <Route path="/student/assignments" element={<RoleGuard role="student">{mode === 'mock' ? mockAssignments() : <AssignmentListPage />}</RoleGuard>} />
        <Route path="/student/assignments/:assignmentId" element={<RoleGuard role="student">{mode === 'mock' ? mockAssignments() : <AssignmentDetailPage />}</RoleGuard>} />
        <Route path="/student/submit" element={<RoleGuard role="student">{mode === 'mock' ? mockAssignments() : <SubmitSolutionPage />}</RoleGuard>} />
        <Route path="/student/join" element={<RoleGuard role="student"><JoinAssignmentPage /></RoleGuard>} />
        <Route path="/student/submit/:assignmentId" element={<RoleGuard role="student">{mode === 'mock' ? mockAssignments() : <SubmitSolutionPage />}</RoleGuard>} />
        <Route path="/student/results" element={<RoleGuard role="student">{results}</RoleGuard>} />
        <Route path="/lecturer" element={<RoleGuard role="lecturer">{mode === 'mock' ? mockAssignments() : <LecturerDashboardPage />}</RoleGuard>} />
        <Route path="/lecturer/dashboard" element={<RoleGuard role="lecturer"><Navigate replace to="/lecturer" /></RoleGuard>} />
        <Route path="/lecturer/assignments/create" element={<RoleGuard role="lecturer"><Navigate replace to="/lecturer/assignments/new" /></RoleGuard>} />
        <Route path="/lecturer/assignments/:assignmentId/gradebook" element={<RoleGuard role="lecturer"><AssignmentLink target="gradebook" /></RoleGuard>} />
        <Route path="/lecturer/assignments/:assignmentId/jobs" element={<RoleGuard role="lecturer"><AssignmentLink target="jobs" /></RoleGuard>} />
        <Route path="/lecturer/assignments/:assignmentId/upload" element={<RoleGuard role="lecturer"><BatchUploadPage /></RoleGuard>} />
        <Route path="/lecturer/assignments/:assignmentId/submissions/:submissionId/review" element={<RoleGuard role="lecturer"><AssignmentLink target="review" /></RoleGuard>} />
        <Route path="/lecturer/assignments" element={<RoleGuard role="lecturer">{mode === 'mock' ? mockAssignments() : <LecturerAssignmentListPage />}</RoleGuard>} />
        <Route path="/lecturer/assignments/:assignmentId" element={<RoleGuard role="lecturer">{mode === 'mock' ? mockAssignments() : <LecturerAssignmentDetailPage />}</RoleGuard>} />
        <Route path="/lecturer/assignments/:assignmentId/edit" element={<RoleGuard role="lecturer"><CreateAssignmentPage /></RoleGuard>} />
        <Route path="/lecturer/assignments/new" element={<RoleGuard role="lecturer">{mode === 'mock' ? mockAssignments(true) : <CreateAssignmentPage />}</RoleGuard>} />
        <Route path="/lecturer/gradebook" element={<RoleGuard role="lecturer"><GradebookPage /></RoleGuard>} />
        <Route path="/lecturer/similarity-viva" element={<RoleGuard role="lecturer"><GradebookPage key="similarity" evidence /></RoleGuard>} />
        <Route path="/lecturer/assignments/:assignmentId/submissions/:submissionId" element={
          <RoleGuard role="lecturer">
            <Suspense fallback={<FeedbackState kind="loading" title={ui('Loading review')} message={ui('Fetching review tools.')} />}>
              <SubmissionReviewPage />
            </Suspense>
          </RoleGuard>
        } />
        <Route path="/lecturer/submissions/:submissionId" element={<RoleGuard role="lecturer"><Suspense fallback={<FeedbackState kind="loading" title={ui('Loading review tools')} message={ui('Preparing the Lecturer-only review workspace.')} />}><SubmissionReviewPage /></Suspense></RoleGuard>} />
        <Route path="/lecturer/batch-upload" element={<RoleGuard role="lecturer"><BatchUploadPage /></RoleGuard>} />
        <Route path="/lecturer/jobs" element={<RoleGuard role="lecturer">{mode === 'mock' ? <JobMonitoringPage /> : <GradebookPage jobs />}</RoleGuard>} />
        <Route path="*" element={<WorkspaceError role={user.role} code={404} />} />
    </Routes>
  </AppShell>
}

function GuestAuthPage({ mode }: { mode: 'login' | 'register' }) {
  const { user } = useAuth()
  const from = useLocation().state?.from
  if (user) return <Navigate replace to={homeFor(user.role, from)} />
  return <AuthPage mode={mode} />
}

function AppRoutes() {
  return <Routes>
    <Route path="/login" element={<GuestAuthPage mode="login" />} />
    <Route path="/register" element={<GuestAuthPage mode="register" />} />
    <Route path="*" element={<AuthGuard><WorkspaceRoutes /></AuthGuard>} />
  </Routes>
}

const router = createBrowserRouter([{ path: '*', element: <AuthProvider><AppRoutes /></AuthProvider> }])

export default function App() {
  return <RouterProvider router={router} />
}
