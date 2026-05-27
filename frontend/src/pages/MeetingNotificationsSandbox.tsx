import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSession } from '../hooks/useSession';
import { dispatchMeetingNotification, listMeetingNotifications } from '../services/notificationApi';
import {
  NotificationDispatchResponse,
  NotificationEventPath,
  NotificationEventType,
  NotificationRecord,
} from '../types/notifications';

const DEMO_MEETING = {
  id: 'mtg_abc123',
  title: 'Standalone Demo Meeting',
  status: 'SCHEDULED',
  surgeon_uid: 'usr_surgeon_1',
  proctor_uids: ['usr_proctor_1'],
  collaborator_uids: ['usr_collab_1'],
};

const EVENT_ACTIONS: Array<{
  path: NotificationEventPath;
  type: NotificationEventType;
  label: string;
  description: string;
}> = [
  {
    path: 'invite',
    type: 'meeting_invite',
    label: 'Enviar invite',
    description: 'Cirurgião, proctors e colaboradores',
  },
  {
    path: 'reminder',
    type: 'meeting_reminder',
    label: 'Enviar reminder',
    description: 'Simula lembrete agendado antes do início',
  },
  {
    path: 'starting',
    type: 'meeting_starting',
    label: 'Enviar starting',
    description: 'Somente roles autorizadas pelo contrato',
  },
  {
    path: 'cancelled',
    type: 'meeting_cancelled',
    label: 'Enviar cancelled',
    description: 'Cancelamento ou reagendamento',
  },
];

const DISPATCH_ROLES_BY_EVENT: Record<NotificationEventPath, string[]> = {
  invite: ['superuser', 'hospital', 'attendant', 'proctor'],
  reminder: ['superuser', 'hospital', 'attendant', 'proctor'],
  starting: ['superuser', 'proctor'],
  cancelled: ['superuser', 'hospital', 'attendant', 'proctor'],
};

function toRecipientArray(value: string): string[] | null {
  const items = value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  return items.length > 0 ? items : null;
}

function formatDetail(item: NotificationDispatchResponse['results'][number]) {
  return item.skip_reason || item.error_message || item.error_code || 'queued';
}

function canDispatchEvent(role: string, eventPath: NotificationEventPath) {
  return DISPATCH_ROLES_BY_EVENT[eventPath].includes(role);
}

