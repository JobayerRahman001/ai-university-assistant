import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Users, UserPlus, ShieldCheck, ShieldOff, Search } from 'lucide-react';
import { adminApi, departmentsApi } from '../../api/endpoints.js';
import { useAuth } from '../../context/AuthContext.js';
import { useToast } from '../../context/ToastContext.js';
import { Avatar, Badge, Button, Card, CardBody, CardHeader, EmptyState, Field, Input, Modal, PageHeader, Pagination, Select, Skeleton, TableShell } from '../../components/ui.js';
import { formatDate } from '../../lib/utils.js';
import type { User } from '../../types/index.js';

export default function AdminUsersPage() {
  const { user: me } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [role, setRole] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<User | null>(null);
  const [createForm, setCreateForm] = useState({ email: '', fullName: '', password: '', role: 'instructor', departmentId: '', studentNumber: '', title: '' });
  const [editForm, setEditForm] = useState({ fullName: '', role: '', isActive: true, departmentId: '' });

  const departments = useQuery({ queryKey: ['departments'], queryFn: () => departmentsApi.list() });
  const { data, isLoading } = useQuery({
    queryKey: ['admin-users', role, q, page],
    queryFn: () => adminApi.users({ role: role || undefined, q: q || undefined, page, limit: 15 }),
  });

  const createUser = useMutation({
    mutationFn: () =>
      adminApi.createUser({
        email: createForm.email,
        password: createForm.password,
        fullName: createForm.fullName,
        role: createForm.role,
        departmentId: createForm.departmentId || undefined,
        studentNumber: createForm.role === 'student' ? createForm.studentNumber || undefined : undefined,
        title: createForm.role === 'instructor' ? createForm.title || undefined : undefined,
      }),
    onSuccess: () => {
      toast('success', 'Account created');
      setCreateOpen(false);
      setCreateForm({ email: '', fullName: '', password: '', role: 'instructor', departmentId: '', studentNumber: '', title: '' });
      void queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Could not create account'),
  });

  const updateUser = useMutation({
    mutationFn: (input: Record<string, unknown>) => adminApi.updateUser(editing!.id, input),
    onSuccess: () => {
      toast('success', 'User updated');
      setEditing(null);
      void queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Update failed'),
  });

  return (
    <div>
      <PageHeader
        title="User management"
        subtitle="Create, deactivate and manage all platform accounts."
        action={<Button onClick={() => setCreateOpen(true)}><UserPlus className="h-4 w-4" /> New account</Button>}
      />

      <Card>
        <CardBody className="border-b border-slate-100 pt-4">
          <div className="flex flex-wrap gap-3">
            <div className="relative min-w-56 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Search name or email…" className="pl-9" />
            </div>
            <Select value={role} onChange={(e) => { setRole(e.target.value); setPage(1); }} className="w-40">
              <option value="">All roles</option>
              <option value="student">Students</option>
              <option value="instructor">Instructors</option>
              <option value="admin">Admins</option>
            </Select>
          </div>
        </CardBody>

        {isLoading ? (
          <div className="space-y-2 p-4">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-12" />)}</div>
        ) : (data?.users ?? []).length === 0 ? (
          <EmptyState icon={<Users className="h-6 w-6" />} title="No users found" />
        ) : (
          <>
            <TableShell
              head={
                <tr>
                  <th className="px-4 py-2.5">User</th>
                  <th className="px-4 py-2.5">Role</th>
                  <th className="px-4 py-2.5">Department</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Joined</th>
                  <th className="px-4 py-2.5"></th>
                </tr>
              }
            >
              {data!.users.map((u) => (
                <tr key={u.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <Avatar name={u.fullName} />
                      <div>
                        <p className="font-medium text-slate-800">{u.fullName}</p>
                        <p className="text-xs text-slate-400">{u.email}{u.studentNumber ? ` · ${u.studentNumber}` : ''}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-2.5">
                    <Badge tone={u.role === 'admin' ? 'purple' : u.role === 'instructor' ? 'amber' : 'blue'} className="capitalize">{u.role}</Badge>
                  </td>
                  <td className="px-4 py-2.5 text-slate-600">{u.departmentName ?? '—'}</td>
                  <td className="px-4 py-2.5">
                    {u.id === me?.id ? (
                      <Badge tone="gray">You</Badge>
                    ) : (
                      <button
                        title={u.isActive === false ? 'Activate' : 'Deactivate'}
                        onClick={() => updateUser.mutate({ isActive: u.isActive === false })}
                        className="rounded-full"
                      >
                        {u.isActive === false ? <ShieldOff className="h-4.5 w-4.5 text-rose-500" /> : <ShieldCheck className="h-4.5 w-4.5 text-emerald-500" />}
                      </button>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-slate-500">{formatDate(u.createdAt)}</td>
                  <td className="px-4 py-2.5 text-right">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setEditing(u);
                        setEditForm({ fullName: u.fullName, role: u.role, isActive: u.isActive !== false, departmentId: u.departmentId ?? '' });
                      }}
                    >
                      Edit
                    </Button>
                  </td>
                </tr>
              ))}
            </TableShell>
            {data?.meta && <div className="px-4 pb-3"><Pagination page={data.meta.page} totalPages={data.meta.totalPages} onChange={setPage} /></div>}
          </>
        )}
      </Card>

      {/* Create modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create account" wide>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            createUser.mutate();
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <Field label="Full name"><Input required value={createForm.fullName} onChange={(e) => setCreateForm((f) => ({ ...f, fullName: e.target.value }))} /></Field>
            <Field label="Email"><Input type="email" required value={createForm.email} onChange={(e) => setCreateForm((f) => ({ ...f, email: e.target.value }))} /></Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Role">
              <Select value={createForm.role} onChange={(e) => setCreateForm((f) => ({ ...f, role: e.target.value }))}>
                <option value="student">Student</option>
                <option value="instructor">Instructor</option>
                <option value="admin">Administrator</option>
              </Select>
            </Field>
            <Field label="Department" hint="Optional">
              <Select value={createForm.departmentId} onChange={(e) => setCreateForm((f) => ({ ...f, departmentId: e.target.value }))}>
                <option value="">—</option>
                {(departments.data?.departments ?? []).map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Temporary password" hint="Minimum 8 characters.">
            <Input type="text" required minLength={8} value={createForm.password} onChange={(e) => setCreateForm((f) => ({ ...f, password: e.target.value }))} />
          </Field>
          {createForm.role === 'student' && (
            <Field label="Student number" hint="Optional">
              <Input value={createForm.studentNumber} onChange={(e) => setCreateForm((f) => ({ ...f, studentNumber: e.target.value }))} />
            </Field>
          )}
          {createForm.role === 'instructor' && (
            <Field label="Title" hint="Optional — e.g. Associate Professor">
              <Input value={createForm.title} onChange={(e) => setCreateForm((f) => ({ ...f, title: e.target.value }))} />
            </Field>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" loading={createUser.isPending}>Create</Button>
          </div>
        </form>
      </Modal>

      {/* Edit modal */}
      <Modal open={!!editing} onClose={() => setEditing(null)} title={`Edit — ${editing?.fullName ?? ''}`}>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            updateUser.mutate({
              fullName: editForm.fullName,
              role: editForm.role,
              isActive: editForm.isActive,
              departmentId: editForm.departmentId || null,
            });
          }}
        >
          <Field label="Full name"><Input value={editForm.fullName} onChange={(e) => setEditForm((f) => ({ ...f, fullName: e.target.value }))} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Role">
              <Select value={editForm.role} onChange={(e) => setEditForm((f) => ({ ...f, role: e.target.value }))}>
                <option value="student">Student</option>
                <option value="instructor">Instructor</option>
                <option value="admin">Administrator</option>
              </Select>
            </Field>
            <Field label="Status">
              <Select value={editForm.isActive ? '1' : '0'} onChange={(e) => setEditForm((f) => ({ ...f, isActive: e.target.value === '1' }))}>
                <option value="1">Active</option>
                <option value="0">Deactivated</option>
              </Select>
            </Field>
          </div>
          <Field label="Department" hint="Optional">
            <Select value={editForm.departmentId} onChange={(e) => setEditForm((f) => ({ ...f, departmentId: e.target.value }))}>
              <option value="">—</option>
              {(departments.data?.departments ?? []).map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </Select>
          </Field>
          <p className="text-xs text-slate-400">You cannot change your own role or deactivate your own account.</p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
            <Button type="submit" loading={updateUser.isPending}>Save</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
