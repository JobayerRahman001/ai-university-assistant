import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { GraduationCap, Calculator, TrendingUp, Upload } from 'lucide-react';
import { gradesApi, coursesApi } from '../../api/endpoints.js';
import { useToast } from '../../context/ToastContext.js';
import { Badge, Button, Card, CardBody, CardHeader, EmptyState, PageHeader, Select, Skeleton, StatCard, TableShell } from '../../components/ui.js';
import { CsvImportModal } from '../../components/CsvImportModal.js';
import { ChartBox, TrendLine } from '../../components/Charts.js';

export default function GradesPage() {
  const { toast } = useToast();
  const { data, isLoading } = useQuery({ queryKey: ['grades-me'], queryFn: () => gradesApi.me() });
  const courses = useQuery({ queryKey: ['courses', 'grades'], queryFn: () => coursesApi.list({ scope: 'enrolled' }) });
  const [importOpen, setImportOpen] = useState(false);

  // What-if state: courseId -> hypothetical letter
  const [hypo, setHypo] = useState<Record<string, string>>({});
  const whatIf = useMutation({
    mutationFn: () => gradesApi.whatIf(Object.entries(hypo).map(([courseId, letter]) => ({ courseId, letter }))),
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Projection failed'),
  });

  if (isLoading)
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[1, 2, 3].map((i) => <Skeleton key={i} className="h-28" />)}
      </div>
    );
  if (!data) return <EmptyState title="Could not load grades" />;

  const ungradedCourses = (courses.data?.courses ?? []).filter(
    (c) => !data.courses.some((g) => g.courseCode === c.code),
  );

  return (
    <div>
      <PageHeader
        title="Grades & CGPA"
        subtitle="Your transcript, semester GPA trend and what-if projections."
        action={
          <Button variant="outline" onClick={() => setImportOpen(true)}>
            <Upload className="h-4 w-4" /> Import CSV
          </Button>
        }
      />

      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Cumulative CGPA" value={data.cgpa !== null ? data.cgpa.toFixed(2) : '—'} sub="4.0 scale" icon={<GraduationCap className="h-5 w-5" />} />
        <StatCard label="Credits earned" value={data.earnedCredits} icon={<TrendingUp className="h-5 w-5" />} tone="green" />
        <StatCard label="In progress" value={data.inProgressCredits} sub={`${data.inProgressCourses} course(s)`} tone="amber" />
        <StatCard label="Semesters" value={data.semesters.length} tone="purple" />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Transcript" subtitle="Grades by course" />
          <CardBody className="pt-2">
            {data.courses.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-400">No final grades posted yet.</p>
            ) : (
              <TableShell head={<tr><th className="px-3 py-2">Course</th><th className="px-3 py-2">Semester</th><th className="px-3 py-2">Credits</th><th className="px-3 py-2">Grade</th><th className="px-3 py-2">Points</th></tr>}>
                {data.courses.map((c) => (
                  <tr key={c.courseCode} className="hover:bg-slate-50">
                    <td className="px-3 py-2.5">
                      <Badge tone="blue">{c.courseCode}</Badge> <span className="text-slate-700">{c.courseTitle}</span>
                    </td>
                    <td className="px-3 py-2.5 text-slate-500">{c.semesterName}</td>
                    <td className="px-3 py-2.5">{c.credits}</td>
                    <td className="px-3 py-2.5"><Badge tone={c.points >= 3.5 ? 'green' : c.points >= 2 ? 'amber' : 'rose'}>{c.letter}</Badge></td>
                    <td className="px-3 py-2.5 text-slate-600">{c.points.toFixed(1)}</td>
                  </tr>
                ))}
              </TableShell>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="What-if calculator" subtitle="Pick hypothetical grades and project your CGPA" />
          <CardBody className="space-y-3 pt-4">
            {ungradedCourses.length === 0 ? (
              <p className="text-sm text-slate-400">All your enrolled courses already have final grades.</p>
            ) : (
              <>
                {ungradedCourses.map((c) => (
                  <div key={c.id} className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-sm text-slate-700">
                      <Badge tone="blue">{c.code}</Badge>
                      <span className="truncate">{c.title}</span>
                    </span>
                    <Select
                      className="w-20"
                      value={hypo[c.id] ?? ''}
                      onChange={(e) => {
                        const next = { ...hypo };
                        if (e.target.value) next[c.id] = e.target.value;
                        else delete next[c.id];
                        setHypo(next);
                        whatIf.reset();
                      }}
                    >
                      <option value="">—</option>
                      {['A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D+', 'D', 'F'].map((g) => (
                        <option key={g}>{g}</option>
                      ))}
                    </Select>
                  </div>
                ))}
                <Button
                  className="w-full"
                  disabled={Object.keys(hypo).length === 0}
                  loading={whatIf.isPending}
                  onClick={() => whatIf.mutate()}
                >
                  <Calculator className="h-4 w-4" /> Project CGPA
                </Button>
              </>
            )}
            {whatIf.data && (
              <div className="rounded-xl bg-gradient-to-br from-brand-600 to-brand-800 p-4 text-white">
                <p className="text-xs opacity-80">Projected CGPA</p>
                <p className="text-3xl font-bold">{whatIf.data.projectedCgpa?.toFixed(2) ?? '—'}</p>
                <p className="mt-1 text-xs opacity-80">
                  Current: {whatIf.data.currentCgpa?.toFixed(2) ?? '—'} · {whatIf.data.projectedCgpa !== null && whatIf.data.currentCgpa !== null && whatIf.data.projectedCgpa >= whatIf.data.currentCgpa ? '▲' : '▼'}{' '}
                  {whatIf.data.projectedCgpa !== null && whatIf.data.currentCgpa !== null ? Math.abs(Math.round((whatIf.data.projectedCgpa - whatIf.data.currentCgpa) * 100) / 100).toFixed(2) : ''}
                </p>
              </div>
            )}
          </CardBody>
        </Card>
      </div>

      {data.semesters.length > 0 && (
        <div className="mt-4">
          <ChartBox title="GPA trend" subtitle="Semester GPA on the 4.0 scale" height={240}>
            <TrendLine data={data.semesters.map((s) => ({ semester: s.semesterName, gpa: s.gpa }))} dataKey="gpa" name="GPA" unit="GPA" />
          </ChartBox>
        </div>
      )}

      <CsvImportModal open={importOpen} onClose={() => setImportOpen(false)} />
    </div>
  );
}
