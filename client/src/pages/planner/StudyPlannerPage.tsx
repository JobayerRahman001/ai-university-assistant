import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarRange, CheckCircle2, SkipForward, RefreshCcw, Trash2, Plus } from 'lucide-react';
import { aiApi, coursesApi } from '../../api/endpoints.js';
import { useToast } from '../../context/ToastContext.js';
import { Badge, Button, Card, CardBody, CardHeader, EmptyState, Field, Input, Modal, PageHeader, ProgressBar, Select, Skeleton } from '../../components/ui.js';
import { cn, formatDateOnly } from '../../lib/utils.js';
import type { StudyPlan, StudyTask } from '../../types/index.js';

export default function StudyPlannerPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [openPlan, setOpenPlan] = useState<string | null>(null);
  const [form, setForm] = useState({ courseId: '', examDate: '', hoursPerDay: 2, topics: '', confidence: 'medium', preferredTime: '' });

  const plans = useQuery({ queryKey: ['study-plans'], queryFn: () => aiApi.studyPlans() });
  const courses = useQuery({ queryKey: ['courses', 'planner'], queryFn: () => coursesApi.list({ scope: 'enrolled' }) });

  const detail = useQuery({
    queryKey: ['study-plan', openPlan],
    queryFn: () => aiApi.studyPlan(openPlan!),
    enabled: !!openPlan,
  });

  const create = useMutation({
    mutationFn: () =>
      aiApi.createStudyPlan({
        courseId: form.courseId || null,
        examDate: form.examDate || null,
        hoursPerDay: Number(form.hoursPerDay),
        topics: form.topics.split(',').map((t) => t.trim()).filter(Boolean),
        confidence: form.confidence,
        preferredTime: form.preferredTime || undefined,
      }),
    onSuccess: () => {
      toast('success', 'Study plan created');
      setCreateOpen(false);
      setForm({ courseId: '', examDate: '', hoursPerDay: 2, topics: '', confidence: 'medium', preferredTime: '' });
      void queryClient.invalidateQueries({ queryKey: ['study-plans'] });
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Could not create plan'),
  });

  const updateTask = useMutation({
    mutationFn: (input: { planId: string; taskId: string; status: string }) => aiApi.updateTask(input.planId, input.taskId, input.status),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['study-plan'] });
      void queryClient.invalidateQueries({ queryKey: ['study-plans'] });
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Update failed'),
  });

  const regenerate = useMutation({
    mutationFn: (planId: string) => aiApi.regeneratePlan(planId),
    onSuccess: () => {
      toast('success', 'Plan rescheduled around your remaining tasks');
      void queryClient.invalidateQueries({ queryKey: ['study-plan'] });
      void queryClient.invalidateQueries({ queryKey: ['study-plans'] });
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Could not reschedule'),
  });

  return (
    <div>
      <PageHeader
        title="Study Planner"
        subtitle="Deterministic day-by-day plans built around your exam date, available hours and confidence."
        action={<Button onClick={() => setCreateOpen(true)}><Plus className="h-4 w-4" /> New study plan</Button>}
      />

      {plans.isLoading ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">{[1, 2].map((i) => <Skeleton key={i} className="h-40" />)}</div>
      ) : (plans.data?.plans ?? []).length === 0 ? (
        <EmptyState
          icon={<CalendarRange className="h-6 w-6" />}
          title="No study plans yet"
          message="Create a plan for your next exam — the planner distributes your topics across the days you have left, interleaves revision when confidence is low, and reserves the final day for full review."
          action={<Button size="sm" onClick={() => setCreateOpen(true)}>Create my first plan</Button>}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {plans.data!.plans.map((plan) => (
            <PlanCard
              key={plan.id}
              plan={plan}
              onOpen={() => setOpenPlan(plan.id)}
              onRegenerate={() => regenerate.mutate(plan.id)}
              regenerating={regenerate.isPending}
            />
          ))}
        </div>
      )}

      {openPlan && detail.data && (
        <Modal open onClose={() => setOpenPlan(null)} title={detail.data.plan.title} wide>
          <PlanDetail
            tasks={detail.data.tasks}
            onStatus={(taskId, status) => updateTask.mutate({ planId: openPlan, taskId, status })}
          />
        </Modal>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create study plan" wide>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate();
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <Field label="Course" hint="Optional">
              <Select value={form.courseId} onChange={(e) => setForm((f) => ({ ...f, courseId: e.target.value }))}>
                <option value="">— Personal plan —</option>
                {(courses.data?.courses ?? []).map((c) => (
                  <option key={c.id} value={c.id}>{c.code} — {c.title}</option>
                ))}
              </Select>
            </Field>
            <Field label="Exam date">
              <Input type="date" value={form.examDate} onChange={(e) => setForm((f) => ({ ...f, examDate: e.target.value }))} />
            </Field>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Hours per day">
              <Input type="number" min={0.5} max={12} step={0.5} value={form.hoursPerDay} onChange={(e) => setForm((f) => ({ ...f, hoursPerDay: Number(e.target.value) }))} />
            </Field>
            <Field label="Current confidence">
              <Select value={form.confidence} onChange={(e) => setForm((f) => ({ ...f, confidence: e.target.value }))}>
                <option value="low">Low — start from fundamentals</option>
                <option value="medium">Medium — mix practice</option>
                <option value="high">High — advanced problems</option>
              </Select>
            </Field>
            <Field label="Preferred time" hint="Optional">
              <Input value={form.preferredTime} onChange={(e) => setForm((f) => ({ ...f, preferredTime: e.target.value }))} placeholder="Evenings 7-10" />
            </Field>
          </div>
          <Field label="Topics" hint="Comma-separated. Leave empty for a general course review.">
            <Input value={form.topics} onChange={(e) => setForm((f) => ({ ...f, topics: e.target.value }))} placeholder="Lexical Analysis, Parsing, Syntax Directed Translation" />
          </Field>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" loading={create.isPending}>Generate plan</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

function PlanCard({ plan, onOpen, onRegenerate, regenerating }: { plan: StudyPlan; onOpen: () => void; onRegenerate: () => void; regenerating: boolean }) {
  const pct = plan.total_tasks > 0 ? Math.round((plan.completed_tasks / plan.total_tasks) * 100) : 0;
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            {plan.course_code && <Badge tone="blue">{plan.course_code}</Badge>}
            <span className="truncate">{plan.title}</span>
          </p>
          <p className="mt-0.5 text-xs text-slate-400">
            {plan.exam_date ? `Exam ${formatDateOnly(plan.exam_date)}` : 'No exam date'} · {plan.hours_per_day}h/day · confidence: {plan.confidence}
          </p>
        </div>
        <Badge tone={plan.status === 'completed' ? 'green' : 'blue'} className="capitalize">{plan.status}</Badge>
      </div>
      <div className="mt-3">
        <div className="mb-1 flex justify-between text-xs text-slate-500">
          <span>{plan.completed_tasks}/{plan.total_tasks} tasks done</span>
          <span>{pct}%</span>
        </div>
        <ProgressBar value={pct} tone={pct === 100 ? 'green' : 'blue'} />
      </div>
      <div className="mt-4 flex gap-2">
        <Button size="sm" variant="secondary" className="flex-1" onClick={onOpen}>
          Open plan
        </Button>
        <Button size="sm" variant="outline" onClick={onRegenerate} loading={regenerating} title="Reschedule pending tasks from today">
          <RefreshCcw className="h-3.5 w-3.5" /> Reschedule
        </Button>
      </div>
    </Card>
  );
}

function PlanDetail({ tasks, onStatus }: { tasks: StudyTask[]; onStatus: (taskId: string, status: string) => void }) {
  const byDay = new Map<number, StudyTask[]>();
  for (const t of tasks) {
    const list = byDay.get(t.day_index) ?? [];
    list.push(t);
    byDay.set(t.day_index, list);
  }
  return (
    <div className="space-y-3">
      {[...byDay.entries()].sort((a, b) => a[0] - b[0]).map(([day, dayTasks]) => (
        <div key={day} className="rounded-lg border border-slate-100">
          <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-3 py-2 text-xs">
            <span className="font-semibold text-slate-700">Day {day} · {formatDateOnly(dayTasks[0].task_date)}</span>
            <span className="text-slate-400">{dayTasks.reduce((s, t) => s + Number(t.hours), 0)}h planned</span>
          </div>
          <div className="space-y-2 p-3">
            {dayTasks.map((t) => (
              <div key={t.id} className={cn('flex items-start justify-between gap-2 rounded-lg px-3 py-2', t.status === 'completed' && 'bg-emerald-50', t.status === 'skipped' && 'opacity-50')}>
                <div className="min-w-0">
                  <p className={cn('text-sm font-medium text-slate-800', t.status === 'completed' && 'line-through')}>{t.topic}</p>
                  {t.description && <p className="mt-0.5 text-xs text-slate-500">{t.description}</p>}
                  <p className="mt-0.5 text-xs text-slate-400">{Number(t.hours)}h</p>
                </div>
                <div className="flex shrink-0 gap-1">
                  <Button size="sm" variant="ghost" title="Mark completed" onClick={() => onStatus(t.id, 'completed')}>
                    <CheckCircle2 className={cn('h-4 w-4', t.status === 'completed' ? 'text-emerald-500' : 'text-slate-300')} />
                  </Button>
                  <Button size="sm" variant="ghost" title="Skip" onClick={() => onStatus(t.id, 'skipped')}>
                    <SkipForward className={cn('h-4 w-4', t.status === 'skipped' ? 'text-amber-500' : 'text-slate-300')} />
                  </Button>
                  <Button size="sm" variant="ghost" title="Reset to pending" onClick={() => onStatus(t.id, 'pending')}>
                    <Trash2 className="h-4 w-4 text-slate-300" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
