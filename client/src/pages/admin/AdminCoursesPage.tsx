import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Plus, Trash2, Search } from 'lucide-react';
import { coursesApi, departmentsApi, sessionsApi, adminApi } from '../../api/endpoints.js';
import { useToast } from '../../context/ToastContext.js';
import { Badge, Button, Card, CardBody, EmptyState, Field, Input, Modal, PageHeader, Select, Skeleton, TableShell } from '../../components/ui.js';

export default function AdminCoursesPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [q, setQ] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ code: '', title: '', credits: 3, departmentId: '', sessionId: '', instructorId: '', description: '' });

  const departments = useQuery({ queryKey: ['departments'], queryFn: () => departmentsApi.list() });
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: () => sessionsApi.list() });
  const instructors = useQuery({ queryKey: ['admin-users', 'instructors'], queryFn: () => adminApi.users({ role: 'instructor', limit: 100 }) });
  const { data, isLoading } = useQuery({ queryKey: ['admin-courses', q], queryFn: () => coursesApi.list({ scope: 'all', q: q || undefined, limit: 100 }) });

  const create = useMutation({
    mutationFn: () =>
      coursesApi.create({
        code: form.code,
        title: form.title,
        credits: Number(form.credits),
        description: form.description || undefined,
        departmentId: form.departmentId || null,
        sessionId: form.sessionId || null,
        instructorId: form.instructorId || null,
      }),
    onSuccess: () => {
      toast('success', 'Course created');
      setCreateOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['admin-courses'] });
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Could not create course'),
  });

  const remove = useMutation({
    mutationFn: (id: string) => coursesApi.remove(id),
    onSuccess: () => {
      toast('success', 'Course deleted');
      void queryClient.invalidateQueries({ queryKey: ['admin-courses'] });
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Delete failed'),
  });

  return (
    <div>
      <PageHeader
        title="All courses"
        subtitle="Create courses, assign instructors and manage the catalog."
        action={<Button onClick={() => setCreateOpen(true)}><Plus className="h-4 w-4" /> New course</Button>}
      />

      <Card>
        <CardBody className="border-b border-slate-100 pt-4">
          <div className="relative max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by code or title…" className="pl-9" />
          </div>
        </CardBody>

        {isLoading ? (
          <div className="space-y-2 p-4">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-12" />)}</div>
        ) : (data?.courses ?? []).length === 0 ? (
          <EmptyState icon={<BookOpen className="h-6 w-6" />} title="No courses" />
        ) : (
          <TableShell
            head={
              <tr>
                <th className="px-4 py-2.5">Course</th>
                <th className="px-4 py-2.5">Instructor</th>
                <th className="px-4 py-2.5">Department</th>
                <th className="px-4 py-2.5">Session</th>
                <th className="px-4 py-2.5">Credits</th>
                <th className="px-4 py-2.5"></th>
              </tr>
            }
          >
            {(data?.courses ?? []).map((c) => (
              <tr key={c.id} className="hover:bg-slate-50">
                <td className="px-4 py-2.5">
                  <Link to={`/courses/${c.id}`} className="flex items-center gap-2 font-medium text-slate-800 hover:text-brand-700">
                    <Badge tone="blue">{c.code}</Badge> {c.title}
                  </Link>
                </td>
                <td className="px-4 py-2.5 text-slate-600">{c.instructor_name ?? <span className="text-slate-400">Unassigned</span>}</td>
                <td className="px-4 py-2.5 text-slate-600">{c.department_name ?? '—'}</td>
                <td className="px-4 py-2.5 text-slate-600">{c.session_name ?? '—'}</td>
                <td className="px-4 py-2.5">{c.credits}</td>
                <td className="px-4 py-2.5 text-right">
                  <Button variant="ghost" size="icon" onClick={() => { if (window.confirm(`Delete ${c.code}? All enrollments and materials go too.`)) remove.mutate(c.id); }}>
                    <Trash2 className="h-4 w-4 text-rose-500" />
                  </Button>
                </td>
              </tr>
            ))}
          </TableShell>
        )}
      </Card>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create course" wide>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate();
          }}
        >
          <div className="grid grid-cols-3 gap-3">
            <Field label="Code"><Input required value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))} placeholder="CSE313" /></Field>
            <Field label="Title" ><Input required value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} placeholder="Compiler Design" /></Field>
            <Field label="Credits"><Input type="number" min={1} max={12} required value={form.credits} onChange={(e) => setForm((f) => ({ ...f, credits: Number(e.target.value) }))} /></Field>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Department">
              <Select value={form.departmentId} onChange={(e) => setForm((f) => ({ ...f, departmentId: e.target.value }))}>
                <option value="">—</option>
                {(departments.data?.departments ?? []).map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </Select>
            </Field>
            <Field label="Session">
              <Select value={form.sessionId} onChange={(e) => setForm((f) => ({ ...f, sessionId: e.target.value }))}>
                <option value="">—</option>
                {(sessions.data?.sessions ?? []).map((s) => (
                  <option key={s.id} value={s.id}>{s.name}{s.is_current ? ' (current)' : ''}</option>
                ))}
              </Select>
            </Field>
            <Field label="Instructor">
              <Select value={form.instructorId} onChange={(e) => setForm((f) => ({ ...f, instructorId: e.target.value }))}>
                <option value="">—</option>
                {(instructors.data?.users ?? []).map((u) => (
                  <option key={u.id} value={u.id}>{u.fullName}</option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Description" hint="Optional">
            <Input value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" loading={create.isPending}>Create</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
