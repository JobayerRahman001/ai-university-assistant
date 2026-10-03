import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  BookOpen, ClipboardList, CalendarClock, Percent, GraduationCap, Layers, Sparkles, Megaphone,
  AlertTriangle, ArrowRight, FolderOpen, Upload, BarChart3, Plus,
} from 'lucide-react';
import { dashboardApi } from '../../api/endpoints.js';
import { useAuth } from '../../context/AuthContext.js';
import { Badge, Button, Card, CardBody, CardHeader, EmptyState, ErrorState, PageLoader, ProgressBar, StatCard } from '../../components/ui.js';
import { ChartBox, TrendLine } from '../../components/Charts.js';
import { formatDate, daysUntil, relativeTime } from '../../lib/utils.js';
import type { AdminDashboard, InstructorDashboard, StudentDashboard } from '../../types/index.js';

export default function DashboardPage() {
  const { user } = useAuth();
  const { data, isLoading, isError, error, refetch } = useQuery({ queryKey: ['dashboard'], queryFn: () => dashboardApi.get() });

  if (isLoading) return <PageLoader />;
  if (isError) return <ErrorState message={error instanceof Error ? error.message : 'Failed to load dashboard'} onRetry={() => void refetch()} />;
  if (!data) return null;

  if (data.role === 'student') return <StudentHome data={data as StudentDashboard} firstName={user?.fullName.split(' ')[0] ?? ''} />;
  if (data.role === 'instructor') return <InstructorHome data={data as InstructorDashboard} firstName={user?.fullName.split(' ')[0] ?? ''} />;
  return <AdminHome data={data as AdminDashboard} firstName={user?.fullName.split(' ')[0] ?? ''} />;
}

function DeadlineChip({ due }: { due: string }) {
  const days = daysUntil(due);
  if (days === null) return null;
  if (days < 0) return <Badge tone="rose">Overdue</Badge>;
  if (days === 0) return <Badge tone="amber">Due today</Badge>;
  if (days <= 3) return <Badge tone="amber">Due in {days}d</Badge>;
  return <Badge tone="gray">Due {formatDate(due)}</Badge>;
}

