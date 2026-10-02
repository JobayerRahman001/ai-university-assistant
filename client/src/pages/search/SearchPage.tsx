import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Search as SearchIcon } from 'lucide-react';
import { searchApi } from '../../api/endpoints.js';
import { Badge, Card, EmptyState, Input, PageHeader, Skeleton } from '../../components/ui.js';
import { formatDate } from '../../lib/utils.js';

export default function SearchPage() {
  const [q, setQ] = useState('');
  const enabled = q.trim().length >= 2;
  const { data, isLoading } = useQuery({
    queryKey: ['search-page', q],
    queryFn: () => searchApi.global(q),
    enabled,
  });

  const total = data ? data.courses.length + data.assignments.length + data.exams.length + data.documents.length + data.announcements.length : 0;

  return (
    <div>
      <PageHeader title="Search" subtitle="Find anything across your courses, assignments, exams, materials and announcements." />

      <div className="relative mb-6 max-w-xl">
        <SearchIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4.5 w-4.5 -translate-y-1/2 text-slate-400" />
        <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type at least 2 characters…" className="h-11 pl-10 text-base" />
      </div>

      {enabled && isLoading && <Skeleton className="h-40" />}
      {enabled && data && total === 0 && <EmptyState icon={<SearchIcon className="h-6 w-6" />} title={`No results for “${q}”`} />}
      {data && total > 0 && (
        <div className="space-y-5">
          {data.courses.length > 0 && (
            <Section title="Courses">
              {data.courses.map((c) => (
                <Link key={c.id} to={`/courses/${c.id}`} className="flex items-center gap-2.5 rounded-lg border border-slate-100 px-3.5 py-2.5 text-sm hover:border-brand-200 hover:bg-brand-50/40">
                  <Badge tone="blue">{c.code}</Badge>
                  <span className="font-medium text-slate-800">{c.title}</span>
                  <span className="ml-auto text-xs text-slate-400">{c.credits} credits</span>
                </Link>
              ))}
            </Section>
          )}
          {data.assignments.length > 0 && (
            <Section title="Assignments">
              {data.assignments.map((a) => (
                <Link key={a.id} to="/assignments" className="flex items-center gap-2.5 rounded-lg border border-slate-100 px-3.5 py-2.5 text-sm hover:border-brand-200 hover:bg-brand-50/40">
                  <Badge>{a.course_code}</Badge>
                  <span className="font-medium text-slate-800">{a.title}</span>
                  <span className="ml-auto text-xs text-slate-400">{a.due_at ? `due ${formatDate(a.due_at)}` : 'no deadline'}</span>
                </Link>
              ))}
            </Section>
          )}
          {data.exams.length > 0 && (
            <Section title="Exams">
              {data.exams.map((x) => (
                <Link key={x.id} to="/exams" className="flex items-center gap-2.5 rounded-lg border border-slate-100 px-3.5 py-2.5 text-sm hover:border-brand-200 hover:bg-brand-50/40">
                  <Badge tone="rose">{x.course_code}</Badge>
                  <span className="font-medium text-slate-800">{x.title}</span>
                  <span className="ml-auto text-xs text-slate-400">{formatDate(x.exam_date)}</span>
                </Link>
              ))}
            </Section>
          )}
          {data.documents.length > 0 && (
            <Section title="Materials">
              {data.documents.map((d) => (
                <Link key={d.id} to="/materials" className="flex items-center gap-2.5 rounded-lg border border-slate-100 px-3.5 py-2.5 text-sm hover:border-brand-200 hover:bg-brand-50/40">
                  <Badge tone={d.status === 'ready' ? 'green' : 'amber'}>{d.status}</Badge>
                  <span className="font-medium text-slate-800">{d.title}</span>
                  {d.course_code && <span className="ml-auto text-xs text-slate-400">{d.course_code}</span>}
                </Link>
              ))}
            </Section>
          )}
          {data.announcements.length > 0 && (
            <Section title="Announcements">
              {data.announcements.map((a) => (
                <Link key={a.id} to="/announcements" className="flex items-center gap-2.5 rounded-lg border border-slate-100 px-3.5 py-2.5 text-sm hover:border-brand-200 hover:bg-brand-50/40">
                  {a.course_code ? <Badge>{a.course_code}</Badge> : <Badge tone="purple">Global</Badge>}
                  <span className="font-medium text-slate-800">{a.title}</span>
                  <span className="ml-auto text-xs text-slate-400">{formatDate(a.created_at)}</span>
                </Link>
              ))}
            </Section>
          )}
        </div>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card className="p-4">
      <h2 className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-slate-400">{title}</h2>
      <div className="space-y-1.5">{children}</div>
    </Card>
  );
}
