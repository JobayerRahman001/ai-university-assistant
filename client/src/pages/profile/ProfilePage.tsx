import { useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, MailCheck, MailWarning, Trash2, Upload, ShieldCheck, LogOut, Loader2 } from 'lucide-react';
import { authApi } from '../../api/endpoints.js';
import { useAuth } from '../../context/AuthContext.js';
import { useToast } from '../../context/ToastContext.js';
import { Avatar, Badge, Button, Card, CardBody, CardHeader, ConfirmDialog, Field, Input, PageHeader, Select, Skeleton } from '../../components/ui.js';
import type { FullProfile } from '../../types/index.js';

export default function ProfilePage() {
  const { user, refresh, logout } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);

  const profile = useQuery({ queryKey: ['profile'], queryFn: () => authApi.getProfile() });
  const [form, setForm] = useState<Partial<FullProfile>>({});
  const [passwords, setPasswords] = useState({ current: '', next: '', confirm: '' });
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');

  const p = profile.data?.user;

  const applyProfile = (next: FullProfile) => {
    queryClient.setQueryData(['profile'], { user: next });
    void refresh();
  };

  const saveProfile = useMutation({
    mutationFn: (input: Parameters<typeof authApi.updateProfile>[0]) => authApi.updateProfile(input),
    onSuccess: (res) => {
      toast('success', 'Profile updated');
      applyProfile(res.user);
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Update failed'),
  });

  const uploadAvatar = useMutation({
    mutationFn: (file: File) => {
      const fd = new FormData();
      fd.append('avatar', file);
      return authApi.uploadAvatar(fd);
    },
    onSuccess: () => {
      toast('success', 'Avatar updated');
      void profile.refetch();
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Upload failed'),
  });

  const resendVerification = useMutation({
    mutationFn: () => authApi.sendVerification(),
    onSuccess: (res) => {
      if (res.verification.devVerificationUrl) {
        toast('info', 'Dev mode: verification link logged on the server. Opening it here.');
        window.open(res.verification.devVerificationUrl, '_blank');
      } else if (res.verification.sent) {
        toast('success', 'Verification email sent — check your inbox.');
      } else {
        toast('error', res.verification.error ?? 'Could not send verification email.');
      }
      void profile.refetch();
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Failed to send'),
  });

  const savePassword = useMutation({
    mutationFn: () => authApi.updatePassword(passwords.current, passwords.next),
    onSuccess: () => {
      toast('success', 'Password changed');
      setPasswords({ current: '', next: '', confirm: '' });
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Password change failed'),
  });

  const deleteAccount = useMutation({
    mutationFn: () => authApi.deleteAccount(deletePassword),
    onSuccess: () => {
      toast('info', 'Account deleted. Goodbye!');
      logout();
      navigate('/');
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Deletion failed'),
  });

  const submitPassword = (e: FormEvent) => {
    e.preventDefault();
    if (passwords.next !== passwords.confirm) {
      toast('error', 'New passwords do not match');
      return;
    }
    savePassword.mutate();
  };

  const set = (key: keyof FullProfile) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  if (profile.isLoading) return <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">{[1, 2].map((i) => <Skeleton key={i} className="h-72" />)}</div>;
  if (!p) return null;

  const fv = <K extends keyof FullProfile>(key: K): string => ((form[key] ?? p[key] ?? '') as string) || '';

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <PageHeader title="Settings" subtitle="Profile, preferences, privacy and account controls." />

      {/* Email verification banner */}
      {p.emailVerified ? (
        <Card className="flex items-center gap-3 border-emerald-200 bg-emerald-50/60 p-4">
          <MailCheck className="h-5 w-5 text-emerald-600" />
          <p className="text-sm text-emerald-800">Email verified{p.emailVerifiedAt ? ` · ${new Date(p.emailVerifiedAt).toLocaleDateString()}` : ''}</p>
        </Card>
      ) : (
        <Card className="flex flex-wrap items-center gap-3 border-amber-200 bg-amber-50/60 p-4">
          <MailWarning className="h-5 w-5 text-amber-600" />
          <p className="flex-1 text-sm text-amber-800">Your email is not verified yet — verify it to secure your account.</p>
          <Button size="sm" variant="outline" loading={resendVerification.isPending} onClick={() => resendVerification.mutate()}>
            Send verification email
          </Button>
        </Card>
      )}

      {/* Profile */}
      <Card>
        <CardHeader title="Profile" subtitle="Your identity and academic information (self-reported)." />
        <CardBody className="pt-4">
          <div className="mb-4 flex items-center gap-4">
            {p.avatarPath ? (
              <img src={`/api/auth/avatar?v=${Date.now()}`} alt="Avatar" className="h-14 w-14 rounded-full object-cover" />
            ) : (
              <Avatar name={p.fullName} className="h-14 w-14 text-base" />
            )}
            <div>
              <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()} loading={uploadAvatar.isPending}>
                <Upload className="h-4 w-4" /> Change picture
              </Button>
              <input
                ref={fileRef}
                type="file"
                accept=".jpg,.jpeg,.png,.webp"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) uploadAvatar.mutate(f);
                  e.target.value = '';
                }}
              />
              <p className="mt-1 text-xs text-slate-400">JPG, PNG or WebP, up to 2 MB.</p>
            </div>
          </div>

          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              saveProfile.mutate({
                fullName: fv('fullName') || undefined,
                phone: fv('phone') || null,
                studentNumber: fv('studentNumber') || null,
                batch: fv('batch') || null,
                currentSemester: fv('currentSemester') || null,
              });
            }}
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Full name">
                <Input value={fv('fullName') || p.fullName} onChange={set('fullName')} />
              </Field>
              <Field label="Email" hint="Email cannot be changed.">
                <Input value={p.email} disabled />
              </Field>
              <Field label="Student ID" hint="Self-reported academic info.">
                <Input value={fv('studentNumber')} onChange={set('studentNumber')} placeholder={p.studentNumber ?? '—'} />
              </Field>
              <Field label="University">
                <Input value={p.university ? `${p.university.name}` : 'Not selected'} disabled />
              </Field>
              <Field label="Department">
                <Input value={p.department ?? '—'} disabled />
              </Field>
              <Field label="Program">
                <Input value={p.program ? p.program.name : '—'} disabled />
              </Field>
              <Field label="Batch">
                <Input value={fv('batch')} onChange={set('batch')} placeholder="Spring 2026" />
              </Field>
              <Field label="Current semester">
                <Input value={fv('currentSemester')} onChange={set('currentSemester')} placeholder="Fall 2026" />
              </Field>
            </div>
            <p className="text-xs text-slate-400">
              <ShieldCheck className="mr-1 inline h-3.5 w-3.5" /> Role ({p.role}) and permissions cannot be changed from here.
              To change university/program, contact support — academic data stays yours.
            </p>
            <Button type="submit" loading={saveProfile.isPending}>Save profile</Button>
          </form>
        </CardBody>
      </Card>

      {/* Preferences */}
      <Card>
        <CardHeader title="Preferences" />
        <CardBody className="pt-4">
          <form
            className="grid grid-cols-1 gap-3 sm:grid-cols-3"
            onSubmit={(e) => {
              e.preventDefault();
              saveProfile.mutate({ timezone: fv('timezone') || null, preferredStudyHours: fv('preferredStudyHours') || null, phone: fv('phone') || null });
            }}
          >
            <Field label="Phone">
              <Input value={fv('phone')} onChange={set('phone')} placeholder="+880…" />
            </Field>
            <Field label="Timezone">
              <Select value={fv('timezone') || 'Asia/Dhaka'} onChange={set('timezone')}>
                {['Asia/Dhaka', 'UTC', 'Europe/London', 'America/New_York', 'America/Toronto', 'Asia/Kolkata', 'Asia/Dubai', 'Australia/Sydney'].map((tz) => (
                  <option key={tz}>{tz}</option>
                ))}
              </Select>
            </Field>
            <Field label="Preferred study hours">
              <Input value={fv('preferredStudyHours')} onChange={set('preferredStudyHours')} placeholder="Evenings 7–10" />
            </Field>
            <div className="sm:col-span-3">
              <Button type="submit" variant="outline" loading={saveProfile.isPending}>Save preferences</Button>
            </div>
          </form>
        </CardBody>
      </Card>

      {/* Privacy */}
      <Card>
        <CardHeader title="Privacy" subtitle="How your data is used." />
        <CardBody className="pt-4 text-sm leading-relaxed text-slate-600">
          <ul className="list-disc space-y-1.5 pl-5 text-xs">
            <li>Your courses, assignments, exams, attendance and grades are private to your account and used only to power your dashboard, analytics and the My Academics assistant.</li>
            <li>Uploaded study documents are searchable only by you (and, for course materials, by members of that course). Deleting a document removes it and its AI index.</li>
            <li>AI conversations belong to you alone and can be deleted from the Assistant page at any time.</li>
            <li>Only your name and university appear to others (e.g. course rosters) — never your grades, documents or chats.</li>
            <li>Deleting your account permanently removes your profile, academic data, documents and conversations.</li>
          </ul>
        </CardBody>
      </Card>

      {/* Account */}
      <Card>
        <CardHeader title="Account" />
        <CardBody className="space-y-5 pt-4">
          <form className="space-y-3" onSubmit={submitPassword}>
            <p className="flex items-center gap-1.5 text-sm font-medium text-slate-700"><KeyRound className="h-4 w-4 text-slate-400" /> Change password</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label="Current password">
                <Input type="password" required value={passwords.current} onChange={(e) => setPasswords((x) => ({ ...x, current: e.target.value }))} />
              </Field>
              <Field label="New password">
                <Input type="password" required minLength={8} value={passwords.next} onChange={(e) => setPasswords((x) => ({ ...x, next: e.target.value }))} />
              </Field>
              <Field label="Confirm new password">
                <Input type="password" required value={passwords.confirm} onChange={(e) => setPasswords((x) => ({ ...x, confirm: e.target.value }))} />
              </Field>
            </div>
            <Button type="submit" variant="outline" loading={savePassword.isPending}>Update password</Button>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <div>
              <p className="flex items-center gap-1.5 text-sm font-medium text-slate-700"><LogOut className="h-4 w-4 text-slate-400" /> Sign out</p>
              <p className="text-xs text-slate-400">Ends this session on this device.</p>
            </div>
            <Button variant="outline" onClick={() => { logout(); navigate('/'); }}>Sign out</Button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <div>
              <p className="flex items-center gap-1.5 text-sm font-medium text-rose-700"><Trash2 className="h-4 w-4" /> Delete account</p>
              <p className="text-xs text-slate-400">Permanently deletes your profile, academic data, documents and conversations. Requires your password.</p>
            </div>
            <Button variant="danger" onClick={() => setDeleteOpen(true)}>Delete account</Button>
          </div>
        </CardBody>
      </Card>

      <ConfirmDialog
        open={deleteOpen}
        onClose={() => { setDeleteOpen(false); setDeletePassword(''); }}
        onConfirm={() => deleteAccount.mutate()}
        title="Delete your account?"
        message="This permanently deletes your account and ALL personal data — courses, assignments, exams, attendance, grades, documents, AI conversations and study plans. This cannot be undone. Enter your password to confirm."
        confirmLabel="Delete forever"
        loading={deleteAccount.isPending}
      >
        <Field label="Password">
          <Input type="password" value={deletePassword} onChange={(e) => setDeletePassword(e.target.value)} placeholder="Your password" autoFocus />
        </Field>
      </ConfirmDialog>

      {uploadAvatar.isPending && <Loader2 className="fixed bottom-4 left-4 h-5 w-5 animate-spin text-brand-500" />}
    </div>
  );
}
