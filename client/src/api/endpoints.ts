import { get, post, patch, del } from './client.js';
import type {
  AdminDashboard,
  Announcement,
  Assignment,
  AttendanceSummary,
  AiDiagnostics,
  ChatMessageItem,
  Conversation,
  Course,
  CsvPreview,
  DocumentItem,
  Exam,
  Flashcard,
  FullProfile,
  GradeReport,
  InstructorDashboard,
  NotificationItem,
  PageMeta,
  Program,
  Quiz,
  QuizAttemptResult,
  QuizQuestion,
  StudentDashboard,
  StudyPlan,
  StudyTask,
  University,
  User,
  AiStatus,
} from '../types/index.js';

export interface ListResponse<T> {
  meta?: PageMeta;
  [key: string]: unknown;
}

// ── auth ──
export const authApi = {
  login: (email: string, password: string) => post<{ token: string; user: User }>('/api/auth/login', { email, password }),
  register: (input: { email: string; password: string; fullName: string; studentNumber?: string }) =>
    post<{ token: string; user: User; verification?: { devVerificationUrl?: string } }>('/api/auth/register', input),
  me: () => get<{ user: User }>('/api/auth/me'),
  updateMe: (fullName: string) => patch<{ user: User }>('/api/auth/me', { fullName }),
  updatePassword: (currentPassword: string, newPassword: string) => patch('/api/auth/password', { currentPassword, newPassword }),
  getProfile: () => get<{ user: FullProfile }>('/api/auth/profile'),
  updateProfile: (input: Partial<Pick<FullProfile, 'fullName' | 'phone' | 'timezone' | 'preferredStudyHours' | 'studentNumber' | 'batch' | 'currentSemester'>> & { programId?: string | null; programName?: string | null }) =>
    patch<{ user: FullProfile }>('/api/auth/profile', input),
  completeOnboarding: (input: { universityId?: string; otherUniversityName?: string; programId?: string | null; programName?: string | null; studentNumber?: string; batch?: string; currentSemester?: string; phone?: string; timezone?: string; preferredStudyHours?: string }) =>
    post<{ user: FullProfile }>('/api/auth/onboarding', input),
  uploadAvatar: (formData: FormData) => post<{ ok: boolean }>('/api/auth/avatar', formData),
  sendVerification: () => post<{ ok: boolean; verification: { sent: boolean; devVerificationUrl?: string; error?: string } }>('/api/auth/send-verification'),
  verifyEmail: (token: string) => get<{ ok: boolean; status: string; email: string }>(`/api/auth/verify-email?token=${encodeURIComponent(token)}`),
  deleteAccount: (password: string) => post('/api/auth/account/delete', { password }),
};

// ── universities & programs ──
export const universitiesApi = {
  list: (includeDemo = false) =>
    get<{ universities: University[] }>(`/api/universities${includeDemo ? '?includeDemo=true' : ''}`),
  programs: (universityId: string) => get<{ programs: Program[] }>(`/api/universities/${universityId}/programs`),
};

// ── CSV import ──
export const importApi = {
  preview: (csv: string) => post<CsvPreview>('/api/import/grades/preview', { csv }),
  confirm: (csv: string, mode: 'skip' | 'update') =>
    post<{ created: number; gradesSet: number; skipped: number; errors: string[] }>('/api/import/grades/confirm', { csv, mode }),
  templateUrl: '/api/import/grades/template',
};

// ── AI diagnostics (admin) ──
export const aiAdminApi = {
  diagnostics: () => get<AiDiagnostics>('/api/ai/diagnostics'),
  testConnection: () => post<{ ok: boolean; reason?: string; chatOk?: boolean; embeddingOk?: boolean; embeddingProvider?: string; latencyMs?: number; error?: string; testedAt: string }>('/api/ai/diagnostics/test'),
};

// ── dashboard & analytics ──
export const dashboardApi = {
  get: () => get<StudentDashboard | InstructorDashboard | AdminDashboard>('/api/dashboard'),
  studentAnalytics: () => get<Record<string, unknown>>('/api/analytics/student'),
  instructorAnalytics: () => get<Record<string, unknown>>('/api/analytics/instructor'),
  adminAnalytics: () => get<Record<string, unknown>>('/api/analytics/admin'),
};

// ── courses ──
export interface CourseFilters {
  scope?: 'enrolled' | 'teaching' | 'all';
  q?: string;
  sessionId?: string;
  departmentId?: string;
  page?: number;
  limit?: number;
}

