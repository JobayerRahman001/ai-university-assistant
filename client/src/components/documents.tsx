import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Upload, FileText, Trash2, RefreshCw, Download, Loader2, Search } from 'lucide-react';
import { documentsApi } from '../api/endpoints.js';
import { useToast } from '../context/ToastContext.js';
import { Badge, Button, Card, EmptyState, Input } from './ui.js';
import { cn, formatBytes, formatDateTime } from '../lib/utils.js';
import type { DocumentItem } from '../types/index.js';

export function StatusBadge({ status }: { status: string }) {
  if (status === 'ready') return <Badge tone="green">Ready</Badge>;
  if (status === 'processing') return <Badge tone="amber"><Loader2 className="h-3 w-3 animate-spin" /> Processing</Badge>;
  if (status === 'failed') return <Badge tone="rose">Failed</Badge>;
  return <Badge>{status}</Badge>;
}

export function UploadZone({ courseId, onUploaded }: { courseId?: string | null; onUploaded?: () => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);

  const upload = useMutation({
    mutationFn: async (file: File) => {
      const fd = new FormData();
      if (courseId) fd.append('courseId', courseId);
      fd.append('file', file);
      return documentsApi.upload(fd);
    },
    onSuccess: () => {
      toast('success', 'Upload started — processing runs in the background.');
      void queryClient.invalidateQueries({ queryKey: ['documents'] });
      onUploaded?.();
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Document upload failed. Please try again.'),
  });

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    void Promise.all(Array.from(files).map((f) => upload.mutateAsync(f).catch(() => undefined))).finally(() => setUploading(false));
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        handleFiles(e.dataTransfer.files);
      }}
      onClick={() => inputRef.current?.click()}
      className={cn(
        'flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-8 text-center transition',
        dragging ? 'border-brand-400 bg-brand-50/60' : 'border-slate-300 bg-slate-50/60 hover:border-brand-300 hover:bg-brand-50/30',
      )}
    >
      <input
        ref={inputRef}
        type="file"
        multiple
        accept=".pdf,.docx,.pptx,.txt,.md"
        className="hidden"
        onChange={(e) => {
          handleFiles(e.target.files);
          e.target.value = '';
        }}
      />
      {uploading ? (
        <>
          <Loader2 className="mb-2 h-6 w-6 animate-spin text-brand-500" />
          <p className="text-sm font-medium text-slate-700">Uploading…</p>
        </>
      ) : (
        <>
          <Upload className="mb-2 h-6 w-6 text-slate-400" />
          <p className="text-sm font-medium text-slate-700">Drop files here or click to upload</p>
          <p className="mt-1 text-xs text-slate-400">PDF, DOCX, PPTX, TXT — up to 25 MB. Text is extracted, chunked and indexed for the AI.</p>
        </>
      )}
    </div>
  );
}

export function DocumentsPanel({
  courseId,
  canUpload = true,
  fixedCourse = false,
}: {
  courseId?: string;
  canUpload?: boolean;
  fixedCourse?: boolean;
}) {
  const [q, setQ] = useState('');
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['documents', { courseId, q }],
    queryFn: () => documentsApi.list({ ...(courseId ? { courseId } : {}), ...(q ? { q } : {}) }),
    refetchInterval: (query) => {
      const docs = query.state.data?.documents;
      return docs?.some((d) => d.status === 'processing') ? 2000 : false;
    },
  });

  const removeDoc = useMutation({
    mutationFn: (id: string) => documentsApi.remove(id),
    onSuccess: () => {
      toast('success', 'Document deleted');
      void queryClient.invalidateQueries({ queryKey: ['documents'] });
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Delete failed'),
  });

  const reprocess = useMutation({
    mutationFn: (id: string) => documentsApi.reprocess(id),
    onSuccess: () => {
      toast('success', 'Reprocessing started');
      void queryClient.invalidateQueries({ queryKey: ['documents'] });
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Reprocess failed'),
  });

  const download = (doc: DocumentItem) => {
    const a = window.document.createElement('a');
    a.href = `/api/documents/${doc.id}/download`;
    a.click();
  };

  return (
    <div className="space-y-4">
      {canUpload && <UploadZone courseId={fixedCourse ? courseId : undefined} />}

      {!fixedCourse && (
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search materials by title…" className="pl-9" />
        </div>
      )}

      {isLoading ? (
        <div className="space-y-2">
          {['1', '2', '3'].map((k) => (
            <div key={k} className="h-16 animate-pulse rounded-lg bg-slate-100" />
          ))}
        </div>
      ) : isError ? (
        <EmptyState title="Could not load materials" message={error instanceof Error ? error.message : undefined} />
      ) : (data?.documents ?? []).length === 0 ? (
        <EmptyState icon={<FileText className="h-6 w-6" />} title="No materials yet" message={canUpload ? 'Upload lecture notes, slides or handouts to make them searchable by the AI assistant.' : 'The instructor has not uploaded materials for this course yet.'} />
      ) : (
        <div className="space-y-2">
          {data!.documents.map((doc) => (
            <Card key={doc.id} className="flex items-center gap-3 px-4 py-3">
              <div className="rounded-lg bg-slate-100 p-2 text-slate-500">
                <FileText className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="truncate text-sm font-medium text-slate-800">{doc.title}</p>
                  <StatusBadge status={doc.status} />
                  {doc.course_code && !fixedCourse && <Badge tone="blue">{doc.course_code}</Badge>}
                </div>
                <p className="mt-0.5 truncate text-xs text-slate-400">
                  {doc.original_filename} · {formatBytes(doc.size_bytes)} · {doc.doc_type.toUpperCase()} · {formatDateTime(doc.created_at)}
                  {doc.status === 'ready' && ` · ${doc.chunk_count} chunks indexed`}
                  {doc.status === 'failed' && doc.error && ` — ${doc.error}`}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Button variant="ghost" size="icon" title="Download" onClick={() => download(doc)}>
                  <Download className="h-4 w-4" />
                </Button>
                {doc.status === 'failed' && (
                  <Button variant="ghost" size="icon" title="Reprocess" onClick={() => reprocess.mutate(doc.id)}>
                    <RefreshCw className="h-4 w-4" />
                  </Button>
                )}
                <Button variant="ghost" size="icon" title="Delete" onClick={() => removeDoc.mutate(doc.id)}>
                  <Trash2 className="h-4 w-4 text-rose-500" />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
