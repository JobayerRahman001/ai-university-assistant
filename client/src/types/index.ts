export type Role = 'student' | 'instructor' | 'admin';

export interface User {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  isActive?: boolean;
  emailVerified?: boolean;
  onboardingCompleted?: boolean;
  createdAt: string;
  studentNumber: string | null;
  departmentId: string | null;
  departmentName: string | null;
  enrollmentYear: number | null;
  instructorTitle: string | null;
  office: string | null;
}

export interface University {
  id: string;
  name: string;
  short_name: string | null;
  country: string | null;
  city: string | null;
  status: string;
  program_count?: number;
}

export interface Program {
  id: string;
  name: string;
  code: string | null;
  degree_type: string | null;
  is_official: boolean;
  department_id: string | null;
  department_name: string | null;
}

export interface FullProfile extends User {
  university: { id: string; name: string; shortName: string | null; status: string } | null;
  department: string | null;
  program: { id: string; name: string; isOfficial: boolean } | null;
  batch: string | null;
  currentSemester: string | null;
  phone: string | null;
  timezone: string | null;
  preferredStudyHours: string | null;
  onboardingCompletedAt: string | null;
  emailVerifiedAt: string | null;
  avatarPath: string | null;
}

export interface CsvPreviewRow {
  rowNumber: number;
  courseCode: string;
  courseName: string;
  credits: number;
  grade: string | null;
  status: 'valid' | 'error' | 'duplicate';
  errors: string[];
}

export interface CsvPreview {
  rows: CsvPreviewRow[];
  summary: { total: number; valid: number; errors: number; duplicates: number };
}

export interface AiDiagnostics {
  llmConfigured: boolean;
  chatModel: string | null;
  embeddingModel: string;
  baseUrlHost: string | null;
}

export interface Course {
  id: string;
  code: string;
  title: string;
  credits: number;
  description: string | null;
  syllabus: string | null;
  schedule: { days?: string[]; time?: string; room?: string } | null;
  department_id: string | null;
  department_name: string | null;
  instructor_id: string | null;
  instructor_name: string | null;
  session_id: string | null;
  session_name: string | null;
  is_current_session: boolean;
  is_personal?: boolean;
  owner_id?: string | null;
  university_id?: string | null;
  created_at: string;
}

export interface PageMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface Assignment {
  id: string;
  course_id: string;
  title: string;
  description: string | null;
  due_at: string | null;
  total_points: number;
  created_at: string;
  course_code: string;
  course_title: string;
  instructor_id: string;
  submission_id: string | null;
  submission_status: string | null;
  submitted_at: string | null;
  grade: string | null;
  feedback: string | null;
  submission_notes: string | null;
}

export interface Exam {
  id: string;
  course_id: string;
  title: string;
  exam_type: string;
  exam_date: string;
  start_time: string | null;
  duration_minutes: number | null;
  room: string | null;
  topics: string | null;
  course_code: string;
  course_title: string;
}

export interface DocumentItem {
  id: string;
  course_id: string | null;
  course_code: string | null;
  course_title: string | null;
  uploader_id: string;
  uploader_name: string | null;
  title: string;
  original_filename: string;
  mime_type: string;
  size_bytes: number;
  doc_type: string;
  status: 'processing' | 'ready' | 'failed';
  error: string | null;
  chunk_count: number;
  embedding_model: string | null;
  created_at: string;
}

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

export interface Announcement {
  id: string;
  course_id: string | null;
  course_code: string | null;
  author_id: string | null;
  author_name: string | null;
  title: string;
  body: string;
  created_at: string;
}

export interface Conversation {
  id: string;
  course_id: string | null;
  course_code: string | null;
  mode: 'general' | 'course' | 'study';
  title: string;
  message_count?: number;
  created_at: string;
  updated_at: string;
}

export interface ChatSource {
  documentId: string;
  documentTitle: string;
  courseCode: string | null;
  chunkIndex: number;
  content: string;
  similarity: number;
}

export interface ChatMessageItem {
  id: string;
  conversation_id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  sources: ChatSource[] | null;
  created_at: string;
}

