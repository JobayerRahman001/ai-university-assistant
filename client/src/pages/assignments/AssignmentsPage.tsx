import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardList, CheckCircle2, CircleDashed, Clock } from 'lucide-react';
import { assignmentsApi } from '../../api/endpoints.js';
import { useAuth } from '../../context/AuthContext.js';
import { useToast } from '../../context/ToastContext.js';
import { Badge, Button, Card, EmptyState, Field, Input, Modal, PageHeader, Pagination, Skeleton, Textarea } from '../../components/ui.js';
import { cn, daysUntil, formatDateTime } from '../../lib/utils.js';
import type { Assignment } from '../../types/index.js';

type Filter = 'all' | 'upcoming' | 'overdue' | 'completed';

export default function AssignmentsPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<Filter>('all');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Assignment | null>(null);
  const [notes, setNotes] = useState('');

  const apiFilter = filter === 'upcoming' ? 'upcoming' : filter === 'overdue' ? 'overdue' : 'all';
  const { data, isLoading } = useQuery({
    queryKey: ['assignments', apiFilter, page],
    queryFn: () => assignmentsApi.list({ scope: apiFilter as 'upcoming' | 'overdue' | 'all', page, limit: 20 }),
  });

  const submitStatus = useMutation({
    mutationFn: (input: { assignment: Assignment; status: string; notes?: string }) =>
      assignmentsApi.submit(input.assignment.id, { status: input.status, notes: input.notes }),
    onSuccess: (_res, input) => {
      toast('success', input.status === 'submitted' ? 'Assignment submitted!' : 'Progress saved');
      setEditing(null);
      void queryClient.invalidateQueries({ queryKey: ['assignments'] });
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Update failed'),
  });

  const assignments = data?.assignments ?? [];
  const visible = assignments.filter((a) => {
    if (filter === 'completed') return a.submission_status === 'submitted' || a.submission_status === 'graded';
    return true;
  });

  const isStudent = user?.role === 'student';

  return (
    <div>
      <PageHeader title="Assignments" subtitle="Track deadlines, progress and feedback." />

      <div className="mb-4 flex flex-wrap gap-1.5">
        {(['all', 'upcoming', 'overdue', 'completed'] as Filter[]).map((f) => (
          <button
            key={f}
            onClick={() => { setFilter(f); setPage(1); }}
            className={cn(
              'rounded-full px-3.5 py-1.5 text-xs font-medium capitalize transition',
              filter === f ? 'bg-brand-600 text-white shadow-sm' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50',
            )}
          >
            {f}
          </button>
        ))}
      </div>

      {isLoading ? (
        <div className="space-y-2">
          {[1, 2, 3].map((i) => <Skeleton key={i} className="h-20" />)}
        </div>
      ) : visible.length === 0 ? (
        <EmptyState icon={<ClipboardList className="h-6 w-6" />} title={`No ${filter === 'all' ? '' : filter} assignments`} message="You're all caught up." />
      ) : (
        <div className="space-y-2.5">
          {visible.map((a) => {
            const days = daysUntil(a.due_at);
            const overdue = days !== null && days < 0 && (a.submission_status === null || ['not_started', 'in_progress'].includes(a.submission_status));
            return (
              <Card key={a.id} className={cn('p-4', overdue && 'border-rose-200 bg-rose-50/30')}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="blue">{a.course_code}</Badge>
                      <h3 className="font-semibold text-slate-900">{a.title}</h3>
                      {overdue && <Badge tone="rose">Overdue</Badge>}
                      {a.submission_status === 'graded' && <Badge tone="green">Graded {a.grade}/{a.total_points}</Badge>}
                      {a.submission_status === 'submitted' && <Badge tone="blue">Submitted</Badge>}
                      {a.submission_status === 'in_progress' && <Badge tone="amber">In progress</Badge>}
                    </div>
                    {a.description && <p className="mt-1.5 line-clamp-2 text-sm text-slate-600">{a.description}</p>}
                    <p className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-400">
                      <Clock className="h-3.5 w-3.5" />
                      {a.due_at ? `Due ${formatDateTime(a.due_at)}` : 'No deadline'} · {a.total_points} points
                      {a.feedback && <span className="ml-2 text-emerald-600">Feedback: {a.feedback}</span>}
                    </p>
                  </div>
                  {isStudent && a.submission_status !== 'graded' && (
                    <div className="flex gap-2">
                      {a.submission_status !== 'in_progress' && a.submission_status !== 'submitted' && (
                        <Button size="sm" variant="outline" onClick={() => submitStatus.mutate({ assignment: a, status: 'in_progress' })} loading={submitStatus.isPending}>
                          <CircleDashed className="h-3.5 w-3.5" /> Start
                        </Button>
                      )}
                      {a.submission_status !== 'submitted' && (
                        <Button size="sm" onClick={() => { setEditing(a); setNotes(a.submission_notes ?? ''); }}>
                          <CheckCircle2 className="h-3.5 w-3.5" /> Submit
                        </Button>
                      )}
                      {a.submission_status === 'submitted' && (
                        <Button size="sm" variant="outline" onClick={() => { setEditing(a); setNotes(a.submission_notes ?? ''); }}>
                          Edit submission
                        </Button>
                      )}
                    </div>
                  )}
                  {user?.role === 'instructor' && a.instructor_id === user.id && (
                    <SubmissionCount assignmentId={a.id} />
                  )}
                </div>
              </Card>
            );
          })}
          {data?.meta && <Pagination page={data.meta.page} totalPages={data.meta.totalPages} onChange={setPage} />}
        </div>
      )}

      <Modal open={!!editing} onClose={() => setEditing(null)} title={`Submit — ${editing?.title ?? ''}`}>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (editing) submitStatus.mutate({ assignment: editing, status: 'submitted', notes });
          }}
        >
          <Field label="Your submission" hint="Describe your work, paste links or add notes for the instructor.">
            <Textarea rows={5} required value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What did you do? Include any links…" />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
            <Button type="submit" loading={submitStatus.isPending}>Submit assignment</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

function SubmissionCount({ assignmentId }: { assignmentId: string }) {
  const { data } = useQuery({ queryKey: ['submission-count', assignmentId], queryFn: () => assignmentsApi.submissions(assignmentId) });
  const submitted = (data?.submissions ?? []).filter((s) => s.status === 'submitted' || s.status === 'graded').length;
  return <Badge tone="gray">{submitted}/{data?.submissions.length ?? 0} submitted</Badge>;
}
