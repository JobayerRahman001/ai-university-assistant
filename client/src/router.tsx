import { Navigate, Route, Routes } from 'react-router-dom';
import type { ReactNode } from 'react';
import { useAuth } from './context/AuthContext.js';
import DashboardLayout from './components/layout/DashboardLayout.js';
import { PageLoader } from './components/ui.js';
import type { Role } from './types/index.js';

import LoginPage from './pages/auth/LoginPage.js';
import RegisterPage from './pages/auth/RegisterPage.js';
import VerifyEmailPage from './pages/auth/VerifyEmailPage.js';
import LandingPage from './pages/landing/LandingPage.js';
import OnboardingPage from './pages/onboarding/OnboardingPage.js';
import DashboardPage from './pages/dashboard/DashboardPage.js';
import CoursesPage from './pages/courses/CoursesPage.js';
import CourseDetailPage from './pages/courses/CourseDetailPage.js';
import AssignmentsPage from './pages/assignments/AssignmentsPage.js';
import ExamsPage from './pages/exams/ExamsPage.js';
import AttendancePage from './pages/attendance/AttendancePage.js';
import GradesPage from './pages/grades/GradesPage.js';
import StudyPlannerPage from './pages/planner/StudyPlannerPage.js';
import AssistantPage from './pages/assistant/AssistantPage.js';
import MaterialsPage from './pages/materials/MaterialsPage.js';
import QuizzesPage from './pages/quizzes/QuizzesPage.js';
import FlashcardsPage from './pages/flashcards/FlashcardsPage.js';
import NotificationsPage from './pages/notifications/NotificationsPage.js';
import AnnouncementsPage from './pages/announcements/AnnouncementsPage.js';
import SearchPage from './pages/search/SearchPage.js';
import ProfilePage from './pages/profile/ProfilePage.js';
import AdminUsersPage from './pages/admin/AdminUsersPage.js';
import AdminCoursesPage from './pages/admin/AdminCoursesPage.js';
import AdminDepartmentsPage from './pages/admin/AdminDepartmentsPage.js';
import AdminSessionsPage from './pages/admin/AdminSessionsPage.js';
import AdminAnalyticsPage from './pages/admin/AdminAnalyticsPage.js';
import AdminAIDiagnosticsPage from './pages/admin/AdminAIDiagnosticsPage.js';

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <PageLoader />;
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function RequireRole({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { user } = useAuth();
  if (!user || !roles.includes(user.role)) return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

export default function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/verify-email" element={<VerifyEmailPage />} />
      <Route
        path="/onboarding"
        element={
          <RequireAuth>
            <OnboardingPage />
          </RequireAuth>
        }
      />
      <Route
        element={
          <RequireAuth>
            <DashboardLayout />
          </RequireAuth>
        }
      >
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/courses" element={<CoursesPage />} />
        <Route path="/courses/:id" element={<CourseDetailPage />} />
        <Route path="/assignments" element={<AssignmentsPage />} />
        <Route path="/exams" element={<ExamsPage />} />
        <Route path="/attendance" element={<AttendancePage />} />
        <Route path="/grades" element={<RequireRole roles={['student']}><GradesPage /></RequireRole>} />
        <Route path="/planner" element={<RequireRole roles={['student']}><StudyPlannerPage /></RequireRole>} />
        <Route path="/assistant" element={<AssistantPage />} />
        <Route path="/materials" element={<MaterialsPage />} />
        <Route path="/quizzes" element={<RequireRole roles={['student']}><QuizzesPage /></RequireRole>} />
        <Route path="/flashcards" element={<RequireRole roles={['student']}><FlashcardsPage /></RequireRole>} />
        <Route path="/announcements" element={<AnnouncementsPage />} />
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route path="/search" element={<SearchPage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/admin/users" element={<RequireRole roles={['admin']}><AdminUsersPage /></RequireRole>} />
        <Route path="/admin/courses" element={<RequireRole roles={['admin']}><AdminCoursesPage /></RequireRole>} />
        <Route path="/admin/departments" element={<RequireRole roles={['admin']}><AdminDepartmentsPage /></RequireRole>} />
        <Route path="/admin/sessions" element={<RequireRole roles={['admin']}><AdminSessionsPage /></RequireRole>} />
        <Route path="/admin/analytics" element={<RequireRole roles={['admin']}><AdminAnalyticsPage /></RequireRole>} />
        <Route path="/admin/ai" element={<RequireRole roles={['admin']}><AdminAIDiagnosticsPage /></RequireRole>} />
      </Route>
      <Route path="/" element={<PublicHome />} />
      <Route path="*" element={<PublicHome />} />
    </Routes>
  );
}

/** Unauthenticated visitors see the public landing page; signed-in users go to their dashboard. */
function PublicHome() {
  const { user, loading } = useAuth();
  if (loading) return <PageLoader />;
  if (user) return <Navigate to="/dashboard" replace />;
  return <LandingPage />;
}
