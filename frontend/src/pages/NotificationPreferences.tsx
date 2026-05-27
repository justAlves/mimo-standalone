import React, { FormEvent, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useNotificationPreferences } from '../hooks/useNotificationPreferences';
import { useSession } from '../hooks/useSession';
import { NotificationPreferences } from '../types/notifications';

type EventKey = keyof NotificationPreferences['whatsapp_events'];

function PreferencesForm({
  preferences,
  disabled,
  onChange,
  onSubmit,
}: {
  preferences: NotificationPreferences;
  disabled: boolean;
  onChange: (next: NotificationPreferences) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  function updateEventPreference(eventKey: EventKey, checked: boolean) {
    onChange({
      ...preferences,
      whatsapp_events: {
        ...preferences.whatsapp_events,
        [eventKey]: checked,
      },
    });
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5">
      <label className="flex items-center justify-between rounded-2xl border border-slate-800 bg-slate-950/60 px-4 py-3">
        <span className="text-sm text-slate-100">Ativar notificações por WhatsApp</span>
        <input
          type="checkbox"
          checked={preferences.whatsapp_enabled}
          disabled={disabled}
          onChange={(event) => onChange({
            ...preferences,
            whatsapp_enabled: event.target.checked,
          })}
        />
      </label>

      <label className="block">
        <span className="mb-2 block text-sm text-slate-300">Telefone E.164</span>
        <input
          type="tel"
          value={preferences.whatsapp_phone_e164 || ''}
          disabled={disabled}
          onChange={(event) => onChange({
            ...preferences,
            whatsapp_phone_e164: event.target.value || null,
          })}
          placeholder="+5511999997766"
          className="w-full rounded-2xl border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-blue-500"
        />
      </label>

      <div className="rounded-[24px] border border-slate-800 bg-slate-950/60 p-4">
        <p className="mb-3 text-sm font-medium text-slate-100">Eventos habilitados</p>
        <div className="grid gap-3 md:grid-cols-2">
          <label className="flex items-center justify-between text-sm text-slate-300">
            <span>Convites</span>
            <input
              type="checkbox"
              checked={preferences.whatsapp_events.meeting_invite}
              disabled={disabled}
              onChange={(event) => updateEventPreference('meeting_invite', event.target.checked)}
            />
          </label>
          <label className="flex items-center justify-between text-sm text-slate-300">
            <span>Lembretes</span>
            <input
              type="checkbox"
              checked={preferences.whatsapp_events.meeting_reminder}
              disabled={disabled}
              onChange={(event) => updateEventPreference('meeting_reminder', event.target.checked)}
            />
          </label>
          <label className="flex items-center justify-between text-sm text-slate-300">
            <span>Início da reunião</span>
            <input
              type="checkbox"
              checked={preferences.whatsapp_events.meeting_starting}
              disabled={disabled}
              onChange={(event) => updateEventPreference('meeting_starting', event.target.checked)}
            />
          </label>
          <label className="flex items-center justify-between text-sm text-slate-300">
            <span>Cancelamentos</span>
            <input
              type="checkbox"
              checked={preferences.whatsapp_events.meeting_cancelled}
              disabled={disabled}
              onChange={(event) => updateEventPreference('meeting_cancelled', event.target.checked)}
            />
          </label>
        </div>
      </div>

      <div className="flex items-center justify-between text-xs text-slate-500">
        <span>Telefone verificado: {preferences.whatsapp_phone_verified ? 'sim' : 'não'}</span>
        <span>Atualizado em: {preferences.updated_at || 'nunca'}</span>
      </div>

      <button
        type="submit"
        disabled={disabled}
        className="rounded-full bg-blue-500 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-400 disabled:cursor-not-allowed disabled:bg-slate-700"
      >
        {disabled ? 'Salvando...' : 'Salvar preferências'}
      </button>
    </form>
  );
}

const NotificationPreferencesPage: React.FC = () => {
  const { data: session, authenticated, isPending, error: sessionError } = useSession();
  const [selectedUid, setSelectedUid] = useState('');
  const [editingUid, setEditingUid] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState('');
  const isSuperuser = session?.user?.role === 'superuser';
  const preferencesState = useNotificationPreferences({
    uid: editingUid,
    enabled: authenticated,
  });

  useEffect(() => {
    if (!isSuperuser) {
      setEditingUid(null);
    }
  }, [isSuperuser]);
  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatusMessage('');

    try {
      await preferencesState.savePreferences(preferencesState.preferences);
      setStatusMessage(editingUid ? `Preferências de ${editingUid} salvas.` : 'Preferências salvas.');
    } catch {
      return;
    }
  }

  function handleLoadTarget() {
    const nextUid = selectedUid.trim();
    if (!nextUid) {
      return;
    }

    setStatusMessage('');
    setEditingUid(nextUid);
  }

  function handleBackToSelf() {
    setStatusMessage('');
    setSelectedUid('');
    setEditingUid(null);
  }

  return (
    <div className="p-6 text-white">
      <div className="mb-8 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.3em] text-blue-300">Fase 5</p>
          <h1 className="mt-2 text-3xl font-semibold">Preferências de WhatsApp</h1>
          <p className="mt-2 max-w-3xl text-sm text-slate-400">
            UX mínima para sessão Better Auth, preferências locais do contrato e navegação protegida no frontend.
          </p>
        </div>
        <Link
          to="/notifications/sandbox"
          className="rounded-full border border-slate-700 px-4 py-2 text-sm text-slate-200 transition hover:border-amber-500 hover:text-white"
        >
          Abrir sandbox manual
        </Link>
      </div>

      <div className="grid gap-6 xl:grid-cols-[0.9fr,1.1fr]">
        <section className="rounded-[28px] border border-slate-800 bg-slate-900 p-6">
          <h2 className="text-lg font-medium">Sessão atual</h2>
          {isPending ? (
            <p className="mt-4 text-sm text-slate-400">Carregando sessão...</p>
          ) : (
            <div className="mt-4 space-y-4">
              {sessionError && (
                <div className="rounded-2xl border border-red-700/40 bg-red-950/40 px-4 py-3 text-sm text-red-200">
                  {sessionError}
                </div>
              )}

              {authenticated && session?.user ? (
                <>
                  <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4 text-sm text-slate-300">
                    <p><span className="text-slate-500">Nome:</span> {session.user.name}</p>
                    <p><span className="text-slate-500">Email:</span> {session.user.email}</p>
                    <p><span className="text-slate-500">UID:</span> {session.user.uid}</p>
                    <p><span className="text-slate-500">Role:</span> {session.user.role}</p>
                  </div>

                  {isSuperuser && (
                    <div className="rounded-2xl border border-amber-700/40 bg-amber-950/20 p-4">
                      <p className="mb-3 text-sm font-medium text-amber-200">Modo superuser</p>
                      <div className="flex flex-col gap-3 md:flex-row">
                        <input
                          type="text"
                          value={selectedUid}
                          onChange={(event) => setSelectedUid(event.target.value)}
                          placeholder="usr_surgeon_1"
                          className="flex-1 rounded-full border border-amber-900/50 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-amber-500"
                        />
                        <button
                          type="button"
                          onClick={handleLoadTarget}
                          className="rounded-full bg-amber-500 px-4 py-2 text-sm font-medium text-slate-950 transition hover:bg-amber-400"
                        >
                          Carregar UID
                        </button>
                      </div>
                      {editingUid && (
                        <button
                          type="button"
                          onClick={handleBackToSelf}
                          className="mt-3 text-xs text-amber-200 underline underline-offset-4"
                        >
                          Voltar para minhas preferências
                        </button>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <p className="text-sm text-slate-400">As rotas de notificações exigem autenticação.</p>
              )}
            </div>
          )}
        </section>

        <section className="rounded-[28px] border border-slate-800 bg-slate-900 p-6">
          <div className="mb-4">
            <h2 className="text-lg font-medium">
              {editingUid ? `Preferências de ${editingUid}` : 'Minhas preferências'}
            </h2>
            <p className="mt-2 text-sm text-slate-400">
              Defaults do contrato: WhatsApp desligado, telefone não verificado e todos os eventos ligados.
            </p>
          </div>

          {preferencesState.error && (
            <div className="mb-4 rounded-2xl border border-red-700/40 bg-red-950/40 px-4 py-3 text-sm text-red-200">
              {preferencesState.error}
            </div>
          )}

          {statusMessage && (
            <div className="mb-4 rounded-2xl border border-green-700/40 bg-green-950/40 px-4 py-3 text-sm text-green-200">
              {statusMessage}
            </div>
          )}

          {preferencesState.isLoading ? (
            <p className="text-sm text-slate-400">Carregando preferências...</p>
          ) : (
            <PreferencesForm
              preferences={preferencesState.preferences}
              disabled={preferencesState.isSaving}
              onChange={preferencesState.setPreferences}
              onSubmit={handleSubmit}
            />
          )}
        </section>
      </div>
    </div>
  );
};

export default NotificationPreferencesPage;
