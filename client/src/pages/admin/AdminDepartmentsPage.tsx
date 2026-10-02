import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Plus, Trash2, Pencil } from 'lucide-react';
import { departmentsApi } from '../../api/endpoints.js';
import { useToast } from '../../context/ToastContext.js';
import { Button, Card, EmptyState, Field, Input, Modal, PageHeader, Skeleton, TableShell } from '../../components/ui.js';

export default function AdminDepartmentsPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<{ id: string; name: string; code: string } | null>(null);
  const [form, setForm] = useState({ name: '', code: '' });

  const { data, isLoading } = useQuery({ queryKey: ['departments'], queryFn: () => departmentsApi.list() });

  const create = useMutation({
    mutationFn: () => departmentsApi.create(form.name, form.code.toUpperCase()),
    onSuccess: () => {
      toast('success', 'Department created');
      setCreateOpen(false);
      setForm({ name: '', code: '' });
      void queryClient.invalidateQueries({ queryKey: ['departments'] });
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Could not create'),
  });

  const update = useMutation({
    mutationFn: () => departmentsApi.update(editing!.id, { name: form.name, code: form.code.toUpperCase() }),
    onSuccess: () => {
      toast('success', 'Department updated');
      setEditing(null);
      void queryClient.invalidateQueries({ queryKey: ['departments'] });
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Update failed'),
  });

  const remove = useMutation({
    mutationFn: (id: string) => departmentsApi.remove(id),
    onSuccess: () => {
      toast('success', 'Department deleted');
      void queryClient.invalidateQueries({ queryKey: ['departments'] });
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Delete failed — departments with courses cannot be removed'),
  });

  return (
    <div>
      <PageHeader
        title="Departments"
        subtitle="Organizational units for courses, students and instructors."
        action={<Button onClick={() => { setForm({ name: '', code: '' }); setCreateOpen(true); }}><Plus className="h-4 w-4" /> New department</Button>}
      />

      <Card>
        {isLoading ? (
          <div className="space-y-2 p-4">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-12" />)}</div>
        ) : (data?.departments ?? []).length === 0 ? (
          <EmptyState icon={<Building2 className="h-6 w-6" />} title="No departments" message="Create your first department." />
        ) : (
          <TableShell
            head={
              <tr>
                <th className="px-4 py-2.5">Name</th>
                <th className="px-4 py-2.5">Code</th>
                <th className="px-4 py-2.5">Students</th>
                <th className="px-4 py-2.5"></th>
              </tr>
            }
          >
            {(data?.departments ?? []).map((d) => (
              <tr key={d.id} className="hover:bg-slate-50">
                <td className="px-4 py-2.5 font-medium text-slate-800">{d.name}</td>
                <td className="px-4 py-2.5"><code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">{d.code}</code></td>
                <td className="px-4 py-2.5">{d.student_count}</td>
                <td className="px-4 py-2.5">
                  <div className="flex justify-end gap-1">
                    <Button variant="ghost" size="icon" title="Edit" onClick={() => { setEditing(d); setForm({ name: d.name, code: d.code }); }}>
                      <Pencil className="h-4 w-4 text-slate-500" />
                    </Button>
                    <Button variant="ghost" size="icon" title="Delete" onClick={() => { if (window.confirm(`Delete ${d.name}?`)) remove.mutate(d.id); }}>
                      <Trash2 className="h-4 w-4 text-rose-500" />
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </TableShell>
        )}
      </Card>

      <Modal open={createOpen || !!editing} onClose={() => { setCreateOpen(false); setEditing(null); }} title={editing ? 'Edit department' : 'New department'}>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            editing ? update.mutate() : create.mutate();
          }}
        >
          <Field label="Name"><Input required value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="Computer Science and Engineering" /></Field>
          <Field label="Code"><Input required maxLength={20} value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))} placeholder="CSE" /></Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => { setCreateOpen(false); setEditing(null); }}>Cancel</Button>
            <Button type="submit" loading={create.isPending || update.isPending}>{editing ? 'Save' : 'Create'}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
