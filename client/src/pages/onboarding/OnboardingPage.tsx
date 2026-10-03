import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { GraduationCap, Check, ArrowRight, ArrowLeft, Upload } from 'lucide-react';
import { authApi, universitiesApi } from '../../api/endpoints.js';
import { useAuth } from '../../context/AuthContext.js';
import { useToast } from '../../context/ToastContext.js';
import { Avatar, Button, Card, Field, Input, Select } from '../../components/ui.js';
import { cn } from '../../lib/utils.js';

const STEPS = ['Account', 'University', 'Academic Info', 'Profile', 'Complete'];

export default function OnboardingPage() {
  const { user, refresh } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [step, setStep] = useState(2); // Step 1 (account) was completed at registration.
  const [universityId, setUniversityId] = useState('');
  const [otherUniversityName, setOtherUniversityName] = useState('');
  const [isOther, setIsOther] = useState(false);
  const [programId, setProgramId] = useState('');
  const [programName, setProgramName] = useState('');
  const [studentNumber, setStudentNumber] = useState('');
  const [batch, setBatch] = useState('');
  const [currentSemester, setCurrentSemester] = useState('');
  const [phone, setPhone] = useState('');
  const [timezone, setTimezone] = useState('Asia/Dhaka');
  const [preferredStudyHours, setPreferredStudyHours] = useState('');
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);

  const universities = useQuery({ queryKey: ['universities'], queryFn: () => universitiesApi.list() });
  const programs = useQuery({
    queryKey: ['university-programs', universityId],
    queryFn: () => universitiesApi.programs(universityId),
    enabled: !!universityId && !isOther,
  });

  const finish = useMutation({
    mutationFn: async () => {
      if (avatarFile) {
        const fd = new FormData();
        fd.append('avatar', avatarFile);
        await authApi.uploadAvatar(fd);
      }
      return authApi.completeOnboarding({
        universityId: isOther ? undefined : universityId,
        otherUniversityName: isOther ? otherUniversityName : undefined,
        programId: programId || null,
        programName: programName.trim() || null,
        studentNumber: studentNumber || undefined,
        batch: batch || undefined,
        currentSemester: currentSemester || undefined,
        phone: phone || undefined,
        timezone: timezone || undefined,
        preferredStudyHours: preferredStudyHours || undefined,
      });
    },
    onSuccess: async () => {
      await refresh();
      toast('success', 'Welcome aboard! Your academic workspace is ready.');
      navigate('/dashboard');
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Onboarding failed'),
  });

  const canContinue = step === 2 ? (isOther ? otherUniversityName.trim().length >= 3 : !!universityId) : true;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (step < 4) {
      if (canContinue) setStep(step + 1);
      return;
    }
    finish.mutate();
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-14 max-w-3xl items-center gap-2 px-4">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-brand-500 to-brand-700 text-white">
            <GraduationCap className="h-4 w-4" />
          </div>
          <span className="text-sm font-bold text-slate-900">Set up your academic workspace</span>
        </div>
      </header>

      <div className="mx-auto max-w-2xl px-4 py-10">
        <div className="mb-8 flex items-center">
          {STEPS.map((label, i) => {
            const num = i + 1;
            const done = step > num;
            const active = step === num;
            return (
              <div key={label} className={cn('flex items-center', i < STEPS.length - 1 && 'flex-1')}>
                <div className="flex flex-col items-center">
                  <div className={cn(
                    'flex h-9 w-9 items-center justify-center rounded-full text-xs font-bold ring-2 transition',
                    done ? 'bg-emerald-500 text-white ring-emerald-500' : active ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-slate-400 ring-slate-200',
                  )}>
                    {done ? <Check className="h-4 w-4" /> : num}
                  </div>
                  <span className={cn('mt-1.5 hidden text-[10px] font-medium sm:block', active ? 'text-brand-700' : 'text-slate-400')}>{label}</span>
                </div>
                {i < STEPS.length - 1 && <div className={cn('mx-2 mb-0 h-0.5 flex-1 sm:mb-5', step > num ? 'bg-emerald-400' : 'bg-slate-200')} />}
              </div>
            );
          })}
        </div>

        <Card className="p-6 sm:p-8">
          <form onSubmit={submit} className="space-y-4">
            {step === 2 && (
              <>
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Select your university</h2>
                  <p className="mt-0.5 text-sm text-slate-500">
                    Independent University, Bangladesh (IUB) is our first supported university. Don't see yours? Add it below.
                  </p>
                </div>
                <div className="space-y-2">
                  {(universities.data?.universities ?? []).map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => { setIsOther(false); setUniversityId(u.id); setProgramId(''); }}
                      className={cn(
                        'flex w-full items-center justify-between rounded-xl border px-4 py-3 text-left transition',
                        !isOther && universityId === u.id ? 'border-brand-500 bg-brand-50/70 ring-1 ring-brand-400' : 'border-slate-200 hover:border-brand-300',
                      )}
                    >
                      <div>
                        <p className="text-sm font-semibold text-slate-900">{u.name}</p>
                        <p className="text-xs text-slate-500">
                          {u.city ? `${u.city}, ` : ''}{u.country}
                          {u.status === 'community' ? ' · community-added' : ''}
                        </p>
                      </div>
                      {u.short_name && <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-600">{u.short_name}</span>}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => { setIsOther(true); setUniversityId(''); setProgramId(''); }}
                    className={cn(
                      'flex w-full items-center rounded-xl border px-4 py-3 text-left text-sm font-medium transition',
                      isOther ? 'border-brand-500 bg-brand-50/70 ring-1 ring-brand-400' : 'border-slate-200 hover:border-brand-300',
                    )}
                  >
                    Other university — add it
                  </button>
                  {isOther && (
                    <Field label="University name" hint="Added as a community university — you can use every feature immediately.">
                      <Input required value={otherUniversityName} onChange={(e) => setOtherUniversityName(e.target.value)} placeholder="e.g. University of Dhaka" />
                    </Field>
                  )}
                </div>
              </>
            )}

            {step === 3 && (
              <>
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Academic information</h2>
                  <p className="mt-0.5 text-sm text-slate-500">
                    Self-reported details — the platform is independent and never pulls official university records.
                  </p>
                </div>
                {!isOther && (
                  <Field label="Program" hint="Community-suggested programs are labeled — verify names with your university.">
                    <Select value={programId} onChange={(e) => { setProgramId(e.target.value); if (e.target.value !== '__custom__') setProgramName(''); }}>
                      <option value="">— Select a program —</option>
                      {(programs.data?.programs ?? []).map((p) => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                      <option value="__custom__">Other (type below)</option>
                    </Select>
                  </Field>
                )}
                {(isOther || programId === '__custom__') && (
                  <Field label="Program name">
                    <Input value={programName} onChange={(e) => setProgramName(e.target.value)} placeholder="e.g. BSc in Computer Science" />
                  </Field>
                )}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Field label="Student ID">
                    <Input required value={studentNumber} onChange={(e) => setStudentNumber(e.target.value)} placeholder="2026-xxx-xxx" />
                  </Field>
                  <Field label="Batch">
                    <Input value={batch} onChange={(e) => setBatch(e.target.value)} placeholder="Spring 2026" />
                  </Field>
                  <Field label="Current semester">
                    <Input value={currentSemester} onChange={(e) => setCurrentSemester(e.target.value)} placeholder="Fall 2026" />
                  </Field>
                </div>
              </>
            )}

            {step === 4 && (
              <>
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Profile & preferences</h2>
                  <p className="mt-0.5 text-sm text-slate-500">All optional — update anytime in Settings.</p>
                </div>
                <div className="flex items-center gap-4">
                  {avatarPreview
                    ? <img src={avatarPreview} alt="Avatar preview" className="h-14 w-14 rounded-full object-cover" />
                    : <Avatar name={user?.fullName ?? 'You'} className="h-14 w-14 text-base" />}
                  <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm hover:bg-slate-50">
                    <Upload className="h-4 w-4 text-slate-400" /> Upload picture
                    <input
                      type="file"
                      accept=".jpg,.jpeg,.png,.webp"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0] ?? null;
                        setAvatarFile(f);
                        if (f) setAvatarPreview(URL.createObjectURL(f));
                      }}
                    />
                  </label>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Field label="Phone">
                    <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+880…" />
                  </Field>
                  <Field label="Timezone">
                    <Select value={timezone} onChange={(e) => setTimezone(e.target.value)}>
                      {['Asia/Dhaka', 'UTC', 'Europe/London', 'America/New_York', 'America/Toronto', 'Asia/Kolkata', 'Asia/Dubai', 'Australia/Sydney'].map((tz) => (
                        <option key={tz}>{tz}</option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Preferred study hours">
                    <Input value={preferredStudyHours} onChange={(e) => setPreferredStudyHours(e.target.value)} placeholder="Evenings 7–10" />
                  </Field>
                </div>
              </>
            )}

            {step === 5 && (
              <div className="py-6 text-center">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100">
                  <Check className="h-7 w-7 text-emerald-600" />
                </div>
                <h2 className="mt-4 text-lg font-bold text-slate-900">You're all set, {user?.fullName?.split(' ')[0]}!</h2>
                <p className="mx-auto mt-1 max-w-sm text-sm text-slate-500">
                  Your workspace at {isOther ? otherUniversityName : 'your university'} is ready. Add your first course,
                  import your records, or ask the AI assistant anything.
                </p>
              </div>
            )}

            <div className="flex items-center justify-between pt-2">
              {step > 2 ? (
                <Button type="button" variant="outline" onClick={() => setStep(step - 1)}><ArrowLeft className="h-4 w-4" /> Back</Button>
              ) : <span />}
              {step < 4 ? (
                <Button type="submit" disabled={!canContinue}>Continue <ArrowRight className="h-4 w-4" /></Button>
              ) : step === 4 ? (
                <Button type="submit" loading={finish.isPending}><Check className="h-4 w-4" /> Complete setup</Button>
              ) : (
                <Button type="button" onClick={() => navigate('/dashboard')}>Go to dashboard <ArrowRight className="h-4 w-4" /></Button>
              )}
            </div>
          </form>
        </Card>

        <button onClick={() => navigate('/dashboard')} className="mx-auto mt-4 block text-xs text-slate-400 hover:text-slate-600">
          Skip for now — set this up later from Settings
        </button>
      </div>
    </div>
  );
}
