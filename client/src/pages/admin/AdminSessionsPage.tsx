import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarRange, Plus, Trash2, Star, Pencil } from 'lucide-react';
import { sessionsApi } from '../../api/endpoints.js';
import { useToast } from '../../context/ToastContext.js';
import { Badge, Button, Card, EmptyState, Field, Input, Modal, PageHeader, Skeleton, TableShell } from '../../components/ui.js';
import { formatDateOnly } from '../../lib/utils.js';

export default function AdminSessionsPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<{ id: string; name: string; start_date: string | null; end_date: string | null } | null>(null);
  const [form, setForm] = useState({ name: '', startDate: '', endDate: '' });

  const { data, isLoading } = useQuery({ queryKey: ['sessions'], queryFn: () => sessionsApi.list() });

  const create = useMutation({
    mutationFn: () => sessionsApi.create({ name: form.name, startDate: form.startDate || undefined, endDate: form.endDate || undefined }),
    onSuccess: () => {
      toast('success', 'Session created');
      setCreateOpen(false);
      setForm({ name: '', startDate: '', endDate: '' });
      void queryClient.invalidateQueries({ queryKey: ['sessions'] });
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Could not create'),
  });

  const update = useMutation({
    mutationFn: (input: { id?: string; name?: string; startDate?: string; endDate?: string; isCurrent?: boolean }) => {
      if (input.isCurrent !== undefined && input.id) return sessionsApi.update(input.id, { isCurrent: input.isCurrent });
      return sessionsApi.update(input.id!, { name: form.name, startDate: form.startDate || undefined, endDate: form.endDate || undefined });
    },
    onSuccess: () => {
      toast('success', 'Session updated');
      setEditing(null);
      void queryClient.invalidateQueries({ queryKey: ['sessions'] });
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Update failed'),
  });

  const remove = useMutation({
    mutationFn: (id: string) => sessionsApi.remove(id),
    onSuccess: () => {
      toast('success', 'Session deleted');
      void queryClient.invalidateQueries({ queryKey: ['sessions'] });
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Delete failed — sessions with courses cannot be removed'),
  });

  return (
    <div>
      <PageHeader
        title="Academic sessions"
        subtitle="Semesters/terms. Exactly one session is current — new courses belong to it."
        action={<Button onClick={() => setCreateOpen(true)}><Plus className="h-4 w-4" /> New session</Button>}
      />

      <Card>
        {isLoading ? (
          <div className="space-y-2 p-4">{[1, 2].map((i) => <Skeleton key={i} className="h-12" />)}</div>
        ) : (data?.sessions ?? []).length === 0 ? (
          <EmptyState icon={<CalendarRange className="h-6 w-6" />} title="No sessions" message="Create your first academic session." />
        ) : (
          <TableShell
            head={
              <tr>
                <th className="px-4 py-2.5">Name</th>
                <th className="px-4 py-2.5">Start</th>
                <th className="px-4 py-2.5">End</th>
                <th className="px-4 py-2.5">Courses</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5"></th>
              </tr>
            }
          >
            {(data?.sessions ?? []).map((s) => (
              <tr key={s.id} className="hover:bg-slate-50">
                <td className="px-4 py-2.5 font-medium text-slate-800">{s.name}</td>
                <td className="px-4 py-2.5 text-slate-600">{formatDateOnly(s.start_date)}</td>
                <td className="px-4 py-2.5 text-slate-600">{formatDateOnly(s.end_date)}</td>
                <td className="px-4 py-2.5">{s.course_count}</td>
                <td className="px-4 py-2.5">
                  {s.is_current ? (
                    <Badge tone="green">Current</Badge>
                  ) : (
                    <Button variant="outline" size="sm" onClick={() => update.mutate({ id: s.id, isCurrent: true })}>
                      <Star className="h-3.5 w-3.5" /> Set current
                    </Button>
                  )}
                </td>
                <td className="px-4 py-2.5">
                  <div className="flex justify-end gap-1">
                    <Button variant="ghost" size="icon" title="Edit" onClick={() => { setEditing(s); setForm({ name: s.name, startDate: s.start_date?.slice(0, 10) ?? '', endDate: s.end_date?.slice(0, 10) ?? '' }); }}>
                      <Pencil className="h-4 w-4 text-slate-500" />
                    </Button>
                    <Button variant="ghost" size="icon" title="Delete" onClick={() => { if (window.confirm(`Delete ${s.name}?`)) remove.mutate(s.id); }}>
                      <Trash2 className="h-4 w-4 text-rose-500" />
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </TableShell>
        )}
      </Card>

      <Modal open={createOpen || !!editing} onClose={() => { setCreateOpen(false); setEditing(null); }} title={editing ? 'Edit session' : 'New session'}>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (editing) update.mutate({ id: editing.id });
            else create.mutate();
          }}
        >
          <Field label="Name"><Input required value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="Fall 2026" /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Start date"><Input type="date" value={form.startDate} onChange={(e) => setForm((f) => ({ ...f, startDate: e.target.value }))} /></Field>
            <Field label="End date"><Input type="date" value={form.endDate} onChange={(e) => setForm((f) => ({ ...f, endDate: e.target.value }))} /></Field>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => { setCreateOpen(false); setEditing(null); }}>Cancel</Button>
            <Button type="submit" loading={create.isPending || update.isPending}>{editing ? 'Save' : 'Create'}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
