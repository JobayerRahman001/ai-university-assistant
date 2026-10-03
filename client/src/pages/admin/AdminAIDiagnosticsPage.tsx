import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Sparkles, PlugZap, CheckCircle2, XCircle, Loader2, Database, Clock } from 'lucide-react';
import { aiAdminApi } from '../../api/endpoints.js';
import { Badge, Button, Card, CardBody, CardHeader, PageHeader } from '../../components/ui.js';

interface TestResult {
  ok: boolean;
  reason?: string;
  chatOk?: boolean;
  embeddingOk?: boolean;
  embeddingProvider?: string;
  latencyMs?: number;
  error?: string;
  testedAt: string;
}

export default function AdminAIDiagnosticsPage() {
  const diag = useQuery({ queryKey: ['ai-diagnostics'], queryFn: () => aiAdminApi.diagnostics() });
  const [test, setTest] = useState<TestResult | null>(null);
  const [testing, setTesting] = useState(false);

  const runTest = async () => {
    setTesting(true);
    try {
      setTest(await aiAdminApi.testConnection());
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader title="AI Diagnostics" subtitle="Provider status and connection health. The API key is never displayed." />

      <Card>
        <CardHeader
          title="AI Provider"
          action={
            diag.data?.llmConfigured
              ? <Badge tone="green">Configured</Badge>
              : <Badge tone="amber">Not configured</Badge>
          }
        />
        <CardBody className="space-y-3 pt-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <InfoRow label="Status" value={diag.data?.llmConfigured ? 'Connected (configured)' : 'Not configured'} ok={diag.data?.llmConfigured} icon={<PlugZap className="h-4 w-4" />} />
            <InfoRow label="API endpoint" value={diag.data?.baseUrlHost ?? '—'} icon={<Sparkles className="h-4 w-4" />} />
            <InfoRow label="Chat model" value={diag.data?.chatModel ?? '—'} icon={<Sparkles className="h-4 w-4" />} />
            <InfoRow label="Embedding model" value={diag.data?.embeddingModel ?? '—'} icon={<Database className="h-4 w-4" />} />
          </div>
          {!diag.data?.llmConfigured && (
            <div className="rounded-lg bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-800">
              <p className="font-semibold">To enable generated AI answers:</p>
              <p className="mt-1 font-mono text-[11px]">Set AI_API_KEY (and optionally AI_BASE_URL, AI_MODEL, EMBEDDING_MODEL) in the server's .env file, then restart the API. Any OpenAI-compatible provider works.</p>
              <p className="mt-1">Until then the platform runs in offline mode: retrieval uses built-in embeddings, and the assistant answers honestly from your own data and materials.</p>
            </div>
          )}
          <div className="pt-1">
            <Button onClick={() => void runTest()} loading={testing} disabled={!diag.data?.llmConfigured}>
              {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <PlugZap className="h-4 w-4" />} Run AI Connection Test
            </Button>
            <p className="mt-1.5 text-xs text-slate-400">Sends a 1-token completion and a test embedding — results cached for 5 minutes.</p>
          </div>
          {test && <TestResultCard result={test} />}
        </CardBody>
      </Card>
    </div>
  );
}

function TestResultCard({ result }: { result: TestResult }) {
  return (
    <div className={`rounded-xl p-4 text-sm ${result.ok ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-900'}`}>
      <div className="flex items-center gap-2 font-semibold">
        {result.ok ? <CheckCircle2 className="h-5 w-5 text-emerald-600" /> : <XCircle className="h-5 w-5 text-rose-600" />}
        {result.ok ? 'Connection successful' : result.reason === 'not_configured' ? 'AI provider not configured' : 'Connection failed'}
      </div>
      {result.ok && (
        <div className="mt-2 flex flex-wrap gap-2 text-xs">
          <span className="inline-flex items-center gap-1 rounded bg-white/70 px-2 py-1">
            <Clock className="h-3 w-3" /> {result.latencyMs} ms
          </span>
          <span className="rounded bg-white/70 px-2 py-1">chat: {result.chatOk ? 'OK' : 'failed'}</span>
          <span className="rounded bg-white/70 px-2 py-1">embeddings: {result.embeddingOk ? 'OK' : 'failed'} ({result.embeddingProvider})</span>
          <span className="rounded bg-white/70 px-2 py-1">tested {new Date(result.testedAt).toLocaleTimeString()}</span>
        </div>
      )}
      {!result.ok && result.error && <p className="mt-2 text-xs">{result.error}</p>}
      {!result.ok && result.reason === 'not_configured' && (
        <p className="mt-2 text-xs">Set AI_API_KEY in the server environment and restart the API.</p>
      )}
    </div>
  );
}

function InfoRow({ label, value, ok, icon }: { label: string; value: string; ok?: boolean; icon: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 rounded-lg bg-slate-50 px-3.5 py-2.5">
      <span className="text-slate-400">{icon}</span>
      <div className="min-w-0">
        <p className="text-[11px] uppercase tracking-wide text-slate-400">{label}</p>
        <p className={`truncate text-sm font-medium ${ok === true ? 'text-emerald-700' : ok === false ? 'text-amber-700' : 'text-slate-800'}`}>{value}</p>
      </div>
    </div>
  );
}
