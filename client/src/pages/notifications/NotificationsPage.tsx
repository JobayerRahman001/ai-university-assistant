import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, Trash2 } from 'lucide-react';
import { notificationsApi } from '../../api/endpoints.js';
import { useAuth } from '../../context/AuthContext.js';
import { Badge, Button, Card, EmptyState, PageHeader, Pagination, Skeleton } from '../../components/ui.js';
import { cn, relativeTime } from '../../lib/utils.js';

const TYPE_TONES: Record<string, 'blue' | 'green' | 'amber' | 'rose' | 'purple' | 'gray'> = {
  'assignment.new': 'blue',
  'assignment.deadline': 'amber',
  'assignment.graded': 'green',
  'exam.new': 'rose',
  'exam.reminder': 'rose',
  'attendance.low': 'rose',
  'grade.posted': 'green',
  'announcement.new': 'purple',
  'document.ready': 'green',
  'document.failed': 'rose',
};

export default function NotificationsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [unreadOnly, setUnreadOnly] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['notifications', 'page', page, unreadOnly],
    queryFn: () => notificationsApi.list(unreadOnly),
  });

  const markRead = useMutation({
    mutationFn: (id: string) => notificationsApi.markRead(id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });
  const markAll = useMutation({
    mutationFn: () => notificationsApi.markAll(),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });
  const remove = useMutation({
    mutationFn: (id: string) => notificationsApi.remove(id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  return (
    <div>
      <PageHeader
        title="Notifications"
        subtitle={user ? `Signed in as ${user.fullName}` : undefined}
        action={
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setUnreadOnly((u) => !u)}>
              {unreadOnly ? 'Show all' : 'Unread only'}
            </Button>
            <Button size="sm" onClick={() => markAll.mutate()} loading={markAll.isPending}>
              <CheckCheck className="h-4 w-4" /> Mark all read
            </Button>
          </div>
        }
      />

      {isLoading ? (
        <div className="space-y-2">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-16" />)}</div>
      ) : (data?.notifications ?? []).length === 0 ? (
        <EmptyState icon={<Bell className="h-6 w-6" />} title="No notifications" message="Deadlines, grades, low attendance and document processing updates will appear here." />
      ) : (
        <div className="space-y-2">
          {data!.notifications.map((n) => (
            <Card key={n.id} className={cn('flex items-start gap-3 p-4', !n.read_at && 'border-l-4 border-l-brand-500 bg-brand-50/30')}>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={TYPE_TONES[n.type] ?? 'gray'}>{n.type.replace(/[._]/g, ' ')}</Badge>
                  <p className="text-sm font-semibold text-slate-900">{n.title}</p>
                </div>
                {n.body && <p className="mt-0.5 text-sm text-slate-600">{n.body}</p>}
                <p className="mt-1 text-xs text-slate-400">{relativeTime(n.created_at)}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {!n.read_at && (
                  <Button variant="ghost" size="sm" onClick={() => markRead.mutate(n.id)}>
                    Mark read
                  </Button>
                )}
                {n.link && (
                  <Button variant="outline" size="sm" onClick={() => { if (!n.read_at) markRead.mutate(n.id); navigate(n.link!); }}>
                    Open
                  </Button>
                )}
                <Button variant="ghost" size="icon" onClick={() => remove.mutate(n.id)}>
                  <Trash2 className="h-4 w-4 text-slate-400" />
                </Button>
              </div>
            </Card>
          ))}
          {data?.meta && <Pagination page={data.meta.page} totalPages={data.meta.totalPages} onChange={setPage} />}
        </div>
      )}
    </div>
  );
}
