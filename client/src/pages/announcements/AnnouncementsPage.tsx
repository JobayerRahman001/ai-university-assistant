import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Megaphone, Plus, Trash2 } from 'lucide-react';
import { announcementsApi, coursesApi } from '../../api/endpoints.js';
import { useAuth } from '../../context/AuthContext.js';
import { useToast } from '../../context/ToastContext.js';
import { Badge, Button, Card, EmptyState, Field, Input, Modal, PageHeader, Select, Skeleton, Textarea } from '../../components/ui.js';
import { formatDateTime } from '../../lib/utils.js';

export default function AnnouncementsPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ title: '', body: '', courseId: '', global: true });

  const { data, isLoading } = useQuery({ queryKey: ['announcements', 'all'], queryFn: () => announcementsApi.list() });
  const courses = useQuery({
    queryKey: ['courses', 'announcements'],
    queryFn: () => coursesApi.list({ scope: user?.role === 'instructor' ? 'teaching' : 'all' }),
    enabled: (user?.role === 'instructor' || user?.role === 'admin') && createOpen,
  });

  const create = useMutation({
    mutationFn: () =>
      announcementsApi.create({
        courseId: user?.role === 'admin' && form.global ? null : form.courseId,
        title: form.title,
        body: form.body,
      }),
    onSuccess: () => {
      toast('success', 'Announcement posted');
      setCreateOpen(false);
      setForm({ title: '', body: '', courseId: '', global: true });
      void queryClient.invalidateQueries({ queryKey: ['announcements'] });
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Could not post'),
  });

  const remove = useMutation({
    mutationFn: (id: string) => announcementsApi.remove(id),
    onSuccess: () => {
      toast('success', 'Announcement deleted');
      void queryClient.invalidateQueries({ queryKey: ['announcements'] });
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Delete failed'),
  });

  const canPost = user?.role === 'instructor' || user?.role === 'admin';

  return (
    <div>
      <PageHeader
        title="Announcements"
        subtitle="Global notices and course announcements visible to you."
        action={canPost ? <Button onClick={() => setCreateOpen(true)}><Plus className="h-4 w-4" /> Post announcement</Button> : undefined}
      />

      {isLoading ? (
        <div className="space-y-3">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-24" />)}</div>
      ) : (data?.announcements ?? []).length === 0 ? (
        <EmptyState icon={<Megaphone className="h-6 w-6" />} title="No announcements" />
      ) : (
        <div className="space-y-3">
          {data!.announcements.map((a) => (
            <Card key={a.id} className="p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {a.course_code ? <Badge tone="blue">{a.course_code}</Badge> : <Badge tone="purple">Global</Badge>}
                  <h3 className="font-semibold text-slate-900">{a.title}</h3>
                </div>
                {canPost && (
                  <Button variant="ghost" size="icon" onClick={() => remove.mutate(a.id)} title="Delete">
                    <Trash2 className="h-4 w-4 text-slate-400" />
                  </Button>
                )}
              </div>
              <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600">{a.body}</p>
              <p className="mt-2.5 text-xs text-slate-400">{a.author_name ?? 'Staff'} · {formatDateTime(a.created_at)}</p>
            </Card>
          ))}
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Post announcement">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate();
          }}
        >
          <Field label="Title">
            <Input required value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} />
          </Field>
          <Field label="Body">
            <Textarea required rows={4} value={form.body} onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))} />
          </Field>
          {user?.role === 'admin' ? (
            <>
              <label className="flex items-center gap-2 text-sm text-slate-600">
                <input type="checkbox" checked={form.global} onChange={(e) => setForm((f) => ({ ...f, global: e.target.checked }))} />
                Post globally (visible to everyone)
              </label>
              {!form.global && (
                <Field label="Course">
                  <Select required value={form.courseId} onChange={(e) => setForm((f) => ({ ...f, courseId: e.target.value }))}>
                    <option value="">— Select course —</option>
                    {(courses.data?.courses ?? []).map((c) => (
                      <option key={c.id} value={c.id}>{c.code} — {c.title}</option>
                    ))}
                  </Select>
                </Field>
              )}
            </>
          ) : (
            <Field label="Course" hint="Announcements target one of your courses.">
              <Select required value={form.courseId} onChange={(e) => setForm((f) => ({ ...f, courseId: e.target.value }))}>
                <option value="">— Select one of your courses —</option>
                {(courses.data?.courses ?? []).map((c) => (
                  <option key={c.id} value={c.id}>{c.code} — {c.title}</option>
                ))}
              </Select>
            </Field>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button
              type="submit"
              loading={create.isPending}
              disabled={user?.role !== 'admin' || !form.global ? !form.courseId && !(user?.role === 'admin' && form.global) : false}
            >
              Post
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
