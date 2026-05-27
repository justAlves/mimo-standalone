import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { useSession } from '../hooks/useSession';
import { dispatchMeetingNotification, listMeetingNotifications } from '../services/notificationApi';
import MeetingNotificationsSandboxPage from './MeetingNotificationsSandbox';

jest.mock('../hooks/useSession', () => ({
  useSession: jest.fn(),
}));
jest.mock('../services/notificationApi', () => ({
  dispatchMeetingNotification: jest.fn(),
  listMeetingNotifications: jest.fn(),
}));

const mockedUseSession = useSession as jest.MockedFunction<typeof useSession>;
const mockedDispatchMeetingNotification = dispatchMeetingNotification as jest.MockedFunction<typeof dispatchMeetingNotification>;
const mockedListMeetingNotifications = listMeetingNotifications as jest.MockedFunction<typeof listMeetingNotifications>;

function renderPage() {
  return render(
    <MemoryRouter>
      <MeetingNotificationsSandboxPage />
    </MemoryRouter>
  );
}

describe('MeetingNotificationsSandboxPage', () => {
  beforeEach(() => {
    mockedUseSession.mockReturnValue({
      data: {
        authenticated: true,
        session: {
          id: 'sess_1',
          expiresAt: null,
        },
        user: {
          uid: 'usr_super_1',
          email: 'superuser@mimo.local',
          name: 'Super User',
          role: 'superuser',
        },
        auth: {
          googleConfigured: true,
        },
      },
      authenticated: true,
      isPending: false,
      error: '',
      refetch: jest.fn(),
    });

    mockedListMeetingNotifications.mockResolvedValue({
      items: [
        {
          id: 'ntf_1',
          channel: 'whatsapp',
          event_type: 'meeting_reminder',
          meeting_id: 'mtg_abc123',
          recipient_uid: 'usr_surgeon_1',
          recipient_phone_e164: '+551****0003',
          idempotency_key: 'idem-1',
          status: 'queued',
          triggered_by: 'manual',
          triggered_by_uid: 'usr_super_1',
          provider_message_id: 'wamid-1',
          provider_error_code: null,
          provider_error_message: null,
          created_at: '2026-05-26T12:34:56.000Z',
          sent_at: null,
          delivered_at: null,
          read_at: null,
          failed_at: null,
        },
      ],
      next_cursor: null,
    });
  });

  afterEach(() => {
    jest.resetAllMocks();
  });

  it('dispatches a manual event and renders the recipient summary', async () => {
    mockedDispatchMeetingNotification.mockResolvedValue({
      event_type: 'meeting_starting',
      meeting_id: 'mtg_abc123',
      triggered_by: 'manual',
      dispatched_at: '2026-05-26T12:40:00.000Z',
      results: [
        {
          user_id: 'usr_surgeon_1',
          notification_id: 'ntf_2',
          status: 'queued',
        },
        {
          user_id: 'usr_proctor_1',
          notification_id: null,
          status: 'skipped',
          skip_reason: 'event_muted',
        },
      ],
    });

    renderPage();

    expect(await screen.findByText('Histórico simples da reunião')).toBeInTheDocument();

    await userEvent.type(screen.getByPlaceholderText('usr_surgeon_1,usr_proctor_1'), 'usr_surgeon_1,usr_proctor_1');
    await userEvent.click(screen.getByLabelText('Force'));
    await userEvent.click(screen.getByRole('button', { name: /Enviar starting/ }));

    await waitFor(() => {
      expect(mockedDispatchMeetingNotification).toHaveBeenCalledWith('mtg_abc123', 'starting', {
        recipient_uids: ['usr_surgeon_1', 'usr_proctor_1'],
        force: true,
      });
    });

    expect(await screen.findByText('Evento meeting_starting disparado em 2026-05-26T12:40:00.000Z.')).toBeInTheDocument();
    expect(screen.getByText('usr_surgeon_1')).toBeInTheDocument();
    expect(screen.getByText('event_muted')).toBeInTheDocument();
  });

  it('disables the starting action for hospital users even when other manual events are allowed', async () => {
    mockedUseSession.mockReturnValue({
      data: {
        authenticated: true,
        session: {
          id: 'sess_2',
          expiresAt: null,
        },
        user: {
          uid: 'usr_hospital_1',
          email: 'hospital@mimo.local',
          name: 'Hospital User',
          role: 'hospital',
        },
        auth: {
          googleConfigured: true,
        },
      },
      authenticated: true,
      isPending: false,
      error: '',
      refetch: jest.fn(),
    });

    renderPage();

    expect(await screen.findByText('Histórico simples da reunião')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Enviar invite/ })).toBeEnabled();
    expect(screen.getByRole('button', { name: /Enviar starting/ })).toBeDisabled();
  });
});