export const coursesApi = {
  list: (filters: CourseFilters = {}) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => v !== undefined && params.set(k, String(v)));
    const qs = params.toString();
    return get<{ courses: Course[]; meta?: PageMeta }>(`/api/courses${qs ? `?${qs}` : ''}`);
  },
  get: (id: string) =>
    get<{ course: Course; stats: { students: number; assignments: number; exams: number; documents: number }; myEnrollment: { id: string; status: string; enrolledAt: string } | null; canManage: boolean }>(`/api/courses/${id}`),
  create: (input: Record<string, unknown>) => post<{ course: Course }>('/api/courses', input),
  update: (id: string, input: Record<string, unknown>) => patch<{ course: Course }>(`/api/courses/${id}`, input),
  remove: (id: string) => del(`/api/courses/${id}`),
  enroll: (id: string) => post(`/api/courses/${id}/enroll`),
  unenroll: (id: string) => del(`/api/courses/${id}/enroll`),
  students: (id: string) =>
    get<{ students: Array<{ id: string; full_name: string; email: string; student_number: string | null; enrollment_status: string; grade: string | null; attendance_percent: number | null }> }>(`/api/courses/${id}/students`),
};

// ── departments & sessions ──
export const departmentsApi = {
  list: () => get<{ departments: Array<{ id: string; name: string; code: string; student_count: number; created_at: string }> }>('/api/departments'),
  create: (name: string, code: string) => post('/api/departments', { name, code }),
  update: (id: string, input: { name?: string; code?: string }) => patch(`/api/departments/${id}`, input),
  remove: (id: string) => del(`/api/departments/${id}`),
};

export const sessionsApi = {
  list: () => get<{ sessions: Array<{ id: string; name: string; start_date: string | null; end_date: string | null; is_current: boolean; course_count: number }> }>('/api/academic-sessions'),
  create: (input: { name: string; startDate?: string; endDate?: string }) => post('/api/academic-sessions', input),
  update: (id: string, input: { name?: string; startDate?: string; endDate?: string; isCurrent?: boolean }) => patch(`/api/academic-sessions/${id}`, input),
  remove: (id: string) => del(`/api/academic-sessions/${id}`),
};

// ── assignments ──
export const assignmentsApi = {
  list: (filters: { courseId?: string; scope?: 'upcoming' | 'overdue' | 'all'; page?: number; limit?: number } = {}) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => v !== undefined && params.set(k, String(v)));
    const qs = params.toString();
    return get<{ assignments: Assignment[]; meta?: PageMeta }>(`/api/assignments${qs ? `?${qs}` : ''}`);
  },
  create: (input: Record<string, unknown>) => post('/api/assignments', input),
  update: (id: string, input: Record<string, unknown>) => patch(`/api/assignments/${id}`, input),
  remove: (id: string) => del(`/api/assignments/${id}`),
  submit: (id: string, input: { status?: string; notes?: string }) => post(`/api/assignments/${id}/submit`, input),
  submissions: (id: string) =>
    get<{ submissions: Array<{ student_id: string; full_name: string; email: string; student_number: string | null; submission_id: string | null; status: string | null; submitted_at: string | null; notes: string | null; grade: string | null; feedback: string | null }> }>(`/api/assignments/${id}/submissions`),
  grade: (submissionId: string, input: { grade: number; feedback?: string }) => patch(`/api/assignments/submissions/${submissionId}/grade`, input),
};

// ── exams ──
export const examsApi = {
  list: (filters: { courseId?: string; scope?: 'upcoming' | 'past' | 'all' } = {}) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => v !== undefined && params.set(k, String(v)));
    const qs = params.toString();
    return get<{ exams: Exam[] }>(`/api/exams${qs ? `?${qs}` : ''}`);
  },
  create: (input: Record<string, unknown>) => post('/api/exams', input),
  update: (id: string, input: Record<string, unknown>) => patch(`/api/exams/${id}`, input),
  remove: (id: string) => del(`/api/exams/${id}`),
};

// ── attendance ──
export const attendanceApi = {
  me: () => get<{ summaries: AttendanceSummary[]; threshold: number }>('/api/attendance/me'),
  course: (courseId: string) =>
    get<{ records: Array<{ id: string; session_date: string; status: string; student_name?: string; student_id?: string }>; summary?: { counts: Record<string, number>; percent: number | null; total: number; belowThreshold: boolean }; threshold: number; canManage: boolean }>(`/api/attendance/course/${courseId}`),
  record: (input: { courseId: string; sessionDate: string; entries: Array<{ studentId: string; status: string }> }) =>
    post<{ ok: boolean; recorded: number; warned: number }>('/api/attendance', input),
};

// ── grades ──
export const gradesApi = {
  me: () => get<GradeReport>('/api/grades/me'),
  whatIf: (hypothetical: Array<{ courseId: string; letter: string }>) =>
    post<{ currentCgpa: number | null; projectedCgpa: number | null; breakdown: Array<{ courseCode: string; letter: string; credits: number; points: number; source: string }> }>('/api/grades/what-if', { hypothetical }),
  post: (enrollmentId: string, letter: string) => post('/api/grades', { enrollmentId, letter }),
};

// ── documents ──
export const documentsApi = {
  list: (filters: { courseId?: string; status?: string; scope?: 'mine'; q?: string; page?: number; limit?: number } = {}) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => v !== undefined && params.set(k, String(v)));
    const qs = params.toString();
    return get<{ documents: DocumentItem[]; meta?: PageMeta }>(`/api/documents${qs ? `?${qs}` : ''}`);
  },
  upload: (formData: FormData) => post<{ document: DocumentItem }>('/api/documents', formData),
  remove: (id: string) => del(`/api/documents/${id}`),
  reprocess: (id: string) => post(`/api/documents/${id}/reprocess`),
};

