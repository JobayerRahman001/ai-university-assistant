import { Link } from 'react-router-dom';
import {
  GraduationCap, Sparkles, BookOpen, ClipboardList, FileText, CalendarCheck, Layers,
  CalendarRange, ShieldCheck, ArrowRight, Globe2,
} from 'lucide-react';
import { Button, Card } from '../../components/ui.js';

const FEATURES = [
  { icon: BookOpen, title: 'Manage courses', text: 'Add your courses once — they power your schedule, assignments and analytics.' },
  { icon: ClipboardList, title: 'Track assignments', text: 'Deadlines, progress and feedback in one place, with overdue warnings.' },
  { icon: FileText, title: 'Track exams', text: 'Exam dates, rooms and topics with countdowns that matter.' },
  { icon: CalendarCheck, title: 'Monitor attendance', text: 'Per-course percentages with alerts before you fall below requirement.' },
  { icon: GraduationCap, title: 'Calculate CGPA', text: 'Transparent 4.0-scale CGPA with what-if projections you control.' },
  { icon: Sparkles, title: 'Ask the AI Assistant', text: 'Answers grounded in your uploaded lecture notes, with citations.' },
  { icon: Layers, title: 'Quizzes & flashcards', text: 'Generated from your own materials — practice that targets your exams.' },
  { icon: CalendarRange, title: 'Build study plans', text: 'Day-by-day plans built around your exam dates and available hours.' },
];

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-slate-50">
      {/* Nav */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-4">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-sm">
            <GraduationCap className="h-4 w-4" />
          </div>
          <span className="text-sm font-bold tracking-tight text-slate-900">AI University Assistant</span>
          <div className="ml-auto flex items-center gap-2">
            <Link to="/login"><Button variant="ghost" size="sm">Sign In</Button></Link>
            <Link to="/register"><Button size="sm">Get Started <ArrowRight className="h-3.5 w-3.5" /></Button></Link>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="bg-gradient-to-b from-brand-950 via-brand-900 to-brand-800 text-white">
        <div className="mx-auto max-w-6xl px-4 py-20 text-center">
          <h1 className="mx-auto max-w-3xl text-4xl font-extrabold leading-tight tracking-tight sm:text-5xl">
            Your University. Your Academic Life. One Intelligent Assistant.
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-base text-brand-100/90">
            Manage courses, assignments, exams, attendance and CGPA — then let an AI assistant that actually
            reads your lecture notes answer questions, generate quizzes, flashcards and study plans.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link to="/register"><Button size="lg" variant="secondary">Create Account <ArrowRight className="h-4 w-4" /></Button></Link>
            <Link to="/login">
              <Button size="lg" variant="ghost" className="border border-white/30 !bg-white/10 !text-white hover:!bg-white/20">Sign In</Button>
            </Link>
            <a href="#how-it-works">
              <Button size="lg" variant="ghost" className="!text-brand-100 hover:!bg-white/10">How It Works</Button>
            </a>
          </div>
          <p className="mt-6 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs text-brand-100">
            <Globe2 className="h-3.5 w-3.5" /> Independent academic productivity platform — works with any university
          </p>
        </div>
      </section>

      {/* Features */}
      <section className="mx-auto max-w-6xl px-4 py-16">
        <h2 className="text-center text-2xl font-bold text-slate-900">Everything your academic life needs</h2>
        <p className="mx-auto mt-2 max-w-xl text-center text-sm text-slate-500">
          You own your data: add courses yourself, import your records, and upload your own study materials.
        </p>
        <div className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((f) => (
            <Card key={f.title} className="p-5 transition hover:border-brand-300 hover:shadow-md">
              <div className="mb-3 inline-flex rounded-lg bg-brand-50 p-2 text-brand-600">
                <f.icon className="h-5 w-5" />
              </div>
              <h3 className="text-sm font-semibold text-slate-900">{f.title}</h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">{f.text}</p>
            </Card>
          ))}
        </div>
      </section>

      {/* How it works */}
      <section id="how-it-works" className="border-y border-slate-200 bg-white py-16">
        <div className="mx-auto max-w-6xl px-4">
          <h2 className="text-center text-2xl font-bold text-slate-900">How it works</h2>
          <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-4">
            {[
              { step: 1, title: 'Create your account', text: 'Register with your email — takes under a minute.' },
              { step: 2, title: 'Select your university', text: 'Pick from supported universities, starting with IUB in Bangladesh.' },
              { step: 3, title: 'Add your academic info', text: 'Courses, assignments, exams and grades — enter them or import a CSV.' },
              { step: 4, title: 'Study with AI', text: 'Upload lecture notes and ask the assistant anything, with cited answers.' },
            ].map((s) => (
              <div key={s.step} className="text-center">
                <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-brand-600 text-sm font-bold text-white shadow">
                  {s.step}
                </div>
                <h3 className="mt-3 text-sm font-semibold text-slate-900">{s.title}</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">{s.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Supported universities */}
      <section className="mx-auto max-w-6xl px-4 py-16 text-center">
        <h2 className="text-2xl font-bold text-slate-900">Supported universities</h2>
        <div className="mx-auto mt-8 flex max-w-xl flex-wrap items-center justify-center gap-3">
          <Card className="flex items-center gap-3 px-5 py-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-600 text-xs font-bold text-white">IUB</div>
            <div className="text-left">
              <p className="text-sm font-semibold text-slate-900">Independent University, Bangladesh</p>
              <p className="text-xs text-slate-500">Supported university · Dhaka, Bangladesh</p>
            </div>
          </Card>
          <Card className="flex items-center gap-3 px-5 py-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-200 text-xs font-bold text-slate-600">+</div>
            <div className="text-left">
              <p className="text-sm font-semibold text-slate-900">More universities</p>
              <p className="text-xs text-slate-500">Select “Other university” during sign-up</p>
            </div>
          </Card>
        </div>
      </section>

      {/* Privacy strip */}
      <section className="border-t border-slate-200 bg-white py-10">
        <div className="mx-auto flex max-w-3xl flex-col items-center gap-2 px-4 text-center">
          <ShieldCheck className="h-6 w-6 text-emerald-600" />
          <h3 className="text-sm font-semibold text-slate-900">Your data stays yours</h3>
          <p className="text-xs leading-relaxed text-slate-500">
            Academic records, uploaded documents and AI conversations are private to your account. The AI API key
            lives on our servers — never in your browser. Delete your account and its data at any time from Settings.
          </p>
        </div>
      </section>

      {/* Footer */}
      <footer className="bg-slate-900 py-8 text-center text-xs text-slate-400">
        <p className="mx-auto max-w-3xl px-4 leading-relaxed">
          AI University Assistant is an <strong className="text-slate-300">independent academic productivity platform</strong> and is
          not an official university system. “Independent University, Bangladesh (IUB) — supported university”
          refers to platform support only; no official IUB integration, records, policies or authorization are claimed.
        </p>
        <div className="mt-4 flex items-center justify-center gap-4">
          <Link to="/login" className="hover:text-white">Sign In</Link>
          <Link to="/register" className="hover:text-white">Create Account</Link>
        </div>
      </footer>
    </div>
  );
}
