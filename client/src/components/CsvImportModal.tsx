import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Upload, FileDown, AlertTriangle, CheckCircle2, Loader2, Trash2 } from 'lucide-react';
import { importApi } from '../api/endpoints.js';
import { useToast } from '../context/ToastContext.js';
import { Badge, Button, Modal, Textarea } from './ui.js';
import { cn } from '../lib/utils.js';
import type { CsvPreview } from '../types/index.js';

/**
 * CSV import flow: Upload/Paste → Parse → Preview (validate + errors + duplicates)
 * → choose conflict mode → Confirm → Import results.
 */
export function CsvImportModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [csv, setCsv] = useState('');
  const [preview, setPreview] = useState<CsvPreview | null>(null);
  const [mode, setMode] = useState<'skip' | 'update'>('skip');
  const [result, setResult] = useState<{ created: number; gradesSet: number; skipped: number; errors: string[] } | null>(null);

  const doPreview = useMutation({
    mutationFn: () => importApi.preview(csv),
    onSuccess: (res) => setPreview(res),
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Could not parse CSV'),
  });

  const doConfirm = useMutation({
    mutationFn: () => importApi.confirm(csv, mode),
    onSuccess: (res) => {
      setResult(res);
      toast('success', `Imported ${res.created} course(s), set ${res.gradesSet} grade(s).`);
      void queryClient.invalidateQueries({ queryKey: ['grades-me'] });
      void queryClient.invalidateQueries({ queryKey: ['courses'] });
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Import failed'),
  });

  const close = () => {
    setCsv('');
    setPreview(null);
    setResult(null);
    setMode('skip');
    onClose();
  };

  return (
    <Modal open={open} onClose={close} title="Import courses & grades from CSV" wide>
      {result ? (
        <div className="space-y-4">
          <div className="flex items-center gap-2 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800">
            <CheckCircle2 className="h-5 w-5" />
            <span>
              Imported <strong>{result.created}</strong> course(s), set <strong>{result.gradesSet}</strong> grade(s), skipped <strong>{result.skipped}</strong>.
            </span>
          </div>
          {result.errors.length > 0 && (
            <div className="rounded-xl bg-amber-50 p-4 text-xs text-amber-800">
              <p className="mb-1 font-semibold">Rows not imported:</p>
              <ul className="list-disc space-y-0.5 pl-4">
                {result.errors.map((e) => <li key={e}>{e}</li>)}
              </ul>
            </div>
          )}
          <div className="flex justify-end"><Button onClick={close}>Done</Button></div>
        </div>
      ) : preview ? (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2 text-xs">
            <Badge tone="green">{preview.summary.valid} valid</Badge>
            <Badge tone="amber">{preview.summary.duplicates} duplicates</Badge>
            <Badge tone="rose">{preview.summary.errors} errors</Badge>
            <span className="text-slate-400">{preview.summary.total} row(s) parsed</span>
          </div>
          <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-2.5 py-1.5">Row</th>
                  <th className="px-2.5 py-1.5">Code</th>
                  <th className="px-2.5 py-1.5">Name</th>
                  <th className="px-2.5 py-1.5">Cr</th>
                  <th className="px-2.5 py-1.5">Grade</th>
                  <th className="px-2.5 py-1.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {preview.rows.map((r) => (
                  <tr key={r.rowNumber} className={cn(r.status === 'error' && 'bg-rose-50/60', r.status === 'duplicate' && 'bg-amber-50/50')}>
                    <td className="px-2.5 py-1.5 text-slate-400">{r.rowNumber}</td>
                    <td className="px-2.5 py-1.5 font-medium text-slate-800">{r.courseCode}</td>
                    <td className="px-2.5 py-1.5 text-slate-700">{r.courseName}</td>
                    <td className="px-2.5 py-1.5">{r.credits}</td>
                    <td className="px-2.5 py-1.5">{r.grade ?? '—'}</td>
                    <td className="px-2.5 py-1.5">
                      {r.status === 'valid' && <span className="text-emerald-600">Ready</span>}
                      {r.status === 'duplicate' && <span className="text-amber-600">Duplicate{r.grade ? ' — grade will be used' : ''}</span>}
                      {r.status === 'error' && <span className="text-rose-600">{r.errors.join('; ')}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {preview.summary.duplicates > 0 && (
            <div>
              <p className="mb-1.5 text-xs font-medium text-slate-600">Duplicate courses (same code already in your workspace):</p>
              <div className="flex gap-2 text-xs">
                <label className={cn('flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5', mode === 'skip' ? 'border-brand-400 bg-brand-50' : 'border-slate-200')}>
                  <input type="radio" checked={mode === 'skip'} onChange={() => setMode('skip')} /> Skip duplicates
                </label>
                <label className={cn('flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5', mode === 'update' ? 'border-brand-400 bg-brand-50' : 'border-slate-200')}>
                  <input type="radio" checked={mode === 'update'} onChange={() => setMode('update')} /> Update grades only
                </label>
              </div>
            </div>
          )}
          {preview.summary.errors > 0 && (
            <p className="flex items-center gap-1.5 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
              <AlertTriangle className="h-3.5 w-3.5" /> Rows with errors will NOT be imported — fix them in your CSV and re-upload.
            </p>
          )}
          <div className="flex justify-between">
            <Button variant="outline" onClick={() => setPreview(null)}>← Edit CSV</Button>
            <Button onClick={() => doConfirm.mutate()} loading={doConfirm.isPending} disabled={preview.summary.valid + preview.summary.duplicates === 0}>
              Import {preview.summary.valid + (mode === 'update' ? preview.summary.duplicates : 0)} row(s)
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="text-sm text-slate-600">
            <p className="font-medium text-slate-800">1. Upload or paste your CSV</p>
            <p className="mt-0.5 text-xs text-slate-500">
              Required columns: <code className="rounded bg-slate-100 px-1">course_code, course_name, credits</code>, optional{' '}
              <code className="rounded bg-slate-100 px-1">grade</code> (A, A-, B+, … F). Grades are self-reported estimates — clearly
              labeled in your transcript view.
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
              <Upload className="h-4 w-4" /> Choose CSV file
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) setCsv(await f.text());
                e.target.value = '';
              }}
            />
            <a href={importApi.templateUrl} target="_blank" rel="noreferrer">
              <Button variant="ghost" size="sm"><FileDown className="h-4 w-4" /> Download template</Button>
            </a>
          </div>
          <div className="relative">
            <Textarea
              rows={8}
              value={csv}
              onChange={(e) => setCsv(e.target.value)}
              placeholder={'course_code,course_name,credits,grade\nCSE301,Automata and Computability,3,A-\nCSE313,Compiler Design,3,B+'}
              className="font-mono text-xs"
            />
            {csv && (
              <button
                onClick={() => setCsv('')}
                className="absolute right-2 top-2 rounded p-1 text-slate-400 hover:bg-slate-100"
                title="Clear"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={close}>Cancel</Button>
            <Button onClick={() => doPreview.mutate()} loading={doPreview.isPending} disabled={csv.trim().length < 10}>
              {doPreview.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Preview & validate
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
