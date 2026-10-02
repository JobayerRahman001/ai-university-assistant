import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { KeyRound } from 'lucide-react';
import { authApi } from '../../api/endpoints.js';
import { useAuth } from '../../context/AuthContext.js';
import { useToast } from '../../context/ToastContext.js';
import { Badge, Button, Card, CardBody, CardHeader, Field, Input, PageHeader } from '../../components/ui.js';

export default function ProfilePage() {
  const { user, refresh } = useAuth();
  const { toast } = useToast();
  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [passwords, setPasswords] = useState({ current: '', next: '', confirm: '' });

  const saveName = useMutation({
    mutationFn: () => authApi.updateMe(fullName),
    onSuccess: async () => {
      toast('success', 'Profile updated');
      await refresh();
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Update failed'),
  });

  const savePassword = useMutation({
    mutationFn: () => authApi.updatePassword(passwords.current, passwords.next),
    onSuccess: () => {
      toast('success', 'Password changed');
      setPasswords({ current: '', next: '', confirm: '' });
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Password change failed'),
  });

  const submitPassword = (e: FormEvent) => {
    e.preventDefault();
    if (passwords.next !== passwords.confirm) {
      toast('error', 'New passwords do not match');
      return;
    }
    savePassword.mutate();
  };

  if (!user) return null;

  return (
    <div className="max-w-2xl">
      <PageHeader title="Profile" subtitle="Your account details and security." />

      <Card className="mb-4">
        <CardHeader title="Account" />
        <CardBody className="pt-4">
          <div className="mb-4 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-4 text-sm">
            <div>
              <p className="text-xs uppercase tracking-wide text-slate-400">Email</p>
              <p className="font-medium text-slate-800">{user.email}</p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-wide text-slate-400">Role</p>
              <Badge tone={user.role === 'admin' ? 'purple' : user.role === 'instructor' ? 'amber' : 'blue'} className="mt-0.5 capitalize">{user.role}</Badge>
            </div>
            {user.studentNumber && (
              <div>
                <p className="text-xs uppercase tracking-wide text-slate-400">Student number</p>
                <p className="font-medium text-slate-800">{user.studentNumber}</p>
              </div>
            )}
            {user.departmentName && (
              <div>
                <p className="text-xs uppercase tracking-wide text-slate-400">Department</p>
                <p className="font-medium text-slate-800">{user.departmentName}</p>
              </div>
            )}
            {user.instructorTitle && (
              <div>
                <p className="text-xs uppercase tracking-wide text-slate-400">Title</p>
                <p className="font-medium text-slate-800">{user.instructorTitle}</p>
              </div>
            )}
            {user.office && (
              <div>
                <p className="text-xs uppercase tracking-wide text-slate-400">Office</p>
                <p className="font-medium text-slate-800">{user.office}</p>
              </div>
            )}
          </div>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              saveName.mutate();
            }}
          >
            <Field label="Full name">
              <Input value={fullName} onChange={(e) => setFullName(e.target.value)} />
            </Field>
            <Button type="submit" loading={saveName.isPending}>Save changes</Button>
          </form>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Change password" />
        <CardBody className="pt-4">
          <form className="space-y-3" onSubmit={submitPassword}>
            <Field label="Current password">
              <Input type="password" required value={passwords.current} onChange={(e) => setPasswords((p) => ({ ...p, current: e.target.value }))} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="New password">
                <Input type="password" required minLength={8} value={passwords.next} onChange={(e) => setPasswords((p) => ({ ...p, next: e.target.value }))} />
              </Field>
              <Field label="Confirm new password">
                <Input type="password" required value={passwords.confirm} onChange={(e) => setPasswords((p) => ({ ...p, confirm: e.target.value }))} />
              </Field>
            </div>
            <Button type="submit" loading={savePassword.isPending}>
              <KeyRound className="h-4 w-4" /> Update password
            </Button>
          </form>
        </CardBody>
      </Card>
    </div>
  );
}
