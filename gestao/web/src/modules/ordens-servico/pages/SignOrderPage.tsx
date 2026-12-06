import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import axios from 'axios';
import { PenLine, AlertTriangle, LogIn, ShieldCheck } from 'lucide-react';
import { Logo } from '../../../components/Logo';
import { Alert, Spinner } from '../../../components/ui';
import { PublicOrderSummary, PublicStatusBox, resolvePublicStatus } from '../../../components/PublicOrderSummary';
import { API_BASE_URL } from '../../../lib/apiBase';
import { getErrorMessage } from '../../../lib/utils';
import type { PublicAcceptanceData } from '../../../types';

export function SignOrderPage() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<PublicAcceptanceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [signing, setSigning] = useState(false);
  const [signed, setSigned] = useState(false);

  useEffect(() => {
    axios.get(`${API_BASE_URL}/acceptance/public/${token}`)
      .then((res) => setData(res.data))
      .catch((err) => setLoadError(getErrorMessage(err, 'Link inválido ou expirado')))
      .finally(() => setLoading(false));
  }, [token]);

  const handleSign = async (e: React.FormEvent) => {
    e.preventDefault();
    setSigning(true);
    setError('');
    try {
      await axios.post(`${API_BASE_URL}/acceptance/public/${token}/sign-with-login`, { email: email.trim(), password });
      setSigned(true);
    } catch (err) {
      setError(getErrorMessage(err, 'Erro ao assinar'));
    } finally {
      setSigning(false);
    }
  };

  if (loading) {
    return <div className="flex min-h-[100dvh] items-center justify-center bg-brand-800"><Spinner className="border-white/30 border-t-white" /></div>;
  }

  if (!data) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-gradient-to-b from-brand-700 to-brand-900 p-4">
        <div className="card max-w-md text-center">
          <AlertTriangle className="mx-auto h-12 w-12 text-amber-500" />
          <h2 className="mt-4 text-lg font-bold">Link indisponível</h2>
          <p className="mt-2 text-sm text-slate-500">{loadError}</p>
        </div>
      </div>
    );
  }

  const status = signed ? 'accepted' : resolvePublicStatus(data);

  return (
    <div className="min-h-[100dvh] bg-gradient-to-b from-brand-700 via-brand-800 to-brand-900 pb-safe">
      <div className="mx-auto max-w-lg px-4 py-6 sm:py-10">
        <div className="mb-6 flex flex-col items-center gap-3">
          <Logo size="lg" />
          <div className="text-center">
            <h1 className="text-lg font-bold text-white">Assinatura digital</h1>
            <p className="text-xs text-brand-200">Confirme com seu usuário e senha</p>
          </div>
        </div>

        <div className="card shadow-lift">
          <PublicOrderSummary data={data} />

          {status ? (
            <PublicStatusBox status={status} />
          ) : (
            <form onSubmit={handleSign} className="mt-6 space-y-4 border-t border-slate-100 pt-5">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-700">
                <LogIn className="h-4 w-4" /> Entre para assinar
              </div>
              {error && <Alert onClose={() => setError('')}>{error}</Alert>}
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium">E-mail</span>
                <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="input-field" required placeholder="seu@email.com" />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium">Senha</span>
                <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="input-field" required placeholder="••••••••" />
              </label>
              <button type="submit" disabled={signing} className="btn-primary w-full py-3 text-base">
                <PenLine className="h-5 w-5" />
                {signing ? 'Assinando...' : 'Assinar ordem de serviço'}
              </button>
              <p className="text-center text-xs text-slate-400">
                Sem login? Peça à empresa o link de aceite direto.
              </p>
            </form>
          )}
        </div>

        <p className="mt-6 flex items-start justify-center gap-2 text-center text-xs text-brand-300">
          <ShieldCheck className="h-4 w-4 shrink-0" />
          Ao assinar, você confirma que leu e concorda com os termos. IP e dispositivo são registrados como evidência.
        </p>
      </div>
    </div>
  );
}
