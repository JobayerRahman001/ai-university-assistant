import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock, MapPin, Timer } from 'lucide-react';
import { examsApi } from '../../api/endpoints.js';
import { Badge, Card, EmptyState, PageHeader, Skeleton } from '../../components/ui.js';
import { daysUntil, formatDateOnly } from '../../lib/utils.js';

export default function ExamsPage() {
  const [scope, setScope] = useState<'upcoming' | 'past'>('upcoming');
  const { data, isLoading } = useQuery({
    queryKey: ['exams', scope],
    queryFn: () => examsApi.list({ scope }),
  });

  return (
    <div>
      <PageHeader
        title="Exams"
        subtitle="Schedule, rooms and topics."
        action={
          <div className="flex rounded-lg border border-slate-200 bg-white p-0.5">
            {(['upcoming', 'past'] as const).map((s) => (
              <button key={s} onClick={() => setScope(s)} className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize ${scope === s ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>
                {s}
              </button>
            ))}
          </div>
        }
      />

      {isLoading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => <Skeleton key={i} className="h-44" />)}
        </div>
      ) : (data?.exams ?? []).length === 0 ? (
        <EmptyState icon={<CalendarClock className="h-6 w-6" />} title={`No ${scope} exams`} />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data!.exams.map((exam) => {
            const days = daysUntil(exam.exam_date);
            return (
              <Card key={exam.id} className="flex flex-col p-5">
                <div className="flex items-center justify-between">
                  <Badge tone={exam.exam_type === 'final' ? 'rose' : exam.exam_type === 'midterm' ? 'amber' : 'gray'} className="capitalize">{exam.exam_type}</Badge>
                  {scope === 'upcoming' && days !== null && days <= 7 && <Badge tone="rose">{days === 0 ? 'Today' : `in ${days} day${days === 1 ? '' : 's'}`}</Badge>}
                </div>
                <h3 className="mt-3 font-semibold text-slate-900">{exam.title}</h3>
                <Badge tone="blue" className="mt-1 self-start">{exam.course_code}</Badge>
                <div className="mt-3 space-y-1.5 text-xs text-slate-500">
                  <p className="flex items-center gap-1.5"><CalendarClock className="h-3.5 w-3.5 text-slate-400" /> {formatDateOnly(exam.exam_date)}{exam.start_time ? ` · ${exam.start_time}` : ''}</p>
                  {exam.duration_minutes && <p className="flex items-center gap-1.5"><Timer className="h-3.5 w-3.5 text-slate-400" /> {exam.duration_minutes} minutes</p>}
                  {exam.room && <p className="flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5 text-slate-400" /> {exam.room}</p>}
                </div>
                {exam.topics && (
                  <div className="mt-3 rounded-lg bg-slate-50 p-2.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Topics</p>
                    <p className="mt-1 line-clamp-3 text-xs text-slate-600">{exam.topics}</p>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
