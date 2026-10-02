import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { coursesApi } from '../../api/endpoints.js';
import { DocumentsPanel } from '../../components/documents.js';
import { PageHeader, Select } from '../../components/ui.js';
import { useAuth } from '../../context/AuthContext.js';

export default function MaterialsPage() {
  const { user } = useAuth();
  const [courseId, setCourseId] = useState('');
  const courses = useQuery({
    queryKey: ['courses', 'materials'],
    queryFn: () => coursesApi.list({ scope: user?.role === 'student' ? 'enrolled' : user?.role === 'instructor' ? 'teaching' : 'all' }),
  });

  return (
    <div>
      <PageHeader
        title="Study Materials"
        subtitle="Upload documents once — the AI assistant indexes them and cites them in answers."
        action={
          <Select value={courseId} onChange={(e) => setCourseId(e.target.value)} className="w-56">
            <option value="">All courses</option>
            {(courses.data?.courses ?? []).map((c) => (
              <option key={c.id} value={c.id}>{c.code} — {c.title}</option>
            ))}
          </Select>
        }
      />
      <DocumentsPanel courseId={courseId || undefined} canUpload />
    </div>
  );
}
