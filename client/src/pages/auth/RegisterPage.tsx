import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { GraduationCap } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.js';
import { Button, Card, Field, Input } from '../../components/ui.js';

export default function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ fullName: '', email: '', password: '', confirm: '', studentNumber: '' });
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (form.password !== form.confirm) {
      setError('Passwords do not match');
      return;
    }
    if (form.password.length < 8) {
      setError('Password must be at least 8 characters');
      return;
    }
    setLoading(true);
    try {
      await register({
        email: form.email,
        password: form.password,
        fullName: form.fullName,
        studentNumber: form.studentNumber || undefined,
      });
      navigate('/onboarding');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
      <Card className="w-full max-w-md p-8">
        <div className="mb-6 flex items-center gap-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-600 text-white">
            <GraduationCap className="h-5 w-5" />
          </div>
          <span className="font-bold text-slate-900">AI University Assistant</span>
        </div>
        <h2 className="text-xl font-bold text-slate-900">Create your student account</h2>
        <p className="mt-1 text-sm text-slate-500">Instructor and admin accounts are created by administrators.</p>

        <form onSubmit={submit} className="mt-6 space-y-4">
          <Field label="Full name">
            <Input required value={form.fullName} onChange={set('fullName')} placeholder="Alex Johnson" />
          </Field>
          <Field label="Email">
            <Input type="email" required value={form.email} onChange={set('email')} placeholder="you@university.edu" />
          </Field>
          <Field label="Student number" hint="Optional">
            <Input value={form.studentNumber} onChange={set('studentNumber')} placeholder="2026-CSE-001" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Password">
              <Input type="password" required value={form.password} onChange={set('password')} placeholder="8+ characters" />
            </Field>
            <Field label="Confirm">
              <Input type="password" required value={form.confirm} onChange={set('confirm')} placeholder="Repeat password" />
            </Field>
          </div>
          {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}
          <Button type="submit" loading={loading} className="w-full">
            Create account
          </Button>
        </form>

        <p className="mt-5 text-center text-sm text-slate-500">
          Already have an account?{' '}
          <Link to="/login" className="font-medium text-brand-600 hover:underline">
            Sign in
          </Link>
        </p>
      </Card>
    </div>
  );
}
