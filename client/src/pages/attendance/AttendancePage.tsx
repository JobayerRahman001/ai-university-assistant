import { useQuery } from '@tanstack/react-query';
import { CalendarCheck, AlertTriangle } from 'lucide-react';
import { attendanceApi } from '../../api/endpoints.js';
import { useAuth } from '../../context/AuthContext.js';
import { Badge, Card, CardBody, CardHeader, EmptyState, PageHeader, ProgressBar, Skeleton, StatCard } from '../../components/ui.js';

export default function AttendancePage() {
  const { user } = useAuth();
  const isStudent = user?.role === 'student';
  const { data, isLoading } = useQuery({
    queryKey: ['attendance-me'],
    queryFn: () => attendanceApi.me(),
    enabled: isStudent,
  });

  if (!isStudent) {
    return (
      <div>
        <PageHeader title="Attendance" subtitle="Mark attendance from each course's Attendance tab." />
        <EmptyState icon={<CalendarCheck className="h-6 w-6" />} title="Instructor view" message="Open one of your courses and use the Attendance tab to record sessions and see per-student summaries." />
      </div>
    );
  }

  if (isLoading)
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[1, 2, 3].map((i) => <Skeleton key={i} className="h-40" />)}
      </div>
    );

  const summaries = data?.summaries ?? [];
  const threshold = data?.threshold ?? 75;
  const overall =
    summaries.length > 0
      ? Math.round((summaries.reduce((acc, s) => acc + (s.percent ?? 0), 0) / summaries.length) * 10) / 10
      : null;
  const warnings = summaries.filter((s) => s.belowThreshold);

  return (
    <div>
      <PageHeader title="Attendance" subtitle={`Minimum requirement: ${threshold}% per course. Late and excused sessions count as attended.`} />

      {summaries.length === 0 ? (
        <EmptyState icon={<CalendarCheck className="h-6 w-6" />} title="No attendance records yet" message="Once your instructors start recording attendance, your per-course summary appears here." />
      ) : (
        <>
          <div className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard label="Overall average" value={overall !== null ? `${overall}%` : '—'} icon={<CalendarCheck className="h-5 w-5" />} />
            <StatCard label="Courses tracked" value={summaries.length} tone="purple" />
            <StatCard
              label="Below requirement"
              value={warnings.length}
              sub={warnings.length > 0 ? warnings.map((w) => w.courseCode).join(', ') : 'All good 👍'}
              tone={warnings.length > 0 ? 'rose' : 'green'}
              icon={warnings.length > 0 ? <AlertTriangle className="h-5 w-5" /> : undefined}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {summaries.map((s) => (
              <Card key={s.courseId}>
                <CardHeader
                  title={
                    <span className="flex items-center gap-2">
                      <Badge tone="blue">{s.courseCode}</Badge> {s.courseTitle}
                    </span>
                  }
                  action={s.belowThreshold ? <Badge tone="rose">Below {threshold}%</Badge> : <Badge tone="green">OK</Badge>}
                />
                <CardBody className="pt-4">
                  <div className="mb-2 flex items-end justify-between">
                    <span className="text-2xl font-bold text-slate-900">{s.percent !== null ? `${s.percent}%` : '—'}</span>
                    <span className="text-xs text-slate-400">{s.total} sessions recorded</span>
                  </div>
                  <ProgressBar value={s.percent} tone={s.belowThreshold ? 'rose' : 'green'} />
                  <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
                    <Badge tone="green">present {s.counts.present}</Badge>
                    <Badge tone="amber">late {s.counts.late}</Badge>
                    <Badge tone="gray">excused {s.counts.excused}</Badge>
                    <Badge tone="rose">absent {s.counts.absent}</Badge>
                  </div>
                </CardBody>
              </Card>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
