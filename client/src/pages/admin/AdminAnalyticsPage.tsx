import { useQuery } from '@tanstack/react-query';
import { dashboardApi } from '../../api/endpoints.js';
import { Card, CardBody, CardHeader, PageHeader, Skeleton, StatCard } from '../../components/ui.js';
import { ChartBox, TrendLine, SimpleBar, DonutChart } from '../../components/Charts.js';

export default function AdminAnalyticsPage() {
  const { data, isLoading } = useQuery({ queryKey: ['analytics-admin'], queryFn: () => dashboardApi.adminAnalytics() });

  if (isLoading)
    return (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-64" />)}
      </div>
    );
  if (!data) return null;

  const usersByRole = (data.usersByRole as Array<{ role: string; count: number }>).map((r) => ({ name: r.role, count: r.count }));
  const docsByStatus = (data.docsByStatus as Array<{ status: string; count: number }>).map((r) => ({ name: r.status, count: r.count }));
  const aiByDay = (data.aiByDay as Array<{ day: string; count: number }>) ?? [];
  const enrollment = (data.enrollmentTrend as Array<{ code: string; students: number }>) ?? [];
  const docsByCourse = (data.documentsByCourse as Array<{ course_code: string; documents: number }>) ?? [];

  return (
    <div>
      <PageHeader title="System analytics" subtitle="Platform-wide usage, AI activity and content health." />

      <div className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total users" value={usersByRole.reduce((s, r) => s + r.count, 0)} />
        <StatCard label="AI messages" value={aiByDay.reduce((s, r) => s + r.count, 0)} sub="last 14 days" tone="purple" />
        <StatCard label="Documents" value={docsByStatus.reduce((s, r) => s + r.count, 0)} tone="green" />
        <StatCard label="Top course load" value={enrollment[0]?.code ?? '—'} sub={`${enrollment[0]?.students ?? 0} students`} tone="amber" />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {aiByDay.length > 0 && (
          <ChartBox title="AI messages per day" subtitle="Last 14 days">
            <TrendLine data={aiByDay.map((d) => ({ day: d.day.slice(5), count: d.count }))} dataKey="count" name="Messages" />
          </ChartBox>
        )}
        {usersByRole.length > 0 && (
          <ChartBox title="Users by role">
            <DonutChart data={usersByRole} nameKey="name" valueKey="count" />
          </ChartBox>
        )}
        {enrollment.length > 0 && (
          <ChartBox title="Enrollments by course" subtitle="Top 10">
            <SimpleBar data={enrollment.map((e) => ({ course: e.code, students: e.students }))} dataKey="students" name="Students" />
          </ChartBox>
        )}
        {docsByCourse.length > 0 && (
          <ChartBox title="Documents by course" subtitle="Top 10">
            <SimpleBar data={docsByCourse.map((d) => ({ course: d.course_code, documents: d.documents }))} dataKey="documents" name="Documents" />
          </ChartBox>
        )}
        {docsByStatus.length > 0 && (
          <Card className="lg:col-span-2">
            <CardHeader title="Document processing health" />
            <CardBody className="grid grid-cols-1 gap-3 pt-4 sm:grid-cols-3">
              {docsByStatus.map((s) => (
                <div key={s.name} className="rounded-lg bg-slate-50 p-4 text-center">
                  <p className="text-2xl font-bold text-slate-900">{s.count}</p>
                  <p className="mt-0.5 text-xs capitalize text-slate-500">{s.name}</p>
                </div>
              ))}
            </CardBody>
          </Card>
        )}
      </div>
    </div>
  );
}
