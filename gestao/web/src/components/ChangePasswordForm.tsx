import { useState, type FormEvent } from 'react';
import { api as platform } from '../modules/estoque/api';
import { Alert, Field } from './ui';

/** Troca de senha da conta da equipe (login único, API da plataforma). */
export function ChangePasswordForm({ onDone, submitLabel = 'Salvar nova senha' }: { onDone: () => void; submitLabel?: string }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const mismatch = again.length > 0 && next !== again;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (next !== again) return;
    setBusy(true);
    setError('');
    try {
      await platform.post('/api/auth/change-password', { currentPassword: current, newPassword: next });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível trocar a senha');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      {error && <Alert type="error">{error}</Alert>}
      <Field label="Senha atual">
        <input type="password" className="input-field" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
      </Field>
      <Field label="Nova senha" hint="Mínimo de 10 caracteres, com letras e números">
        <input type="password" className="input-field" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required />
      </Field>
      <Field label="Repita a nova senha" hint={mismatch ? 'As senhas não conferem' : undefined}>
        <input type="password" className="input-field" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} required />
      </Field>
      <button className="btn-primary w-full" disabled={busy || !current || !next || mismatch}>
        {busy ? 'Salvando...' : submitLabel}
      </button>
    </form>
  );
}
