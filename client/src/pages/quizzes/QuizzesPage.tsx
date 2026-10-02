import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HelpCircle, Sparkles, RotateCcw } from 'lucide-react';
import { aiApi, coursesApi, documentsApi } from '../../api/endpoints.js';
import { useToast } from '../../context/ToastContext.js';
import { Badge, Button, Card, CardBody, CardHeader, EmptyState, Field, Input, Modal, PageHeader, Select, Skeleton, TableShell } from '../../components/ui.js';
import { cn, formatDateTime } from '../../lib/utils.js';
import type { QuizAttemptResult, QuizQuestion } from '../../types/index.js';

export default function QuizzesPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  // Generator state
  const [genOpen, setGenOpen] = useState(false);
  const [form, setForm] = useState({ courseId: '', documentId: '', topic: '', count: 5, mcq: true, trueFalse: true, shortAnswer: true });
  const courses = useQuery({ queryKey: ['courses', 'quizzes'], queryFn: () => coursesApi.list({ scope: 'enrolled' }) });
  const selectedDocs = useQuery({
    queryKey: ['documents', 'quiz-gen', form.courseId],
    queryFn: () => documentsApi.list({ courseId: form.courseId, status: 'ready' }),
    enabled: !!form.courseId,
  });

  const quizzes = useQuery({ queryKey: ['quizzes'], queryFn: () => aiApi.quizzes() });

  // Taking state
  const [active, setActive] = useState<{ quizId: string; questions: QuizQuestion[] } | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [result, setResult] = useState<QuizAttemptResult | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const generate = useMutation({
    mutationFn: () =>
      aiApi.generateQuiz({
        courseId: form.courseId || null,
        documentId: form.documentId || null,
        topic: form.topic || null,
        count: Number(form.count),
        types: [form.mcq && 'mcq', form.trueFalse && 'true_false', form.shortAnswer && 'short_answer'].filter(Boolean) as string[],
      }),
    onSuccess: async (res) => {
      toast('success', `Quiz generated (${res.generationMode === 'extractive' ? 'from your materials' : 'AI generated'})`);
      setGenOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['quizzes'] });
      const detail = await aiApi.quiz(res.quizId);
      setActive({ quizId: res.quizId, questions: detail.questions });
      setAnswers({});
      setResult(null);
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Generation failed'),
  });

  const openQuiz = async (quizId: string) => {
    const detail = await aiApi.quiz(quizId);
    setActive({ quizId, questions: detail.questions });
    setAnswers({});
    setResult(null);
  };

  const submit = async () => {
    if (!active) return;
    setSubmitting(true);
    try {
      const res = await aiApi.submitAttempt(active.quizId, answers);
      setResult(res);
      void queryClient.invalidateQueries({ queryKey: ['quizzes'] });
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Submission failed');
    } finally {
      setSubmitting(false);
    }
  };

  const typesList = [form.mcq && 'MCQ', form.trueFalse && 'True/False', form.shortAnswer && 'Short answer'].filter(Boolean).join(', ');

  return (
    <div>
      <PageHeader
        title="Quizzes"
        subtitle="Practice quizzes generated from your own course materials."
        action={<Button onClick={() => setGenOpen(true)}><Sparkles className="h-4 w-4" /> Generate quiz</Button>}
      />

      {/* Active quiz / result */}
      {active && (
        <Card className="mb-6">
          <CardHeader
            title={result ? `Result: ${result.score}/${result.total}` : `Question practice — ${active.questions.length} questions`}
            subtitle={result ? 'Review the explanations below.' : 'Answer the questions, then submit for instant feedback.'}
            action={
              <Button variant="ghost" size="sm" onClick={() => { setActive(null); setResult(null); }}>
                Close
              </Button>
            }
          />
          <CardBody className="space-y-4 pt-4">
            {active.questions.map((q, idx) => {
              const review = result?.review.find((r) => r.questionId === q.id);
              return (
                <div key={q.id} className={cn('rounded-xl border p-4', review ? (review.correct ? 'border-emerald-200 bg-emerald-50/40' : 'border-rose-200 bg-rose-50/40') : 'border-slate-200')}>
                  <p className="text-sm font-medium text-slate-900">
                    {idx + 1}. {q.question}
                  </p>
                  {q.question_type === 'mcq' ? (
                    <div className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                      {q.options.map((opt) => (
                        <button
                          key={opt}
                          disabled={!!result}
                          onClick={() => setAnswers((a) => ({ ...a, [q.id]: opt }))}
                          className={cn(
                            'rounded-lg border px-3 py-2 text-left text-sm transition',
                            answers[q.id] === opt ? 'border-brand-400 bg-brand-50 text-brand-900' : 'border-slate-200 bg-white hover:border-brand-200',
                            review && review.correct && opt === review.correctAnswer && 'border-emerald-400 bg-emerald-100',
                            review && !review.correct && opt === review.correctAnswer && 'border-emerald-400 bg-emerald-100',
                          )}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  ) : q.question_type === 'true_false' ? (
                    <div className="mt-2.5 flex gap-2">
                      {['True', 'False'].map((opt) => (
                        <button
                          key={opt}
                          disabled={!!result}
                          onClick={() => setAnswers((a) => ({ ...a, [q.id]: opt }))}
                          className={cn(
                            'rounded-lg border px-5 py-2 text-sm font-medium transition',
                            answers[q.id] === opt ? 'border-brand-400 bg-brand-50 text-brand-900' : 'border-slate-200 bg-white hover:border-brand-200',
                          )}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <Input
                      className="mt-2.5"
                      placeholder="Type your answer…"
                      disabled={!!result}
                      value={answers[q.id] ?? ''}
                      onChange={(e) => setAnswers((a) => ({ ...a, [q.id]: e.target.value }))}
                    />
                  )}
                  {review && (
                    <div className="mt-2.5 rounded-lg bg-white/70 p-2.5 text-xs">
                      <p className={cn('font-semibold', review.correct ? 'text-emerald-700' : 'text-rose-700')}>
                        {review.correct ? '✓ Correct' : '✗ Incorrect'}
                        {!review.correct && ` — correct answer: ${review.correctAnswer}`}
                      </p>
                      {review.explanation && <p className="mt-1 text-slate-500">{review.explanation}</p>}
                    </div>
                  )}
                </div>
              );
            })}
            {!result ? (
              <Button className="w-full" onClick={() => void submit()} loading={submitting} disabled={Object.keys(answers).length < active.questions.length}>
                Submit answers ({Object.keys(answers).length}/{active.questions.length})
              </Button>
            ) : (
              <Button className="w-full" variant="outline" onClick={() => { setAnswers({}); setResult(null); }}>
                <RotateCcw className="h-4 w-4" /> Retake
              </Button>
            )}
          </CardBody>
        </Card>
      )}

      {/* History */}
      {quizzes.isLoading ? (
        <Skeleton className="h-40" />
      ) : (quizzes.data?.quizzes ?? []).length === 0 ? (
        <EmptyState icon={<HelpCircle className="h-6 w-6" />} title="No quizzes yet" message="Generate your first quiz from any course or uploaded document." action={<Button size="sm" onClick={() => setGenOpen(true)}>Generate quiz</Button>} />
      ) : (
        <Card>
          <CardHeader title="Quiz history" subtitle="Every quiz you've generated, with best scores" />
          <CardBody className="pt-2">
            <TableShell head={<tr><th className="px-3 py-2">Topic</th><th className="px-3 py-2">Course</th><th className="px-3 py-2">Questions</th><th className="px-3 py-2">Best score</th><th className="px-3 py-2">Created</th><th className="px-3 py-2"></th></tr>}>
              {quizzes.data!.quizzes.map((q) => (
                <tr key={q.id} className="hover:bg-slate-50">
                  <td className="px-3 py-2.5 font-medium text-slate-800">{q.topic ?? 'Course material'}</td>
                  <td className="px-3 py-2.5">{q.course_code ? <Badge tone="blue">{q.course_code}</Badge> : '—'}</td>
                  <td className="px-3 py-2.5">{q.question_count}</td>
                  <td className="px-3 py-2.5">{q.best_score ?? <span className="text-slate-400">Not attempted</span>}</td>
                  <td className="px-3 py-2.5 text-slate-500">{formatDateTime(q.created_at)}</td>
                  <td className="px-3 py-2.5 text-right">
                    <Button size="sm" variant="outline" onClick={() => void openQuiz(q.id)}>Practice</Button>
                  </td>
                </tr>
              ))}
            </TableShell>
          </CardBody>
        </Card>
      )}

      {/* Generator modal */}
      <Modal open={genOpen} onClose={() => setGenOpen(false)} title="Generate a quiz" wide>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            generate.mutate();
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <Field label="Course">
              <Select
                value={form.courseId}
                onChange={(e) => {
                  setForm((f) => ({ ...f, courseId: e.target.value, documentId: '' }));
                }}
              >
                <option value="">— Select course —</option>
                {(courses.data?.courses ?? []).map((c) => (
                  <option key={c.id} value={c.id}>{c.code} — {c.title}</option>
                ))}
              </Select>
            </Field>
            <Field label="Document" hint="Optional — narrow to one document">
              <Select value={form.documentId} onChange={(e) => setForm((f) => ({ ...f, documentId: e.target.value }))} disabled={!form.courseId}>
                <option value="">All course materials</option>
                {(selectedDocs.data?.documents ?? []).map((d) => (
                  <option key={d.id} value={d.id}>{d.title}</option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Topic focus" hint="Optional — e.g. “parsing”">
            <Input value={form.topic} onChange={(e) => setForm((f) => ({ ...f, topic: e.target.value }))} placeholder="Leave empty to cover everything" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Number of questions">
              <Input type="number" min={3} max={20} value={form.count} onChange={(e) => setForm((f) => ({ ...f, count: Number(e.target.value) }))} />
            </Field>
            <Field label="Question types">
              <div className="flex h-9.5 items-center gap-3 pt-2 text-xs">
                <label className="flex items-center gap-1"><input type="checkbox" checked={form.mcq} onChange={(e) => setForm((f) => ({ ...f, mcq: e.target.checked }))} /> MCQ</label>
                <label className="flex items-center gap-1"><input type="checkbox" checked={form.trueFalse} onChange={(e) => setForm((f) => ({ ...f, trueFalse: e.target.checked }))} /> True/False</label>
                <label className="flex items-center gap-1"><input type="checkbox" checked={form.shortAnswer} onChange={(e) => setForm((f) => ({ ...f, shortAnswer: e.target.checked }))} /> Short</label>
              </div>
            </Field>
          </div>
          <p className="text-xs text-slate-400">Types: {typesList || 'none selected'}</p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setGenOpen(false)}>Cancel</Button>
            <Button type="submit" loading={generate.isPending} disabled={!typesList}>Generate</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
