import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Plus, Users, Search } from 'lucide-react';
import { coursesApi } from '../../api/endpoints.js';
import { useAuth } from '../../context/AuthContext.js';
import { useToast } from '../../context/ToastContext.js';
import { Badge, Button, Card, EmptyState, Field, Input, Modal, PageHeader, Select, Skeleton } from '../../components/ui.js';
import { cn } from '../../lib/utils.js';

export default function CoursesPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [scope, setScope] = useState<'enrolled' | 'teaching' | 'all'>(user?.role === 'student' ? 'enrolled' : 'teaching');
  const [q, setQ] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ code: '', title: '', credits: 3, description: '' });

  const { data, isLoading } = useQuery({
    queryKey: ['courses', scope, q],
    queryFn: () => coursesApi.list({ scope, q: q || undefined }),
  });

  const create = useMutation({
    mutationFn: () => coursesApi.create({ code: form.code, title: form.title, credits: Number(form.credits), description: form.description }),
    onSuccess: () => {
      toast('success', 'Course created');
      setCreateOpen(false);
      setForm({ code: '', title: '', credits: 3, description: '' });
      void queryClient.invalidateQueries({ queryKey: ['courses'] });
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Could not create course'),
  });

  const enroll = useMutation({
    mutationFn: (id: string) => coursesApi.enroll(id),
    onSuccess: () => {
      toast('success', 'Enrolled successfully');
      void queryClient.invalidateQueries({ queryKey: ['courses'] });
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Enrollment failed'),
  });

  const canCreate = user?.role === 'instructor' || user?.role === 'admin';
  const courses = data?.courses ?? [];

  return (
    <div>
      <PageHeader
        title={user?.role === 'student' ? 'My Courses' : 'Courses'}
        subtitle={user?.role === 'student' ? 'Everything you are enrolled in this semester.' : 'Courses you teach and all course catalog.'}
        action={
          <div className="flex gap-2">
            {canCreate && (
              <Button onClick={() => setCreateOpen(true)}>
                <Plus className="h-4 w-4" /> New course
              </Button>
            )}
          </div>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="flex rounded-lg border border-slate-200 bg-white p-0.5">
          {user?.role === 'student' && (
            <>
              <ScopeTab active={scope === 'enrolled'} onClick={() => setScope('enrolled')}>Enrolled</ScopeTab>
              <ScopeTab active={scope === 'all'} onClick={() => setScope('all')}>Browse all</ScopeTab>
            </>
          )}
          {user?.role === 'instructor' && (
            <>
              <ScopeTab active={scope === 'teaching'} onClick={() => setScope('teaching')}>Teaching</ScopeTab>
              <ScopeTab active={scope === 'all'} onClick={() => setScope('all')}>All courses</ScopeTab>
            </>
          )}
          {user?.role === 'admin' && <ScopeTab active onClick={() => setScope('all')}>All courses</ScopeTab>}
        </div>
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by code or title…" className="pl-9" />
        </div>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <Skeleton key={i} className="h-40" />
          ))}
        </div>
      ) : courses.length === 0 ? (
        <EmptyState
          icon={<BookOpen className="h-6 w-6" />}
          title={scope === 'all' ? 'No courses found' : 'No courses yet'}
          message={scope === 'all' ? 'Try a different search.' : user?.role === 'student' ? 'Switch to “Browse all” to enroll in a course.' : 'Create your first course to get started.'}
          action={
            user?.role === 'student' && scope !== 'all' ? (
              <Button size="sm" onClick={() => setScope('all')}>
                Browse all courses
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {courses.map((course) => (
            <CourseCard key={course.id} course={course} enrolled={scope === 'enrolled'} onEnroll={() => enroll.mutate(course.id)} enrolling={enroll.isPending} />
          ))}
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create course">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate();
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <Field label="Course code">
              <Input required value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))} placeholder="CSE313" />
            </Field>
            <Field label="Credits">
              <Input type="number" min={1} max={12} required value={form.credits} onChange={(e) => setForm((f) => ({ ...f, credits: Number(e.target.value) }))} />
            </Field>
          </div>
          <Field label="Title">
            <Input required value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} placeholder="Compiler Design" />
          </Field>
          <Field label="Description">
            <Input value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} placeholder="Short course summary" />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={create.isPending}>
              Create
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

function ScopeTab({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className={cn('rounded-md px-3 py-1.5 text-xs font-medium transition', active ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900')}>
      {children}
    </button>
  );
}

function CourseCard({ course, enrolled, onEnroll, enrolling }: { course: { id: string; code: string; title: string; credits: number; instructor_name: string | null; session_name: string | null; description: string | null; schedule: { days?: string[]; time?: string; room?: string } | null }; enrolled: boolean; onEnroll: () => void; enrolling: boolean }) {
  return (
    <Card className="group flex flex-col p-5 transition hover:border-brand-300 hover:shadow-md">
      <div className="flex items-start justify-between">
        <Badge tone="blue">{course.code}</Badge>
        <span className="text-xs text-slate-400">{course.credits} credits</span>
      </div>
      <Link to={`/courses/${course.id}`} className="mt-2.5 block">
        <h3 className="font-semibold text-slate-900 group-hover:text-brand-700">{course.title}</h3>
      </Link>
      {course.description && <p className="mt-1 line-clamp-2 text-xs text-slate-500">{course.description}</p>}
      <div className="mt-auto space-y-1 pt-3 text-xs text-slate-500">
        <p className="flex items-center gap-1.5">
          <Users className="h-3.5 w-3.5 text-slate-400" /> {course.instructor_name ?? 'Instructor TBA'}
        </p>
        {course.schedule?.time && (
          <p>
            {course.schedule.days?.join(' · ')} — {course.schedule.time}
            {course.schedule.room ? ` · ${course.schedule.room}` : ''}
          </p>
        )}
        {course.session_name && <p className="text-slate-400">{course.session_name}</p>}
      </div>
      <div className="mt-3 flex gap-2">
        <Link to={`/courses/${course.id}`} className="flex-1">
          <Button variant="secondary" size="sm" className="w-full">
            Open course
          </Button>
        </Link>
        {!enrolled && (
          <Button size="sm" variant="outline" onClick={onEnroll} loading={enrolling}>
            Enroll
          </Button>
        )}
      </div>
    </Card>
  );
}
