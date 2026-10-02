import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { GraduationCap, Sparkles, BookOpen, BarChart3 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.js';
import { Button, Card, Field, Input } from '../../components/ui.js';

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await login(email, password);
      navigate('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen">
      {/* Left brand panel */}
      <div className="relative hidden flex-1 flex-col justify-between bg-gradient-to-br from-brand-700 via-brand-800 to-brand-950 p-10 text-white lg:flex">
        <div className="flex items-center gap-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/10">
            <GraduationCap className="h-5 w-5" />
          </div>
          <span className="text-lg font-bold">AI University Assistant</span>
        </div>
        <div>
          <h1 className="max-w-md text-3xl font-bold leading-tight">Your entire academic life, with an AI tutor built in.</h1>
          <p className="mt-4 max-w-md text-sm text-brand-100/90">
            Courses, assignments, exams, attendance and CGPA — plus an assistant that actually reads your lecture notes.
          </p>
          <div className="mt-8 grid max-w-md grid-cols-3 gap-4 text-xs text-brand-100">
            <div className="rounded-lg bg-white/10 p-3">
              <Sparkles className="mb-1.5 h-4 w-4" /> RAG chat with citations
            </div>
            <div className="rounded-lg bg-white/10 p-3">
              <BookOpen className="mb-1.5 h-4 w-4" /> Quizzes & flashcards
            </div>
            <div className="rounded-lg bg-white/10 p-3">
              <BarChart3 className="mb-1.5 h-4 w-4" /> Academic analytics
            </div>
          </div>
        </div>
        <p className="text-xs text-brand-200/70">Modern platform for students, instructors and administrators.</p>
      </div>

      {/* Right form */}
      <div className="flex flex-1 items-center justify-center bg-slate-50 p-6">
        <Card className="w-full max-w-md p-8">
          <div className="mb-6 lg:hidden">
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-brand-600 text-white">
              <GraduationCap className="h-5 w-5" />
            </div>
          </div>
          <h2 className="text-xl font-bold text-slate-900">Welcome back</h2>
          <p className="mt-1 text-sm text-slate-500">Sign in to your university account.</p>

          <form onSubmit={submit} className="mt-6 space-y-4">
            <Field label="Email">
              <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@university.edu" autoFocus />
            </Field>
            <Field label="Password">
              <Input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
            </Field>
            {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}
            <Button type="submit" loading={loading} className="w-full">
              Sign in
            </Button>
          </form>

          <p className="mt-5 text-center text-sm text-slate-500">
            New student?{' '}
            <Link to="/register" className="font-medium text-brand-600 hover:underline">
              Create an account
            </Link>
          </p>

          <div className="mt-6 rounded-lg bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-500">
            <p className="font-semibold text-slate-600">Demo accounts (after seeding)</p>
            <p>Student — alex@university.edu / Student@123</p>
            <p>Instructor — j.smith@university.edu / Instructor@123</p>
            <p>Admin — admin@university.edu / Admin@123</p>
          </div>
        </Card>
      </div>
    </div>
  );
}