/** Shown to new students with no academic data — never a blank dashboard. */
function SetupPanel({ firstName, emailVerified }: { firstName: string; emailVerified: boolean; overdueCount?: number }) {
  const actions = [
    { to: '/courses', icon: BookOpen, title: 'Add your first course', text: 'Create a personal course with code, title and credits.' },
    { to: '/grades', icon: BarChart3, title: 'Import academic data', text: 'Upload a CSV of courses and grades — we validate before importing.' },
    { to: '/assignments', icon: ClipboardList, title: 'Add an assignment', text: 'Track deadlines and progress for your coursework.' },
    { to: '/exams', icon: CalendarClock, title: 'Add an exam', text: 'Exam dates, rooms and topics with countdowns.' },
    { to: '/materials', icon: Upload, title: 'Upload study material', text: 'PDFs and lecture notes become searchable by the AI.' },
    { to: '/assistant', icon: Sparkles, title: 'Ask the AI Assistant', text: 'Questions about your data, answered from your records.' },
  ];
  return (
    <div className="space-y-6">
      <div className="rounded-2xl bg-gradient-to-br from-brand-700 via-brand-800 to-brand-950 p-8 text-white">
        <h1 className="text-2xl font-bold">Welcome to your Academic Assistant, {firstName}! 🎓</h1>
        <p className="mt-2 max-w-2xl text-sm text-brand-100/90">
          This is your personal academic workspace. Start by adding your first course — everything else
          (assignments, exams, attendance, CGPA, AI answers) builds on it. Your data is private to your account.
        </p>
        <div className="mt-5 flex flex-wrap gap-2">
          <Link to="/courses"><Button className="bg-white text-brand-800 hover:bg-brand-50"><Plus className="h-4 w-4" /> Add your first course</Button></Link>
          <Link to="/grades"><Button variant="outline" className="border-white/30 bg-white/10 text-white hover:bg-white/20">Import academic data</Button></Link>
        </div>
        {!emailVerified && (
          <p className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-amber-400/20 px-3 py-1.5 text-xs text-amber-100">
            <AlertTriangle className="h-3.5 w-3.5" /> Verify your email from Settings → Account to secure your account.
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {actions.map((a) => (
          <Link key={a.title} to={a.to}>
            <Card className="group h-full p-5 transition hover:border-brand-300 hover:shadow-md">
              <div className="mb-3 inline-flex rounded-lg bg-brand-50 p-2 text-brand-600">
                <a.icon className="h-5 w-5" />
              </div>
              <h3 className="flex items-center gap-1 text-sm font-semibold text-slate-900">
                {a.title} <ArrowRight className="h-3.5 w-3.5 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-brand-500" />
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">{a.text}</p>
            </Card>
          </Link>
        ))}
      </div>

      <Card>
        <CardHeader title="Why start with a course?" />
        <CardBody className="pt-4 text-sm leading-relaxed text-slate-600">
          Courses connect everything: assignments and exams belong to courses, attendance is tracked per course,
          grades feed your CGPA, and uploaded materials become searchable by the AI assistant. One course is all it
          takes to light up your dashboard.
        </CardBody>
      </Card>
    </div>
  );
}

// ─────────────────────────── Student ───────────────────────────
function StudentHome({ data, firstName }: { data: StudentDashboard; firstName: string }) {
  const { data: analytics } = useQuery({ queryKey: ['analytics-student'], queryFn: () => dashboardApi.studentAnalytics() });
  const { user } = useAuth();
  const gpaTrend = (analytics?.gpaTrend as Array<{ semester_name: string; gpa: number }>) ?? [];
  const completion = (analytics?.assignmentCompletion as Array<{ course_code: string; submitted: number; total: number }>) ?? [];

  // A brand-new student gets a guided setup panel instead of a blank dashboard.
  if (data.courses.length === 0 && data.gradedCredits === 0) {
    return <SetupPanel firstName={firstName} emailVerified={user?.emailVerified !== false} overdueCount={data.overdueCount} />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900">Good {new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 18 ? 'afternoon' : 'evening'}, {firstName} 👋</h1>
        <p className="mt-1 text-sm text-slate-500">
          {data.session ? <>Current semester: <span className="font-medium text-slate-700">{data.session}</span></> : 'No active semester set'}
          {data.overdueCount > 0 && (
            <span className="ml-2 inline-flex items-center gap-1 text-rose-600">
              <AlertTriangle className="h-3.5 w-3.5" /> {data.overdueCount} overdue assignment{data.overdueCount > 1 ? 's' : ''}
            </span>
          )}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Current CGPA" value={data.cgpa !== null ? data.cgpa.toFixed(2) : '—'} sub="4.0 scale" icon={<GraduationCap className="h-5 w-5" />} />
        <StatCard label="Attendance" value={data.attendancePercent !== null ? `${data.attendancePercent}%` : '—'} sub="across all courses" icon={<Percent className="h-5 w-5" />} tone="green" />
        <StatCard label="Credits earned" value={data.gradedCredits} sub={`${data.inProgressCredits} in progress`} icon={<BookOpen className="h-5 w-5" />} tone="purple" />
        <StatCard label="Pending tasks" value={data.upcomingAssignments.length} sub="upcoming deadlines" icon={<ClipboardList className="h-5 w-5" />} tone="amber" />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Upcoming deadlines" subtitle="Assignments and exams ahead" action={<Link to="/assignments" className="text-xs font-medium text-brand-600 hover:underline">View all</Link>} />
          <CardBody className="space-y-2 pt-4">
            {data.upcomingAssignments.length === 0 && data.upcomingExams.length === 0 && (
              <p className="py-4 text-center text-sm text-slate-400">Nothing due — enjoy the calm 🌤️</p>
            )}
            {data.upcomingAssignments.map((a) => (
              <Link key={`a-${a.id}`} to="/assignments" className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-2.5 text-sm hover:border-brand-200 hover:bg-brand-50/40">
                <div className="flex min-w-0 items-center gap-2.5">
                  <ClipboardList className="h-4 w-4 shrink-0 text-slate-400" />
                  <span className="truncate font-medium text-slate-800">{a.title}</span>
                  <Badge tone="blue">{a.course_code}</Badge>
                </div>
                <DeadlineChip due={a.due_at} />
              </Link>
            ))}
            {data.upcomingExams.map((x) => (
              <Link key={`x-${x.id}`} to="/exams" className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-2.5 text-sm hover:border-brand-200 hover:bg-brand-50/40">
                <div className="flex min-w-0 items-center gap-2.5">
                  <CalendarClock className="h-4 w-4 shrink-0 text-slate-400" />
                  <span className="truncate font-medium text-slate-800">{x.title}</span>
                  <Badge tone="rose">{x.course_code}</Badge>
                </div>
                <Badge tone="gray">{formatDate(x.exam_date)}{x.room ? ` · ${x.room}` : ''}</Badge>
              </Link>
            ))}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="My courses" subtitle={`${data.courses.length} active this semester`} action={<Link to="/courses" className="text-xs font-medium text-brand-600 hover:underline">Browse</Link>} />
          <CardBody className="space-y-2 pt-4">
            {data.courses.map((c) => (
              <Link key={c.id} to={`/courses/${c.id}`} className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2.5 text-sm hover:border-brand-200 hover:bg-brand-50/40">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Badge tone="blue">{c.code}</Badge>
                  <span className="truncate font-medium text-slate-800">{c.title}</span>
                </div>
                <span className="shrink-0 text-xs text-slate-400">{c.credits} cr · {c.instructor_name ?? 'TBA'}</span>
              </Link>
            ))}
            {data.courses.length === 0 && <EmptyState title="No courses yet" message="Enroll in courses to see them here." action={<Link to="/courses?scope=all"><Button size="sm">Browse courses</Button></Link>} />}
          </CardBody>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {gpaTrend.length > 0 && (
          <ChartBox title="Academic progress" subtitle="GPA per semester (4.0 scale)">
            <TrendLine data={gpaTrend.map((g) => ({ semester: g.semester_name, gpa: g.gpa }))} dataKey="gpa" name="GPA" unit="GPA" />
          </ChartBox>
        )}
        {completion.length > 0 && (
          <Card>
            <CardHeader title="Assignment completion" subtitle="Submitted vs total per course" />
            <CardBody className="space-y-3 pt-4">
              {completion.map((c) => {
                const pct = c.total > 0 ? Math.round((c.submitted / c.total) * 100) : 0;
                return (
                  <div key={c.course_code}>
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-700">{c.course_code}</span>
                      <span className="text-slate-400">{c.submitted}/{c.total} ({pct}%)</span>
                    </div>
                    <ProgressBar value={pct} tone={pct >= 80 ? 'green' : pct >= 50 ? 'blue' : 'rose'} />
                  </div>
                );
              })}
            </CardBody>
          </Card>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader
            title="AI Assistant"
            subtitle="Ask about your courses, generate quizzes and plans"
            action={<Link to="/assistant"><Button size="sm">Open assistant <ArrowRight className="h-3.5 w-3.5" /></Button></Link>}
          />
          <CardBody className="pt-4">
            {data.recentAi.length === 0 ? (
              <EmptyState icon={<Sparkles className="h-6 w-6" />} title="No AI activity yet" message="Start a conversation and it will appear here." action={<Link to="/assistant"><Button size="sm" variant="secondary">Ask your first question</Button></Link>} />
            ) : (
              <div className="space-y-2">
                {data.recentAi.map((c) => (
                  <Link key={c.id} to={`/assistant?c=${c.id}`} className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2.5 text-sm hover:border-brand-200 hover:bg-brand-50/40">
                    <span className="flex min-w-0 items-center gap-2.5">
                      <Sparkles className="h-4 w-4 shrink-0 text-brand-400" />
                      <span className="truncate font-medium text-slate-800">{c.title}</span>
                    </span>
                    <Badge tone="purple" className="capitalize">{c.mode}</Badge>
                  </Link>
                ))}
              </div>
            )}
          </CardBody>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Study progress" action={<Link to="/planner" className="text-xs font-medium text-brand-600 hover:underline">Planner</Link>} />
            <CardBody className="pt-4">
              {data.studyProgress.total_tasks > 0 ? (
                <>
                  <div className="mb-1 flex items-center justify-between text-xs text-slate-500">
                    <span>{data.studyProgress.completed_tasks}/{data.studyProgress.total_tasks} tasks completed</span>
                    <span>{data.studyProgress.planned_hours}h studied</span>
                  </div>
                  <ProgressBar
                    value={Math.round((data.studyProgress.completed_tasks / data.studyProgress.total_tasks) * 100)}
                    tone="green"
                  />
                  <p className="mt-2 text-xs text-slate-400">{data.studyProgress.active_plans} active plan{data.studyProgress.active_plans === 1 ? '' : 's'}</p>
                </>
              ) : (
                <p className="text-sm text-slate-400">No study plans yet.</p>
              )}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Announcements" action={<Link to="/announcements" className="text-xs font-medium text-brand-600 hover:underline">All</Link>} />
            <CardBody className="space-y-2.5 pt-4">
              {data.announcements.length === 0 && <p className="text-sm text-slate-400">No announcements.</p>}
              {data.announcements.slice(0, 3).map((a) => (
                <div key={a.id} className="rounded-lg border border-slate-100 p-2.5">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                    <Megaphone className="h-3.5 w-3.5 text-amber-500" /> {a.title}
                  </p>
                  <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">{a.body}</p>
                </div>
              ))}
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────── Instructor ───────────────────────────
function InstructorHome({ data, firstName }: { data: InstructorDashboard; firstName: string }) {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900">Welcome back, {firstName} 👋</h1>
        <p className="mt-1 text-sm text-slate-500">You teach {data.courses.length} course{data.courses.length === 1 ? '' : 's'} this term.</p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Courses" value={data.courses.length} icon={<BookOpen className="h-5 w-5" />} />
        <StatCard label="Students" value={data.courses.reduce((s, c) => s + c.students, 0)} sub="total enrollments" icon={<Layers className="h-5 w-5" />} tone="green" />
        <StatCard label="Awaiting grading" value={data.ungradedCount} sub="submissions" icon={<ClipboardList className="h-5 w-5" />} tone="amber" />
        <StatCard label="Materials ready" value={data.courses.reduce((s, c) => s + c.documents, 0)} sub="indexed for AI" icon={<Sparkles className="h-5 w-5" />} tone="purple" />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="My courses" subtitle="Click a course to manage it" />
          <CardBody className="space-y-2 pt-4">
            {data.courses.map((c) => (
              <Link key={c.id} to={`/courses/${c.id}`} className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2.5 text-sm hover:border-brand-200 hover:bg-brand-50/40">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Badge tone="blue">{c.code}</Badge>
                  <span className="truncate font-medium text-slate-800">{c.title}</span>
                </div>
                <span className="shrink-0 text-xs text-slate-400">{c.students} students · {c.assignments} assignments</span>
              </Link>
            ))}
            {data.courses.length === 0 && <EmptyState title="No courses yet" message="Create your first course from the My Courses page." />}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Upcoming deadlines & exams" />
          <CardBody className="space-y-2 pt-4">
            {data.upcomingAssignments.map((a) => (
              <div key={a.id} className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2.5 text-sm">
                <div className="flex min-w-0 items-center gap-2.5">
                  <ClipboardList className="h-4 w-4 shrink-0 text-slate-400" />
                  <span className="truncate font-medium text-slate-800">{a.title}</span>
                  <Badge tone="blue">{a.course_code}</Badge>
                </div>
                <span className="shrink-0 text-xs text-slate-400">
                  {a.submitted}/{a.total_students} submitted · due {formatDate(a.due_at)}
                </span>
              </div>
            ))}
            {data.upcomingExams.map((x) => (
              <div key={x.id} className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2.5 text-sm">
                <div className="flex min-w-0 items-center gap-2.5">
                  <CalendarClock className="h-4 w-4 shrink-0 text-slate-400" />
                  <span className="truncate font-medium text-slate-800">{x.title}</span>
                  <Badge tone="rose">{x.course_code}</Badge>
                </div>
                <span className="shrink-0 text-xs text-slate-400">{formatDate(x.exam_date)}</span>
              </div>
            ))}
            {data.upcomingAssignments.length === 0 && data.upcomingExams.length === 0 && <p className="py-4 text-center text-sm text-slate-400">Nothing scheduled.</p>}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

// ─────────────────────────── Admin ───────────────────────────
function AdminHome({ data, firstName }: { data: AdminDashboard; firstName: string }) {
  const { data: analytics } = useQuery({ queryKey: ['analytics-admin'], queryFn: () => dashboardApi.adminAnalytics() });
  const aiByDay = (analytics?.aiByDay as Array<{ day: string; count: number }>) ?? [];
  const uptimeH = Math.floor(data.systemHealth.uptimeSeconds / 3600);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900">System overview, {firstName}</h1>
        <p className="mt-1 text-sm text-slate-500">
          {data.session ? <>Active session: <span className="font-medium text-slate-700">{data.session}</span> · </> : null}
          API uptime {uptimeH}h · database: <code className="rounded bg-slate-100 px-1">{data.systemHealth.database}</code>
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Students" value={data.totals.students} sub={`${data.totals.active_users} active users`} icon={<Layers className="h-5 w-5" />} />
        <StatCard label="Instructors" value={data.totals.instructors} icon={<BookOpen className="h-5 w-5" />} tone="green" />
        <StatCard label="Courses" value={data.totals.courses} icon={<BookOpen className="h-5 w-5" />} tone="purple" />
        <StatCard label="Documents" value={data.totals.documents} sub={`${data.totals.documents_ready} AI-ready`} icon={<FolderOpen className="h-5 w-5" />} tone="amber" />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="AI usage" subtitle="Platform-wide activity" />
          <CardBody className="grid grid-cols-2 gap-3 pt-4 sm:grid-cols-4">
            {[
              { label: 'Chat messages', value: data.aiUsage.chats },
              { label: 'Quizzes', value: data.aiUsage.quizzes },
              { label: 'Flashcards', value: data.aiUsage.flashcards },
              { label: 'Study plans', value: data.aiUsage.plans },
            ].map((s) => (
              <div key={s.label} className="rounded-lg bg-slate-50 p-3 text-center">
                <p className="text-xl font-bold text-slate-900">{s.value}</p>
                <p className="mt-0.5 text-[11px] text-slate-500">{s.label}</p>
              </div>
            ))}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Recent activity" subtitle="Audit log" />
          <CardBody className="max-h-64 space-y-1.5 overflow-y-auto scroll-thin pt-4">
            {data.recentActivity.map((a) => (
              <div key={a.id} className="flex items-center justify-between rounded px-2 py-1.5 text-xs hover:bg-slate-50">
                <span className="font-mono text-slate-600">{a.action}</span>
                <span className="text-slate-400">{a.user_name ?? 'system'} · {relativeTime(a.created_at)}</span>
              </div>
            ))}
            {data.recentActivity.length === 0 && <p className="py-4 text-center text-sm text-slate-400">No activity yet.</p>}
          </CardBody>
        </Card>
      </div>

      {aiByDay.length > 0 && (
        <ChartBox title="AI messages per day" subtitle="Last 14 days">
          <TrendLine data={aiByDay.map((d) => ({ day: d.day.slice(5), count: d.count }))} dataKey="count" name="Messages" />
        </ChartBox>
      )}
    </div>
  );
}
