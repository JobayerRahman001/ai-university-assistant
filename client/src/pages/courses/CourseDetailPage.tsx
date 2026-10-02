import { useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft, Info, FolderOpen, ClipboardList, FileText, CalendarCheck, Megaphone, Sparkles, Send,
  Users, UserPlus, GraduationCap, Plus,
} from 'lucide-react';
import { coursesApi, assignmentsApi, examsApi, attendanceApi, announcementsApi, aiApi, gradesApi } from '../../api/endpoints.js';
import { streamChat } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.js';
import { useToast } from '../../context/ToastContext.js';
import { Badge, Button, Card, CardBody, CardHeader, ConfirmDialog, EmptyState, Field, Input, Modal, Select, Spinner, TableShell, Textarea } from '../../components/ui.js';
import { DocumentsPanel, StatusBadge } from '../../components/documents.js';
import { cn, formatDate, formatDateOnly, formatDateTime } from '../../lib/utils.js';
import type { ChatMessageItem, ChatSource } from '../../types/index.js';

type TabKey = 'overview' | 'materials' | 'assignments' | 'exams' | 'attendance' | 'announcements' | 'assistant' | 'roster';

export default function CourseDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<TabKey>('overview');
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [form, setForm] = useState({ title: '', description: '', syllabus: '' });

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['course', id],
    queryFn: () => coursesApi.get(id!),
    enabled: !!id,
  });

  const update = useMutation({
    mutationFn: () =>
      coursesApi.update(id!, {
        ...(form.title ? { title: form.title } : {}),
        ...(form.description ? { description: form.description } : {}),
        ...(form.syllabus ? { syllabus: form.syllabus } : {}),
      }),
    onSuccess: () => {
      toast('success', 'Course updated');
      setEditOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['course', id] });
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Update failed'),
  });

  const remove = useMutation({
    mutationFn: () => coursesApi.remove(id!),
    onSuccess: () => {
      toast('success', 'Course deleted');
      void queryClient.invalidateQueries({ queryKey: ['courses'] });
      window.location.hash = '#/courses';
      window.history.back();
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Delete failed'),
  });

  if (isLoading)
    return (
      <div className="space-y-4">
        <div className="h-8 w-64 animate-pulse rounded bg-slate-200" />
        <div className="h-64 animate-pulse rounded-xl bg-slate-100" />
      </div>
    );
  if (isError || !data) return <EmptyState title="Course not found" message={error instanceof Error ? error.message : undefined} action={<Link to="/courses"><Button size="sm">Back to courses</Button></Link>} />;

  const { course, stats, myEnrollment, canManage } = data;
  const isStudent = user?.role === 'student';
  const enrolled = !!myEnrollment;

  const tabs: Array<{ key: TabKey; label: string; icon: typeof Info; show: boolean }> = [
    { key: 'overview', label: 'Overview', icon: Info, show: true },
    { key: 'materials', label: 'Materials', icon: FolderOpen, show: true },
    { key: 'assignments', label: 'Assignments', icon: ClipboardList, show: true },
    { key: 'exams', label: 'Exams', icon: FileText, show: true },
    { key: 'attendance', label: 'Attendance', icon: CalendarCheck, show: true },
    { key: 'announcements', label: 'Announcements', icon: Megaphone, show: true },
    { key: 'assistant', label: 'AI Assistant', icon: Sparkles, show: true },
    { key: 'roster', label: 'Students', icon: Users, show: canManage },
  ];

  return (
    <div>
      <Link to="/courses" className="mb-4 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-brand-600">
        <ArrowLeft className="h-4 w-4" /> All courses
      </Link>

      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <Badge tone="blue">{course.code}</Badge>
            <h1 className="text-xl font-bold tracking-tight text-slate-900">{course.title}</h1>
          </div>
          <p className="mt-1 text-sm text-slate-500">
            {course.credits} credits · {course.instructor_name ?? 'Instructor TBA'}
            {course.session_name ? ` · ${course.session_name}` : ''}
            {course.department_name ? ` · ${course.department_name}` : ''}
            {isStudent && enrolled && myEnrollment?.status === 'active' && <Badge tone="green" className="ml-2">Enrolled</Badge>}
          </p>
        </div>
        {isStudent && !enrolled && (
          <Button onClick={() => coursesApi.enroll(course.id).then(() => { toast('success', 'Enrolled'); void queryClient.invalidateQueries({ queryKey: ['course', id] }); })}>
            <UserPlus className="h-4 w-4" /> Enroll in course
          </Button>
        )}
        {canManage && (
          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setForm({ title: course.title, description: course.description ?? '', syllabus: course.syllabus ?? '' });
                setEditOpen(true);
              }}
            >
              Edit course
            </Button>
            {user?.role === 'admin' && (
              <Button variant="danger" onClick={() => setDeleteOpen(true)}>
                Delete
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="mb-5 flex gap-1 overflow-x-auto border-b border-slate-200 pb-px">
        {tabs.filter((t) => t.show).map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={cn(
              'flex shrink-0 items-center gap-1.5 rounded-t-lg px-3.5 py-2 text-sm font-medium transition',
              tab === t.key ? 'border-b-2 border-brand-600 text-brand-700' : 'text-slate-500 hover:text-slate-800',
            )}
          >
            <t.icon className="h-4 w-4" /> {t.label}
          </button>
        ))}
      </div>

      {tab === 'overview' && <OverviewTab course={course} stats={stats} syllabus={course.syllabus} />}
      {tab === 'materials' && <DocumentsPanel courseId={course.id} canUpload fixedCourse />}
      {tab === 'assignments' && <AssignmentsTab courseId={course.id} canManage={canManage} />}
      {tab === 'exams' && <ExamsTab courseId={course.id} canManage={canManage} />}
      {tab === 'attendance' && <AttendanceTab courseId={course.id} canManage={canManage} />}
      {tab === 'announcements' && <AnnouncementsTab courseId={course.id} canManage={canManage} />}
      {tab === 'assistant' && <CourseAssistantTab courseId={course.id} courseCode={course.code} canUse={isStudent ? enrolled : true} />}
      {tab === 'roster' && canManage && <RosterTab courseId={course.id} />}

      <Modal open={editOpen} onClose={() => setEditOpen(false)} title="Edit course" wide>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); update.mutate(); }}>
          <Field label="Title">
            <Input value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} />
          </Field>
          <Field label="Description">
            <Textarea value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} />
          </Field>
          <Field label="Syllabus" hint="Shown to enrolled students; one line per week works well.">
            <Textarea rows={6} value={form.syllabus} onChange={(e) => setForm((f) => ({ ...f, syllabus: e.target.value }))} />
          </Field>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="outline" onClick={() => setEditOpen(false)}>Cancel</Button>
            <Button type="submit" loading={update.isPending}>Save changes</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={() => remove.mutate()}
        title="Delete course?"
        message={`This permanently deletes ${course.code} — ${course.title} with all its assignments, exams, materials and enrollments. This cannot be undone.`}
        loading={remove.isPending}
      />
    </div>
  );
}

