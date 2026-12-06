import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import axios from 'axios';
import { CheckCircle, XCircle, AlertTriangle, ShieldCheck } from 'lucide-react';
import { Logo } from '../../../components/Logo';
import { Alert, Spinner } from '../../../components/ui';
import { PublicOrderSummary, PublicStatusBox, resolvePublicStatus } from '../../../components/PublicOrderSummary';
import { API_BASE_URL } from '../../../lib/apiBase';
import { getErrorMessage } from '../../../lib/utils';
import type { PublicAcceptanceData } from '../../../types';

export function AcceptancePublicPage() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<PublicAcceptanceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [result, setResult] = useState<'accepted' | 'rejected' | null>(null);

  useEffect(() => {
    axios.get(`${API_BASE_URL}/acceptance/public/${token}`)
      .then((res) => setData(res.data))
      .catch((err) => setLoadError(getErrorMessage(err, 'Link inválido ou expirado')))
      .finally(() => setLoading(false));
  }, [token]);

  const handleAccept = async () => {
    setActionLoading(true);
    setError('');
    try {
      await axios.post(`${API_BASE_URL}/acceptance/public/${token}/accept`);
      setResult('accepted');
    } catch (err) {
      setError(getErrorMessage(err, 'Erro ao aceitar'));
    } finally {
      setActionLoading(false);
    }
  };

  const handleReject = async () => {
    if (rejectReason.trim().length < 3) { setError('Informe o motivo da recusa'); return; }
    setActionLoading(true);
    setError('');
    try {
      await axios.post(`${API_BASE_URL}/acceptance/public/${token}/reject`, { reason: rejectReason.trim() });
      setResult('rejected');
      setRejecting(false);
    } catch (err) {
      setError(getErrorMessage(err, 'Erro ao recusar'));
    } finally {
      setActionLoading(false);
    }
  };

  if (loading) {
    return <div className="flex min-h-[100dvh] items-center justify-center bg-brand-50"><Spinner /></div>;
  }

  if (!data) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-gradient-to-b from-brand-50 to-white p-4">
        <div className="card max-w-md text-center">
          <AlertTriangle className="mx-auto h-12 w-12 text-amber-500" />
          <h2 className="mt-4 text-lg font-bold text-slate-900">Link indisponível</h2>
          <p className="mt-2 text-sm text-slate-500">{loadError}</p>
        </div>
      </div>
    );
  }

  const status = result || resolvePublicStatus(data);

  return (
    <div className="min-h-[100dvh] bg-gradient-to-b from-brand-700 via-brand-50 to-white pb-safe">
      <div className="mx-auto max-w-2xl px-4 py-6 sm:py-10">
        <div className="mb-6 flex flex-col items-center gap-3 text-white">
          <Logo size="lg" />
          <div className="text-center">
            <h1 className="text-lg font-bold">Aceite digital</h1>
            <p className="text-xs text-brand-100">Revise os dados da ordem de serviço</p>
          </div>
        </div>

        <div className="card shadow-lift">
          <PublicOrderSummary data={data} />

          {error && <Alert className="mt-4" onClose={() => setError('')}>{error}</Alert>}

          {status ? (
            <PublicStatusBox status={status} />
          ) : !rejecting ? (
            <div className="mt-6 space-y-3 border-t border-slate-100 pt-5">
              <label className="flex items-start gap-3 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
                <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600" />
                Li e concordo com os itens, valores e prazo desta ordem de serviço.
              </label>
              <button onClick={handleAccept} disabled={actionLoading || !agreed} className="btn-primary w-full py-3 text-base">
                <CheckCircle className="h-5 w-5" />
                {actionLoading ? 'Processando...' : 'Aceitar ordem de serviço'}
              </button>
              <button onClick={() => setRejecting(true)} className="btn-secondary w-full py-3">
                <XCircle className="h-5 w-5" /> Recusar
              </button>
            </div>
          ) : (
            <div className="mt-6 space-y-3 border-t border-slate-100 pt-5">
              <label className="block text-sm font-medium text-slate-700">Motivo da recusa</label>
              <textarea
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Ex.: prazo curto, valor abaixo do combinado..."
                className="input-field"
                rows={3}
                autoFocus
              />
              <div className="flex gap-3">
                <button onClick={() => setRejecting(false)} className="btn-secondary flex-1">Voltar</button>
                <button onClick={handleReject} disabled={actionLoading || rejectReason.trim().length < 3} className="btn-danger flex-1">
                  {actionLoading ? 'Enviando...' : 'Confirmar recusa'}
                </button>
              </div>
            </div>
          )}
        </div>

        <p className="mt-6 flex items-start justify-center gap-2 text-center text-xs text-slate-400">
          <ShieldCheck className="h-4 w-4 shrink-0" />
          Ao responder, seu IP e dados do dispositivo são registrados como evidência do aceite.
        </p>
      </div>
    </div>
  );
}