const MeetingNotificationsSandboxPage: React.FC = () => {
  const { data: session, authenticated } = useSession();
  const [history, setHistory] = useState<NotificationRecord[]>([]);
  const [historyError, setHistoryError] = useState('');
  const [dispatchError, setDispatchError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);
  const [isDispatching, setIsDispatching] = useState(false);
  const [force, setForce] = useState(false);
  const [recipientUids, setRecipientUids] = useState('');
  const [lastDispatch, setLastDispatch] = useState<NotificationDispatchResponse | null>(null);

  const currentRole = session?.user?.role || '';
  const canDispatchAny = Object.values(DISPATCH_ROLES_BY_EVENT).some((roles) => roles.includes(currentRole));
  const resolvedRecipients = useMemo(() => toRecipientArray(recipientUids), [recipientUids]);

  const loadHistory = useCallback(async () => {
    if (!authenticated) {
      setHistory([]);
      setIsLoadingHistory(false);
      return;
    }

    setIsLoadingHistory(true);
    setHistoryError('');

    try {
      const response = await listMeetingNotifications(DEMO_MEETING.id, { limit: 20 });
      setHistory(response.items);
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : 'Falha ao carregar histórico');
    } finally {
      setIsLoadingHistory(false);
    }
  }, [authenticated]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  async function handleDispatch(eventPath: NotificationEventPath) {
    setDispatchError('');
    setStatusMessage('');
    setIsDispatching(true);

    try {
      const response = await dispatchMeetingNotification(DEMO_MEETING.id, eventPath, {
        recipient_uids: resolvedRecipients,
        force,
      });
      setLastDispatch(response);
      setStatusMessage(`Evento ${response.event_type} disparado em ${response.dispatched_at}.`);
      await loadHistory();
    } catch (error) {
      setDispatchError(error instanceof Error ? error.message : 'Falha ao disparar notificação');
    } finally {
      setIsDispatching(false);
    }
  }

  return (
    <div className="p-6 text-white">
      <div className="mb-8 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.3em] text-amber-300">Fase 5</p>
          <h1 className="mt-2 text-3xl font-semibold">Sandbox manual de notificações</h1>
          <p className="mt-2 max-w-3xl text-sm text-slate-400">
            Disparo manual dos quatro eventos do contrato contra a meeting mockada `mtg_abc123`, com resumo por destinatário e histórico simples.
          </p>
        </div>
        <Link
          to="/notifications/preferences"
          className="rounded-full border border-slate-700 px-4 py-2 text-sm text-slate-200 transition hover:border-blue-500 hover:text-white"
        >
          Voltar para preferências
        </Link>
      </div>

      <div className="grid gap-6 xl:grid-cols-[0.95fr,1.05fr]">
        <section className="space-y-6">
          <div className="rounded-[28px] border border-slate-800 bg-slate-900 p-6">
            <h2 className="text-lg font-medium">Reunião mockada</h2>
            <div className="mt-4 space-y-2 text-sm text-slate-300">
              <p><span className="text-slate-500">ID:</span> {DEMO_MEETING.id}</p>
              <p><span className="text-slate-500">Título:</span> {DEMO_MEETING.title}</p>
              <p><span className="text-slate-500">Status:</span> {DEMO_MEETING.status}</p>
              <p><span className="text-slate-500">Destinatários seed:</span> {[
                DEMO_MEETING.surgeon_uid,
                ...DEMO_MEETING.proctor_uids,
                ...DEMO_MEETING.collaborator_uids,
              ].join(', ')}</p>
            </div>
          </div>

          <div className="rounded-[28px] border border-slate-800 bg-slate-900 p-6">
            <h2 className="text-lg font-medium">Parâmetros do dispatch</h2>
            <div className="mt-4 space-y-4">
              <label className="block">
                <span className="mb-2 block text-sm text-slate-300">Subset opcional de recipient_uids</span>
                <input
                  type="text"
                  value={recipientUids}
                  onChange={(event) => setRecipientUids(event.target.value)}
                  placeholder="usr_surgeon_1,usr_proctor_1"
                  className="w-full rounded-2xl border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-amber-400"
                />
              </label>

              <label className="flex items-center justify-between rounded-2xl border border-slate-800 bg-slate-950/60 px-4 py-3">
                <span className="text-sm text-slate-100">Force</span>
                <input
                  type="checkbox"
                  checked={force}
                  onChange={(event) => setForce(event.target.checked)}
                />
              </label>

              {!canDispatchAny && (
                <div className="rounded-2xl border border-amber-700/40 bg-amber-950/20 px-4 py-3 text-sm text-amber-100">
                  O usuário atual está como `{currentRole || 'sem role'}`. Dispatch manual exige `superuser`, `hospital`, `attendant` ou `proctor`.
                  Use `ROLE_OVERRIDES_BY_EMAIL` localmente para testar o fluxo com a sua conta Google.
                </div>
              )}

              {dispatchError && (
                <div className="rounded-2xl border border-red-700/40 bg-red-950/40 px-4 py-3 text-sm text-red-200">
                  {dispatchError}
                </div>
              )}

              {statusMessage && (
                <div className="rounded-2xl border border-green-700/40 bg-green-950/40 px-4 py-3 text-sm text-green-200">
                  {statusMessage}
                </div>
              )}

              <div className="grid gap-3 md:grid-cols-2">
                {EVENT_ACTIONS.map((item) => {
                  const allowed = canDispatchEvent(currentRole, item.path);
                  return (
                    <button
                      key={item.path}
                      type="button"
                      onClick={() => handleDispatch(item.path)}
                      disabled={isDispatching || !allowed}
                      title={allowed ? item.description : `Role ${currentRole || 'sem role'} não pode disparar ${item.type}`}
                      className="rounded-[24px] border border-slate-800 bg-slate-950/70 p-4 text-left transition hover:border-amber-500 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <p className="text-sm font-medium text-white">{item.label}</p>
                      <p className="mt-2 text-xs text-slate-400">{item.description}</p>
                      {!allowed && (
                        <p className="mt-3 text-[11px] uppercase tracking-[0.2em] text-amber-300">Não permitido para {currentRole || 'sem role'}</p>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        <section className="space-y-6">
          <div className="rounded-[28px] border border-slate-800 bg-slate-900 p-6">
            <h2 className="text-lg font-medium">Resumo por destinatário</h2>
            {!lastDispatch ? (
              <p className="mt-4 text-sm text-slate-400">Dispare um evento para ver o resumo retornado pelo endpoint manual.</p>
            ) : (
              <div className="mt-4 overflow-hidden rounded-2xl border border-slate-800">
                <table className="min-w-full divide-y divide-slate-800 text-sm">
                  <thead className="bg-slate-950/80 text-left text-slate-400">
                    <tr>
                      <th className="px-4 py-3 font-medium">Destinatário</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium">Detalhe</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800 bg-slate-950/50">
                    {lastDispatch.results.map((item) => (
                      <tr key={`${item.user_id}-${item.notification_id || item.status}`}>
                        <td className="px-4 py-3">{item.user_id}</td>
                        <td className="px-4 py-3">{item.status}</td>
                        <td className="px-4 py-3 text-slate-400">{formatDetail(item)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="rounded-[28px] border border-slate-800 bg-slate-900 p-6">
            <h2 className="text-lg font-medium">Histórico simples da reunião</h2>
            {historyError && (
              <div className="mt-4 rounded-2xl border border-red-700/40 bg-red-950/40 px-4 py-3 text-sm text-red-200">
                {historyError}
              </div>
            )}

            {isLoadingHistory ? (
              <p className="mt-4 text-sm text-slate-400">Carregando histórico...</p>
            ) : history.length === 0 ? (
              <p className="mt-4 text-sm text-slate-400">Nenhum registro de notificação para esta reunião.</p>
            ) : (
              <div className="mt-4 space-y-3">
                {history.map((item) => (
                  <div key={item.id} className="rounded-2xl border border-slate-800 bg-slate-950/60 p-4 text-sm text-slate-300">
                    <div className="flex flex-col gap-1 md:flex-row md:items-center md:justify-between">
                      <p className="font-medium text-white">{item.event_type}</p>
                      <p className="text-xs text-slate-500">{item.created_at}</p>
                    </div>
                    <p className="mt-2">Destinatário: {item.recipient_uid}</p>
                    <p>Status: {item.status}</p>
                    <p>Provider message ID: {item.provider_message_id || 'pendente'}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};

export default MeetingNotificationsSandboxPage;
