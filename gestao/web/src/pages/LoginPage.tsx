import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Logo } from '../components/Logo';
import { Alert, Spinner } from '../components/ui';
import { ChangePasswordForm } from '../components/ChangePasswordForm';
import { BRAND_LOGIN_FOOTER } from '../lib/brand';
import { getErrorMessage } from '../lib/utils';

const MODULES = [
  { n: '01', title: 'Estoque', text: 'Produtos, materiais, entradas, saídas, inventário e saldos por local.' },
  { n: '02', title: 'Ordens de serviço', text: 'Costura terceirizada com aceite digital, entregas, conferência e pagamento.' },
  { n: '03', title: 'Comercial', text: 'Pedidos de venda, clientes e orçamentos recebidos pelo site.' },
];

// Contas de demonstração do seed: aparecem só no ambiente de desenvolvimento
const DEMO = import.meta.env.DEV
  ? [
      { label: 'Costureira (OS)', email: 'maria@costura.com', password: 'costura123' },
      { label: 'Administrador (OS)', email: 'admin@oficio.com', password: 'admin123' },
    ]
  : [];

export function LoginPage() {
  const { login, logout, refresh, me, user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const from = (location.state as { from?: string } | null)?.from || '/';

  if (authLoading) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-[#F4F5F8]">
        <Spinner />
      </div>
    );
  }

  const mustChange = !!me?.mustChangePassword;
  if (!mustChange && (me || user)) return <Navigate to={from} replace />;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await login(email.trim(), password);
      navigate(from, { replace: true });
    } catch (err) {
      setError(getErrorMessage(err, 'Erro ao fazer login'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-[100dvh] bg-white">
      <aside className="relative hidden w-[46%] max-w-[640px] flex-col justify-between bg-ink-900 px-12 py-12 text-white lg:flex xl:px-16">
        <div className="flex items-center gap-3">
          <Logo size="sm" />
          <div className="leading-tight">
            <p className="text-sm font-semibold">Alliança Safety</p>
            <p className="text-xs text-ink-300">Sistema de Gestão</p>
          </div>
        </div>

        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-signal">Área restrita</p>
          <h1 className="mt-4 max-w-md font-display text-[2.4rem] font-semibold leading-[1.08] tracking-[-0.02em]">
            Estoque e produção no mesmo lugar.
          </h1>
          <ol className="mt-12 divide-y divide-white/10 border-y border-white/10">
            {MODULES.map((m) => (
              <li key={m.n} className="grid grid-cols-[48px_1fr] gap-2 py-5">
                <span className="font-display text-sm font-semibold text-ink-300">{m.n}</span>
                <div>
                  <p className="font-semibold">{m.title}</p>
                  <p className="mt-1 text-sm leading-relaxed text-ink-200">{m.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>

        <p className="text-xs text-ink-400">{BRAND_LOGIN_FOOTER}</p>
      </aside>

      <main className="flex flex-1 items-center justify-center px-5 py-10 sm:px-10">
        <div className="w-full max-w-[380px]">
          <div className="mb-10 flex items-center gap-3 lg:hidden">
            <Logo size="sm" />
            <div className="leading-tight">
              <p className="text-sm font-semibold text-slate-900">Alliança Safety</p>
              <p className="text-xs text-slate-500">Sistema de Gestão</p>
            </div>
          </div>

          {mustChange ? (
            <>
              <h2 className="font-display text-2xl font-semibold tracking-tight text-slate-900">Crie sua senha</h2>
              <p className="mb-7 mt-1.5 text-sm text-slate-500">Por segurança, troque a senha temporária antes de continuar.</p>
              <ChangePasswordForm
                submitLabel="Salvar e entrar"
                onDone={async () => {
                  await refresh();
                  navigate(from, { replace: true });
                }}
              />
              <button onClick={() => logout()} className="mt-4 w-full text-center text-sm font-medium text-slate-500 hover:text-slate-800">
                Sair
              </button>
            </>
          ) : (
            <>
              <h2 className="font-display text-2xl font-semibold tracking-tight text-slate-900">Entrar</h2>
              <p className="mb-7 mt-1.5 text-sm text-slate-500">Use o e-mail e a senha do seu acesso.</p>

              {error && (
                <Alert type="error" className="mb-5">
                  {error}
                </Alert>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-slate-700">E-mail</label>
                  <input
                    id="email"
                    type="email"
                    className="input-field"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="username"
                    autoFocus
                    required
                  />
                </div>
                <div>
                  <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-slate-700">Senha</label>
                  <div className="relative">
                    <input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      className="input-field pr-11"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete="current-password"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-slate-400 hover:text-slate-600"
                      aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
                <button type="submit" disabled={loading || !email || !password} className="btn-primary w-full">
                  {loading ? 'Entrando...' : 'Entrar'}
                </button>
              </form>

              <p className="mt-6 text-xs leading-relaxed text-slate-500">
                Esqueceu a senha? Peça ao administrador para redefinir o seu acesso.
              </p>

              {DEMO.length > 0 && (
                <div className="mt-8 rounded-md border border-dashed border-slate-300 p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Desenvolvimento: contas do seed</p>
                  <div className="mt-2 space-y-1.5">
                    {DEMO.map((acc) => (
                      <button
                        key={acc.email}
                        type="button"
                        onClick={() => { setEmail(acc.email); setPassword(acc.password); }}
                        className="block w-full text-left text-xs text-slate-600 hover:text-slate-900"
                      >
                        <b>{acc.label}:</b> {acc.email}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}
