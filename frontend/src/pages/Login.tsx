import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useSession } from '../hooks/useSession';
import { startGoogleSignIn } from '../services/authClient';

const LoginPage: React.FC = () => {
  const location = useLocation();
  const { data, authenticated, isPending, error } = useSession();
  const [submitError, setSubmitError] = React.useState('');
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  const redirectTarget = (location.state as { from?: { pathname?: string; search?: string; hash?: string } } | null)?.from;
  const nextPath = redirectTarget
    ? `${redirectTarget.pathname || ''}${redirectTarget.search || ''}${redirectTarget.hash || ''}` || '/notifications/preferences'
    : '/notifications/preferences';

  if (!isPending && authenticated) {
    return <Navigate to={nextPath} replace />;
  }

  async function handleGoogleLogin() {
    setSubmitError('');
    setIsSubmitting(true);

    try {
      await startGoogleSignIn(`${window.location.origin}${nextPath}`);
    } catch (nextError) {
      setSubmitError(nextError instanceof Error ? nextError.message : 'Falha ao iniciar login Google');
      setIsSubmitting(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-[70vh] max-w-3xl items-center px-6 py-10">
      <div className="w-full rounded-[28px] border border-slate-800 bg-[radial-gradient(circle_at_top,_rgba(59,130,246,0.18),_transparent_45%),linear-gradient(180deg,_rgba(15,23,42,0.98),_rgba(2,6,23,0.98))] p-8 text-white shadow-2xl shadow-slate-950/30">
        <div className="mb-8">
          <p className="text-xs font-semibold uppercase tracking-[0.3em] text-blue-300">WhatsApp Notifications</p>
          <h1 className="mt-3 text-3xl font-semibold text-white">Login mínimo para preferências e sandbox</h1>
          <p className="mt-3 max-w-2xl text-sm text-slate-300">
            O frontend usa Better Auth com Google no backend híbrido do mediasoup-server e protege apenas as páginas do fluxo de notificações.
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-[1.1fr,0.9fr]">
          <section className="rounded-2xl border border-slate-800 bg-slate-950/70 p-5">
            <h2 className="text-lg font-medium">Entrar</h2>
            <p className="mt-2 text-sm text-slate-400">
              Use uma conta Google local autorizada no OAuth. Para testar dispatch manual com roles de operador, aplique um override local de role por e-mail no backend.
            </p>

            <button
              type="button"
              onClick={handleGoogleLogin}
              disabled={isPending || isSubmitting || !data?.auth.googleConfigured}
              className="mt-6 inline-flex items-center justify-center rounded-full bg-blue-500 px-5 py-3 text-sm font-medium text-white transition hover:bg-blue-400 disabled:cursor-not-allowed disabled:bg-slate-700"
            >
              {isSubmitting ? 'Redirecionando...' : 'Entrar com Google'}
            </button>

            {!data?.auth.googleConfigured && !isPending && (
              <p className="mt-3 text-xs text-amber-300">
                Configure `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` no backend para habilitar o fluxo real.
              </p>
            )}

            {(error || submitError) && (
              <div className="mt-4 rounded-2xl border border-red-700/40 bg-red-950/40 px-4 py-3 text-sm text-red-200">
                {submitError || error}
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-slate-800 bg-slate-950/70 p-5">
            <h2 className="text-lg font-medium">O que fica protegido</h2>
            <ul className="mt-3 space-y-3 text-sm text-slate-300">
              <li>`/notifications/preferences`: preferências de WhatsApp por usuário.</li>
              <li>`/notifications/sandbox`: dispatch manual dos quatro eventos e histórico simples.</li>
              <li>`/feeds` e `/conference`: continuam públicos e inalterados.</li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
};

export default LoginPage;
