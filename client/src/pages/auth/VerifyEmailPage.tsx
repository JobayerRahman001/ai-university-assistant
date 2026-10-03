import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, XCircle, Loader2 } from 'lucide-react';
import { authApi } from '../../api/endpoints.js';
import { Button, Card } from '../../components/ui.js';

export default function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') ?? '';
  const [state, setState] = useState<'loading' | 'ok' | 'already' | 'error'>('loading');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!token) {
      setState('error');
      setMessage('No verification token found in the link.');
      return;
    }
    authApi
      .verifyEmail(token)
      .then((res) => {
        if (res.status === 'already_verified') {
          setState('already');
          setMessage(res.email);
        } else {
          setState('ok');
          setMessage(res.email);
        }
      })
      .catch((err: Error) => {
        setState('error');
        setMessage(err.message);
      });
  }, [token]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
      <Card className="w-full max-w-md p-8 text-center">
        {state === 'loading' && (
          <>
            <Loader2 className="mx-auto h-10 w-10 animate-spin text-brand-500" />
            <h1 className="mt-4 text-lg font-bold text-slate-900">Verifying your email…</h1>
          </>
        )}
        {state === 'ok' && (
          <>
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" />
            <h1 className="mt-4 text-lg font-bold text-slate-900">Email verified</h1>
            <p className="mt-1 text-sm text-slate-500">{message} is now confirmed. You're all set.</p>
            <Link to="/dashboard" className="mt-6 inline-block"><Button>Go to dashboard</Button></Link>
          </>
        )}
        {state === 'already' && (
          <>
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" />
            <h1 className="mt-4 text-lg font-bold text-slate-900">Already verified</h1>
            <p className="mt-1 text-sm text-slate-500">{message} was verified previously — nothing more to do.</p>
            <Link to="/dashboard" className="mt-6 inline-block"><Button>Go to dashboard</Button></Link>
          </>
        )}
        {state === 'error' && (
          <>
            <XCircle className="mx-auto h-12 w-12 text-rose-500" />
            <h1 className="mt-4 text-lg font-bold text-slate-900">Verification failed</h1>
            <p className="mt-1 text-sm text-slate-500">{message}</p>
            <p className="mt-1 text-xs text-slate-400">You can request a new verification email from Settings → Account.</p>
            <Link to="/dashboard" className="mt-6 inline-block"><Button variant="outline">Back to dashboard</Button></Link>
          </>
        )}
      </Card>
    </div>
  );
}