// ─────────────────────────── Overview ───────────────────────────
function OverviewTab({ course, stats, syllabus }: { course: { description: string | null; schedule: { days?: string[]; time?: string; room?: string } | null }; stats: { students: number; assignments: number; exams: number; documents: number }; syllabus: string | null }) {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        <Card>
          <CardHeader title="About this course" />
          <CardBody className="pt-4 text-sm leading-relaxed text-slate-600">
            {course.description ?? 'No description yet.'}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Syllabus" />
          <CardBody className="pt-4">
            {syllabus ? (
              <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-slate-600">{syllabus}</pre>
            ) : (
              <p className="text-sm text-slate-400">The instructor has not published a syllabus yet.</p>
            )}
          </CardBody>
        </Card>
      </div>
      <div className="space-y-4">
        <Card>
          <CardHeader title="Schedule" />
          <CardBody className="pt-4 text-sm text-slate-600">
            {course.schedule?.time ? (
              <>
                <p className="font-medium text-slate-800">{course.schedule.days?.join(' · ') ?? '—'}</p>
                <p>{course.schedule.time}</p>
                {course.schedule.room && <p className="text-slate-500">Room {course.schedule.room}</p>}
              </>
            ) : (
              <p className="text-slate-400">No schedule published.</p>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="At a glance" />
          <CardBody className="grid grid-cols-2 gap-3 pt-4">
            {[
              { label: 'Students', value: stats.students },
              { label: 'Assignments', value: stats.assignments },
              { label: 'Exams', value: stats.exams },
              { label: 'AI-ready docs', value: stats.documents },
            ].map((s) => (
              <div key={s.label} className="rounded-lg bg-slate-50 p-3 text-center">
                <p className="text-lg font-bold text-slate-900">{s.value}</p>
                <p className="text-[11px] text-slate-500">{s.label}</p>
              </div>
            ))}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

// ─────────────────────────── Assignments tab ───────────────────────────
function AssignmentsTab({ courseId, canManage }: { courseId: string; canManage: boolean }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ title: '', description: '', dueAt: '', totalPoints: 100 });

  const { data, isLoading } = useQuery({
    queryKey: ['assignments', courseId],
    queryFn: () => assignmentsApi.list({ courseId }),
  });

  const create = useMutation({
    mutationFn: () =>
      assignmentsApi.create({
        courseId,
        title: form.title,
        description: form.description || undefined,
        dueAt: form.dueAt ? new Date(form.dueAt).toISOString() : null,
        totalPoints: Number(form.totalPoints),
      }),
    onSuccess: () => {
      toast('success', 'Assignment created — enrolled students notified');
      setCreateOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['assignments', courseId] });
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Could not create assignment'),
  });

  return (
    <div className="space-y-4">
      {canManage && (
        <div className="flex justify-end">
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" /> New assignment
          </Button>
        </div>
      )}
      {isLoading ? (
        <div className="h-40 animate-pulse rounded-xl bg-slate-100" />
      ) : (data?.assignments ?? []).length === 0 ? (
        <EmptyState icon={<ClipboardList className="h-6 w-6" />} title="No assignments" message={canManage ? 'Create the first assignment for this course.' : 'Nothing assigned yet.'} />
      ) : (
        <div className="space-y-2">
          {data!.assignments.map((a) => (
            <Card key={a.id} className="px-4 py-3.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900">{a.title}</p>
                  {a.description && <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">{a.description}</p>}
                  <p className="mt-1 text-xs text-slate-400">
                    {a.due_at ? `Due ${formatDateTime(a.due_at)}` : 'No deadline'} · {a.total_points} points
                    {a.submission_status && ` · your status: ${a.submission_status.replace('_', ' ')}`}
                    {a.grade !== null && ` · graded ${a.grade}/${a.total_points}`}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {a.submission_status === 'graded' && <Badge tone="green">Graded</Badge>}
                  {a.submission_status === 'submitted' && <Badge tone="blue">Submitted</Badge>}
                  {a.submission_status === 'in_progress' && <Badge tone="amber">In progress</Badge>}
                  {canManage && <ManageAssignmentButtons assignmentId={a.id} />}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="New assignment">
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
          <Field label="Title"><Input required value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} /></Field>
          <Field label="Description"><Textarea value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Due date"><Input type="datetime-local" value={form.dueAt} onChange={(e) => setForm((f) => ({ ...f, dueAt: e.target.value }))} /></Field>
            <Field label="Total points"><Input type="number" min={1} value={form.totalPoints} onChange={(e) => setForm((f) => ({ ...f, totalPoints: Number(e.target.value) }))} /></Field>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" loading={create.isPending}>Create</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

function ManageAssignmentButtons({ assignmentId }: { assignmentId: string }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: () => assignmentsApi.remove(assignmentId),
    onSuccess: () => {
      toast('success', 'Assignment deleted');
      void queryClient.invalidateQueries({ queryKey: ['assignments'] });
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Delete failed'),
  });
  return (
    <Button variant="ghost" size="sm" onClick={() => { if (window.confirm('Delete this assignment?')) remove.mutate(); }}>
      Delete
    </Button>
  );
}

// ─────────────────────────── Exams tab ───────────────────────────
function ExamsTab({ courseId, canManage }: { courseId: string; canManage: boolean }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ title: '', examType: 'midterm', examDate: '', startTime: '', durationMinutes: 90, room: '', topics: '' });

  const { data, isLoading } = useQuery({
    queryKey: ['exams', courseId],
    queryFn: () => examsApi.list({ courseId }),
  });

  const create = useMutation({
    mutationFn: () =>
      examsApi.create({
        courseId,
        title: form.title,
        examType: form.examType,
        examDate: form.examDate,
        startTime: form.startTime || undefined,
        durationMinutes: form.durationMinutes ? Number(form.durationMinutes) : undefined,
        room: form.room || undefined,
        topics: form.topics || undefined,
      }),
    onSuccess: () => {
      toast('success', 'Exam scheduled — enrolled students notified');
      setCreateOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['exams', courseId] });
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Could not schedule exam'),
  });

  return (
    <div className="space-y-4">
      {canManage && (
        <div className="flex justify-end">
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" /> Schedule exam
          </Button>
        </div>
      )}
      {isLoading ? (
        <div className="h-32 animate-pulse rounded-xl bg-slate-100" />
      ) : (data?.exams ?? []).length === 0 ? (
        <EmptyState icon={<FileText className="h-6 w-6" />} title="No exams scheduled" />
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {data!.exams.map((x) => {
            const upcoming = new Date(x.exam_date) >= new Date(new Date().toDateString());
            return (
              <Card key={x.id} className="p-4">
                <div className="flex items-start justify-between">
                  <Badge tone={x.exam_type === 'final' ? 'rose' : x.exam_type === 'midterm' ? 'amber' : 'gray'} className="capitalize">{x.exam_type}</Badge>
                  <Badge tone={upcoming ? 'blue' : 'gray'}>{upcoming ? 'Upcoming' : 'Completed'}</Badge>
                </div>
                <p className="mt-2 text-sm font-semibold text-slate-900">{x.title}</p>
                <p className="mt-1 text-xs text-slate-500">
                  {formatDateOnly(x.exam_date)}
                  {x.start_time ? ` · ${x.start_time}` : ''}
                  {x.duration_minutes ? ` · ${x.duration_minutes} min` : ''}
                  {x.room ? ` · ${x.room}` : ''}
                </p>
                {x.topics && <p className="mt-1.5 line-clamp-2 text-xs text-slate-400">Topics: {x.topics}</p>}
                {canManage && (
                  <Button variant="ghost" size="sm" className="mt-2 px-2 text-rose-500" onClick={() => { if (window.confirm('Delete this exam?')) examsApi.remove(x.id).then(() => { toast('success', 'Exam deleted'); void queryClient.invalidateQueries({ queryKey: ['exams', courseId] }); }); }}>
                    Delete
                  </Button>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Schedule exam" wide>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
          <Field label="Title"><Input required value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} placeholder="Midterm Exam" /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Type">
              <Select value={form.examType} onChange={(e) => setForm((f) => ({ ...f, examType: e.target.value }))}>
                <option value="quiz">Quiz</option>
                <option value="midterm">Midterm</option>
                <option value="final">Final</option>
                <option value="other">Other</option>
              </Select>
            </Field>
            <Field label="Date"><Input type="date" required value={form.examDate} onChange={(e) => setForm((f) => ({ ...f, examDate: e.target.value }))} /></Field>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Start time"><Input type="time" value={form.startTime} onChange={(e) => setForm((f) => ({ ...f, startTime: e.target.value }))} /></Field>
            <Field label="Duration (min)"><Input type="number" min={10} value={form.durationMinutes} onChange={(e) => setForm((f) => ({ ...f, durationMinutes: Number(e.target.value) }))} /></Field>
            <Field label="Room"><Input value={form.room} onChange={(e) => setForm((f) => ({ ...f, room: e.target.value }))} placeholder="Hall A" /></Field>
          </div>
          <Field label="Topics covered"><Textarea rows={2} value={form.topics} onChange={(e) => setForm((f) => ({ ...f, topics: e.target.value }))} /></Field>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" loading={create.isPending}>Schedule</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

// ─────────────────────────── Attendance tab ───────────────────────────
function AttendanceTab({ courseId, canManage }: { courseId: string; canManage: boolean }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [sessionDate, setSessionDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [marks, setMarks] = useState<Record<string, string>>({});

  const { data, isLoading } = useQuery({
    queryKey: ['attendance', courseId],
    queryFn: () => attendanceApi.course(courseId),
  });
  const roster = useQuery({
    queryKey: ['course-students', courseId],
    queryFn: () => coursesApi.students(courseId),
    enabled: canManage,
  });

  const record = useMutation({
    mutationFn: () =>
      attendanceApi.record({
        courseId,
        sessionDate,
        entries: Object.entries(marks).map(([studentId, status]) => ({ studentId, status })),
      }),
    onSuccess: (res) => {
      toast('success', `Attendance saved for ${res.recorded} student${res.recorded === 1 ? '' : 's'}${res.warned ? ` · ${res.warned} low-attendance warning(s) sent` : ''}`);
      setMarks({});
      void queryClient.invalidateQueries({ queryKey: ['attendance', courseId] });
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Could not save attendance'),
  });

  if (isLoading) return <div className="h-40 animate-pulse rounded-xl bg-slate-100" />;

  return (
    <div className="space-y-4">
      {canManage && (
        <Card>
          <CardHeader title="Mark attendance" subtitle="Record who attended a class session" />
          <CardBody className="space-y-3 pt-4">
            <div className="flex flex-wrap items-center gap-3">
              <Field label="Session date">
                <Input type="date" value={sessionDate} onChange={(e) => setSessionDate(e.target.value)} className="w-44" />
              </Field>
              <Button
                className="mt-5"
                size="sm"
                loading={record.isPending}
                disabled={Object.keys(marks).length === 0}
                onClick={() => record.mutate()}
              >
                Save attendance ({Object.keys(marks).length})
              </Button>
            </div>
            {roster.isLoading ? (
              <Spinner />
            ) : (
              <div className="space-y-1.5">
                {(roster.data?.students ?? []).map((s) => (
                  <div key={s.id} className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-sm">
                    <div>
                      <p className="font-medium text-slate-800">{s.full_name}</p>
                      <p className="text-xs text-slate-400">{s.student_number ?? s.email} · {s.attendance_percent !== null && s.attendance_percent !== undefined ? `${s.attendance_percent}% overall` : 'no records'}</p>
                    </div>
                    <div className="flex gap-1">
                      {(['present', 'late', 'excused', 'absent'] as const).map((status) => (
                        <button
                          key={status}
                          onClick={() => setMarks((m) => ({ ...m, [s.id]: status }))}
                          className={cn(
                            'rounded-md px-2.5 py-1 text-xs font-medium capitalize transition',
                            marks[s.id] === status
                              ? status === 'present'
                                ? 'bg-emerald-100 text-emerald-800 ring-1 ring-emerald-300'
                                : status === 'absent'
                                  ? 'bg-rose-100 text-rose-800 ring-1 ring-rose-300'
                                  : 'bg-amber-100 text-amber-800 ring-1 ring-amber-300'
                              : 'bg-slate-50 text-slate-500 hover:bg-slate-100',
                          )}
                        >
                          {status}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardBody>
        </Card>
      )}

      <Card>
        <CardHeader title="Attendance records" subtitle={canManage ? 'All recorded sessions' : 'Your records for this course'} />
        <CardBody className="pt-2">
          {data?.summary && (
            <div className="mb-3 flex items-center gap-3 rounded-lg bg-slate-50 px-4 py-2.5 text-sm">
              <span className="font-semibold text-slate-800">{data.summary.percent !== null ? `${data.summary.percent}%` : 'No records'}</span>
              <span className="text-xs text-slate-500">
                {data.summary.counts.present} present · {data.summary.counts.late} late · {data.summary.counts.excused} excused · {data.summary.counts.absent} absent
              </span>
              {data.summary.belowThreshold && <Badge tone="rose">Below {data.threshold}% requirement</Badge>}
            </div>
          )}
          {(data?.records ?? []).length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-400">No attendance recorded yet.</p>
          ) : (
            <TableShell head={<tr><th className="px-3 py-2">Date</th><th className="px-3 py-2">Status</th></tr>}>
              {(data?.records ?? []).slice(0, 30).map((r) => (
                <tr key={r.id}>
                  <td className="px-3 py-2 text-slate-700">{formatDateOnly(r.session_date)}</td>
                  <td className="px-3 py-2">
                    <Badge tone={r.status === 'present' ? 'green' : r.status === 'absent' ? 'rose' : 'amber'} className="capitalize">{r.status}</Badge>
                  </td>
                </tr>
              ))}
            </TableShell>
          )}
        </CardBody>
      </Card>
    </div>
  );
}

// ─────────────────────────── Announcements tab ───────────────────────────
function AnnouncementsTab({ courseId, canManage }: { courseId: string; canManage: boolean }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ title: '', body: '' });

  const { data, isLoading } = useQuery({
    queryKey: ['announcements', courseId],
    queryFn: () => announcementsApi.list(courseId),
  });

  const create = useMutation({
    mutationFn: () => announcementsApi.create({ courseId, title: form.title, body: form.body }),
    onSuccess: () => {
      toast('success', 'Announcement posted — enrolled students notified');
      setForm({ title: '', body: '' });
      void queryClient.invalidateQueries({ queryKey: ['announcements', courseId] });
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Could not post announcement'),
  });

  return (
    <div className="space-y-4">
      {canManage && (
        <Card>
          <CardHeader title="Post an announcement" />
          <CardBody className="pt-4">
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                create.mutate();
              }}
            >
              <Input required placeholder="Title" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} />
              <Textarea required placeholder="What should students know?" value={form.body} onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))} />
              <div className="flex justify-end">
                <Button type="submit" size="sm" loading={create.isPending}>Post announcement</Button>
              </div>
            </form>
          </CardBody>
        </Card>
      )}
      {isLoading ? (
        <div className="h-32 animate-pulse rounded-xl bg-slate-100" />
      ) : (data?.announcements ?? []).length === 0 ? (
        <EmptyState icon={<Megaphone className="h-6 w-6" />} title="No announcements" />
      ) : (
        <div className="space-y-2">
          {data!.announcements.map((a) => (
            <Card key={a.id} className="p-4">
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm font-semibold text-slate-900">{a.title}</p>
                {canManage && (
                  <Button variant="ghost" size="sm" className="text-rose-500" onClick={() => announcementsApi.remove(a.id).then(() => { toast('success', 'Deleted'); void queryClient.invalidateQueries({ queryKey: ['announcements', courseId] }); })}>
                    Delete
                  </Button>
                )}
              </div>
              <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">{a.body}</p>
              <p className="mt-2 text-xs text-slate-400">{a.author_name ?? 'Staff'} · {formatDateTime(a.created_at)}</p>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

// ─────────────────────────── Roster tab ───────────────────────────
function RosterTab({ courseId }: { courseId: string }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [gradeFor, setGradeFor] = useState<{ enrollmentId: string; name: string } | null>(null);
  const [letter, setLetter] = useState('A');

  const { data, isLoading } = useQuery({ queryKey: ['course-students', courseId], queryFn: () => coursesApi.students(courseId) });
  const course = useQuery({ queryKey: ['course', courseId], queryFn: () => coursesApi.get(courseId) });

  const postGrade = useMutation({
    mutationFn: (input: { enrollmentId: string; letter: string }) => gradesApi.post(input.enrollmentId, input.letter),
    onSuccess: () => {
      toast('success', 'Grade posted — student notified');
      setGradeFor(null);
      void queryClient.invalidateQueries({ queryKey: ['course-students', courseId] });
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Could not post grade'),
  });

  if (isLoading) return <div className="h-40 animate-pulse rounded-xl bg-slate-100" />;

  return (
    <>
      <Card>
        <CardHeader title="Enrolled students" subtitle={`${data?.students.length ?? 0} students`} />
        <CardBody className="pt-2">
          <TableShell head={<tr><th className="px-3 py-2">Student</th><th className="px-3 py-2">Number</th><th className="px-3 py-2">Attendance</th><th className="px-3 py-2">Grade</th><th className="px-3 py-2"></th></tr>} empty={(data?.students.length ?? 0) === 0}>
            {(data?.students ?? []).map((s) => (
              <tr key={s.id} className="hover:bg-slate-50">
                <td className="px-3 py-2.5">
                  <p className="font-medium text-slate-800">{s.full_name}</p>
                  <p className="text-xs text-slate-400">{s.email}</p>
                </td>
                <td className="px-3 py-2.5 text-slate-600">{s.student_number ?? '—'}</td>
                <td className="px-3 py-2.5">{s.attendance_percent !== null ? `${s.attendance_percent}%` : '—'}</td>
                <td className="px-3 py-2.5">{s.grade ? <Badge tone="green">{s.grade}</Badge> : <span className="text-xs text-slate-400">Not graded</span>}</td>
                <td className="px-3 py-2.5 text-right">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setGradeFor({ enrollmentId: s.id, name: s.full_name });
                      setLetter(s.grade ?? 'A');
                    }}
                  >
                    <GraduationCap className="h-3.5 w-3.5" /> {s.grade ? 'Edit grade' : 'Set grade'}
                  </Button>
                </td>
              </tr>
            ))}
          </TableShell>
        </CardBody>
      </Card>

      <Modal open={!!gradeFor} onClose={() => setGradeFor(null)} title={`Set final grade — ${gradeFor?.name ?? ''}`}>
        <div className="space-y-3">
          <Field label="Letter grade" hint="Grade points follow the standard 4.0 scale (A=4.0, A-=3.7, …, F=0).">
            <Select value={letter} onChange={(e) => setLetter(e.target.value)}>
              {['A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D+', 'D', 'F'].map((g) => (
                <option key={g} value={g}>{g}</option>
              ))}
            </Select>
          </Field>
          <p className="text-xs text-slate-400">Course: {course.data?.course.code}</p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setGradeFor(null)}>Cancel</Button>
            <Button loading={postGrade.isPending} onClick={() => gradeFor && postGrade.mutate({ enrollmentId: gradeFor.enrollmentId, letter })}>
              Post grade
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}

// ─────────────────────────── Course AI tab ───────────────────────────
function CourseAssistantTab({ courseId, courseCode, canUse }: { courseId: string; courseCode: string; canUse: boolean }) {
  const { toast } = useToast();
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [sources, setSources] = useState<ChatSource[]>([]);
  const bottomRef = useRef<HTMLDivElement>(null);
  const [conversationId, setConversationId] = useState<string | undefined>(undefined);
  void useMemo;

  if (!canUse) {
    return <EmptyState icon={<Sparkles className="h-6 w-6" />} title="Enroll to use the course assistant" message="The AI assistant answers strictly from this course's materials — enroll first." />;
  }

  const send = async () => {
    const message = input.trim();
    if (!message || streaming) return;
    setInput('');
    setStreaming(true);
    const optimistic: ChatMessageItem = {
      id: `tmp-${Date.now()}`,
      conversation_id: conversationId ?? '',
      role: 'user',
      content: message,
      sources: null,
      created_at: new Date().toISOString(),
    };
    setMessages((m) => [...m, optimistic]);
    let assistantText = '';
    const assistantEntry: ChatMessageItem = {
      id: `tmp-a-${Date.now()}`,
      conversation_id: conversationId ?? '',
      role: 'assistant',
      content: '',
      sources: null,
      created_at: new Date().toISOString(),
    };
    setMessages((m) => [...m, assistantEntry]);

    await streamChat(
      '/api/ai/chat/stream',
      { conversationId, mode: 'course', courseId, message },
      {
        onMeta: (meta) => {
          setConversationId(meta.conversationId);
          setSources((meta.sources as ChatSource[]) ?? []);
        },
        onDelta: (text) => {
          assistantText += text;
          setMessages((m) => m.map((x) => (x.id === assistantEntry.id ? { ...x, content: assistantText } : x)));
        },
        onError: (msg) => {
          toast('error', msg);
          setMessages((m) => m.filter((x) => x.id !== assistantEntry.id));
        },
      },
    ).finally(() => {
      setStreaming(false);
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    });
  };

  return (
    <Card className="flex h-[560px] flex-col">
      <CardHeader title={`Course assistant — ${courseCode}`} subtitle="Answers are grounded in this course's uploaded materials with citations" />
      <div className="flex-1 space-y-4 overflow-y-auto scroll-thin p-5">
        {messages.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <Sparkles className="mb-3 h-8 w-8 text-brand-300" />
            <p className="text-sm font-medium text-slate-700">Ask anything about {courseCode}</p>
            <p className="mt-1 max-w-sm text-xs text-slate-400">Try “Explain lexical analysis according to my lecture notes” or “What topics does the midterm cover?”</p>
          </div>
        )}
        {messages.map((m) => (
          <div key={m.id} className={cn('flex', m.role === 'user' ? 'justify-end' : 'justify-start')}>
            <div
              className={cn(
                'max-w-[85%] rounded-2xl px-4 py-2.5',
                m.role === 'user' ? 'bg-brand-600 text-white' : 'markdown-body border border-slate-200 bg-white text-slate-800',
                m.content === '' && 'opacity-60',
              )}
            >
              {m.role === 'assistant' ? <MarkdownLite text={m.content} /> : <p className="whitespace-pre-wrap text-sm">{m.content}</p>}
            </div>
          </div>
        ))}
        {sources.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            <span className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Sources:</span>
            {sources.map((s, i) => (
              <Badge key={i} tone="blue">
                {s.courseCode ? `${s.courseCode} · ` : ''}
                {s.documentTitle}
              </Badge>
            ))}
          </div>
        )}
        <div ref={bottomRef} />
      </div>
      <div className="border-t border-slate-100 p-3">
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <Input value={input} onChange={(e) => setInput(e.target.value)} placeholder={`Ask about ${courseCode}…`} disabled={streaming} />
          <Button type="submit" loading={streaming} disabled={!input.trim()}>
            <Send className="h-4 w-4" />
          </Button>
        </form>
      </div>
    </Card>
  );
}

export function MarkdownLite({ text }: { text: string }) {
  // Lightweight renderer — react-markdown is used on the full assistant page;
  // this keeps course tab bubbles snappy while still showing structure.
  if (!text) return <Spinner className="h-4 w-4" />;
  return (
    <div className="markdown-body">
      {text.split(/```/).map((segment, i) =>
        i % 2 === 1 ? (
          <pre key={i}><code>{segment.replace(/^\w+\n/, '')}</code></pre>
        ) : (
          <span key={i} className="whitespace-pre-wrap">{segment}</span>
        ),
      )}
    </div>
  );
}