export interface QuizQuestion {
  id: string;
  question_type: 'mcq' | 'true_false' | 'short_answer';
  question: string;
  options: string[];
  position: number;
}

export interface Quiz {
  id: string;
  topic: string | null;
  question_count: number;
  generation_mode: string | null;
  created_at: string;
  course_code: string | null;
  best_score?: string | null;
}

export interface QuizAttemptResult {
  score: number;
  total: number;
  review: Array<{
    questionId: string;
    question: string;
    options: string[];
    givenAnswer: string;
    correctAnswer: string;
    explanation: string;
    correct: boolean;
  }>;
}

export interface Flashcard {
  id: string;
  front: string;
  back: string;
  status: 'new' | 'learning' | 'mastered';
  is_difficult: boolean;
  course_code: string | null;
  created_at: string;
}

export interface StudyPlan {
  id: string;
  title: string;
  exam_date: string | null;
  hours_per_day: string | number;
  topics: string[];
  confidence: string | null;
  status: string;
  course_id: string | null;
  course_code: string | null;
  completed_tasks: number;
  total_tasks: number;
  created_at: string;
}

export interface StudyTask {
  id: string;
  plan_id: string;
  day_index: number;
  task_date: string;
  topic: string;
  description: string | null;
  hours: string | number;
  status: 'pending' | 'completed' | 'skipped';
}

export interface StudentDashboard {
  role: 'student';
  name: string;
  session: string | null;
  courses: Course[];
  upcomingAssignments: Array<{ id: string; title: string; due_at: string; course_code: string; submission_status: string | null }>;
  upcomingExams: Array<{ id: string; title: string; exam_date: string; start_time: string | null; room: string | null; course_code: string }>;
  overdueCount: number;
  attendancePercent: number | null;
  cgpa: number | null;
  gradedCredits: number;
  inProgressCredits: number;
  announcements: Announcement[];
  recentAi: Array<{ id: string; title: string; mode: string; updated_at: string }>;
  studyProgress: { active_plans: number; completed_tasks: number; total_tasks: number; planned_hours: number };
}

export interface InstructorDashboard {
  role: 'instructor';
  name: string;
  courses: Array<{ id: string; code: string; title: string; students: number; assignments: number; documents: number }>;
  upcomingAssignments: Array<{ id: string; title: string; due_at: string; course_code: string; submitted: number; total_students: number }>;
  upcomingExams: Array<{ id: string; title: string; exam_date: string; course_code: string }>;
  ungradedCount: number;
  announcements: Array<{ id: string; title: string; created_at: string; course_code: string | null }>;
}

export interface AdminDashboard {
  role: 'admin';
  name: string;
  session: string | null;
  totals: { students: number; instructors: number; courses: number; documents: number; documents_ready: number; active_users: number };
  aiUsage: { chats: number; quizzes: number; flashcards: number; plans: number };
  recentActivity: Array<{ id: number; action: string; entity: string | null; created_at: string; user_name: string | null }>;
  usersByRole: Array<{ role: string; count: number }>;
  docsByStatus: Array<{ status: string; count: number }>;
  enrollmentTrend: Array<{ code: string; students: number }>;
  aiByDay: Array<{ day: string; count: number }>;
  systemHealth: { nodeVersion: string; uptimeSeconds: number; database: string };
}

export interface AttendanceSummary {
  courseId: string;
  courseCode: string;
  courseTitle: string;
  counts: Record<string, number>;
  percent: number | null;
  total: number;
  belowThreshold: boolean;
}

export interface GradeReport {
  courses: Array<{ courseCode: string; courseTitle: string; credits: number; letter: string; points: number; semesterName: string }>;
  cgpa: number | null;
  totalCredits: number;
  earnedCredits: number;
  semesters: Array<{ semesterName: string; gpa: number; credits: number; courses: number }>;
  inProgressCredits: number;
  inProgressCourses: number;
}

export interface AiStatus {
  llmConfigured: boolean;
  chatModel: string | null;
  embeddingModel: string;
}