// ── AI ──
export const aiApi = {
  status: () => get<AiStatus>('/api/ai/status'),
  conversations: () => get<{ conversations: Conversation[] }>('/api/ai/conversations'),
  messages: (id: string) => get<{ conversation: Conversation; messages: ChatMessageItem[] }>(`/api/ai/conversations/${id}/messages`),
  renameConversation: (id: string, title: string) => patch(`/api/ai/conversations/${id}`, { title }),
  deleteConversation: (id: string) => del(`/api/ai/conversations/${id}`),
  chat: (input: { conversationId?: string; mode: string; courseId?: string | null; message: string }) =>
    post<{ conversation: Conversation; userMessage: ChatMessageItem; assistantMessage: ChatMessageItem; answerMode: string }>('/api/ai/chat', input),
  generateQuiz: (input: { courseId?: string | null; documentId?: string | null; topic?: string | null; count: number; types: string[] }) =>
    post<{ quizId: string; questionCount: number; generationMode: string }>('/api/ai/quizzes', input),
  quizzes: () => get<{ quizzes: Quiz[] }>('/api/ai/quizzes'),
  quiz: (id: string) => get<{ quiz: Quiz; questions: QuizQuestion[] }>(`/api/ai/quizzes/${id}`),
  submitAttempt: (id: string, answers: Record<string, string>) => post<QuizAttemptResult>(`/api/ai/quizzes/${id}/attempts`, { answers }),
  generateFlashcards: (input: { courseId?: string | null; documentId?: string | null; topic?: string | null; count: number }) =>
    post<{ created: number; generationMode: string }>('/api/ai/flashcards/generate', input),
  flashcards: (filters: { courseId?: string; status?: string } = {}) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => v !== undefined && params.set(k, String(v)));
    const qs = params.toString();
    return get<{ flashcards: Flashcard[]; stats: Record<string, number> }>(`/api/ai/flashcards${qs ? `?${qs}` : ''}`);
  },
  updateFlashcard: (id: string, input: { status?: string; isDifficult?: boolean }) => patch(`/api/ai/flashcards/${id}`, input),
  deleteFlashcard: (id: string) => del(`/api/ai/flashcards/${id}`),
  studyPlans: () => get<{ plans: StudyPlan[] }>('/api/ai/study-plans'),
  studyPlan: (id: string) => get<{ plan: StudyPlan; tasks: StudyTask[] }>(`/api/ai/study-plans/${id}`),
  createStudyPlan: (input: Record<string, unknown>) => post<{ plan: StudyPlan }>('/api/ai/study-plans', input),
  updateTask: (planId: string, taskId: string, status: string) => patch(`/api/ai/study-plans/${planId}/tasks/${taskId}`, { status }),
  regeneratePlan: (id: string) => post<{ plan: StudyPlan; tasks: StudyTask[] }>(`/api/ai/study-plans/${id}/regenerate`),
};

// ── notifications ──
export const notificationsApi = {
  list: (unreadOnly = false) => get<{ notifications: NotificationItem[]; unreadCount: number; meta?: PageMeta }>(`/api/notifications${unreadOnly ? '?unread=true' : ''}`),
  unreadCount: () => get<{ count: number }>('/api/notifications/unread-count'),
  markRead: (id: string) => patch(`/api/notifications/${id}/read`),
  markAll: () => post('/api/notifications/read-all'),
  remove: (id: string) => del(`/api/notifications/${id}`),
};

// ── announcements ──
export const announcementsApi = {
  list: (courseId?: string) => get<{ announcements: Announcement[] }>(`/api/announcements${courseId ? `?courseId=${courseId}` : ''}`),
  create: (input: { courseId?: string | null; title: string; body: string }) => post('/api/announcements', input),
  remove: (id: string) => del(`/api/announcements/${id}`),
};

// ── search ──
export const searchApi = {
  global: (q: string) =>
    get<{ courses: Course[]; assignments: Array<{ id: string; title: string; due_at: string | null; course_code: string }>; exams: Array<{ id: string; title: string; exam_date: string; course_code: string }>; documents: Array<{ id: string; title: string; status: string; course_code: string | null }>; announcements: Array<{ id: string; title: string; created_at: string; course_code: string | null }> }>(`/api/search?q=${encodeURIComponent(q)}`),
};

// ── admin ──
export const adminApi = {
  users: (filters: { role?: string; q?: string; page?: number; limit?: number } = {}) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => v !== undefined && params.set(k, String(v)));
    const qs = params.toString();
    return get<{ users: User[]; meta: PageMeta }>(`/api/users${qs ? `?${qs}` : ''}`);
  },
  createUser: (input: Record<string, unknown>) => post('/api/users', input),
  updateUser: (id: string, input: Record<string, unknown>) => patch(`/api/users/${id}`, input),
};
