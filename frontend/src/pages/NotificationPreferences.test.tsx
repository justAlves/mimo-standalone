import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { useSession } from '../hooks/useSession';
import {
  getMyNotificationPreferences,
  updateMyNotificationPreferences,
} from '../services/notificationApi';
import NotificationPreferencesPage from './NotificationPreferences';

jest.mock('../hooks/useSession', () => ({
  useSession: jest.fn(),
}));
jest.mock('../services/notificationApi', () => ({
  getMyNotificationPreferences: jest.fn(),
  updateMyNotificationPreferences: jest.fn(),
  getUserNotificationPreferences: jest.fn(),
  updateUserNotificationPreferences: jest.fn(),
}));

const mockedUseSession = useSession as jest.MockedFunction<typeof useSession>;
const mockedGetMyNotificationPreferences = getMyNotificationPreferences as jest.MockedFunction<typeof getMyNotificationPreferences>;
const mockedUpdateMyNotificationPreferences = updateMyNotificationPreferences as jest.MockedFunction<typeof updateMyNotificationPreferences>;

const defaultPreferences = {
  whatsapp_enabled: false,
  whatsapp_phone_e164: null,
  whatsapp_phone_verified: false,
  whatsapp_events: {
    meeting_invite: true,
    meeting_reminder: true,
    meeting_starting: true,
    meeting_cancelled: true,
  },
  updated_at: null,
};

function renderPage() {
  return render(
    <MemoryRouter>
      <NotificationPreferencesPage />
    </MemoryRouter>
  );
}

describe('NotificationPreferencesPage', () => {
  beforeEach(() => {
    mockedUseSession.mockReturnValue({
      data: {
        authenticated: true,
        session: {
          id: 'sess_1',
          expiresAt: null,
        },
        user: {
          uid: 'usr_collab_1',
          email: 'collaborator@mimo.local',
          name: 'Collaborator One',
          role: 'collaborator',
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
    mockedGetMyNotificationPreferences.mockResolvedValue(defaultPreferences);
    mockedUpdateMyNotificationPreferences.mockResolvedValue(defaultPreferences);
  });

  afterEach(() => {
    jest.resetAllMocks();
  });

  it('renders the authenticated session and preference form', async () => {
    renderPage();

    expect(await screen.findByText('Collaborator One')).toBeInTheDocument();
    expect(screen.getByText('collaborator@mimo.local')).toBeInTheDocument();
    expect(await screen.findByLabelText('Ativar notificações por WhatsApp')).toBeInTheDocument();
  });

  it('submits updated preferences', async () => {
    mockedUpdateMyNotificationPreferences.mockResolvedValue({
      ...defaultPreferences,
      whatsapp_enabled: true,
      whatsapp_phone_e164: '+5511999997766',
      whatsapp_events: {
        ...defaultPreferences.whatsapp_events,
        meeting_reminder: false,
      },
      updated_at: '2026-05-26T18:00:00.000Z',
    });

    renderPage();

    const phoneInput = await screen.findByPlaceholderText('+5511999997766');
    await userEvent.type(phoneInput, '+5511999997766');
    await userEvent.click(screen.getByLabelText('Ativar notificações por WhatsApp'));
    await userEvent.click(screen.getByLabelText('Lembretes'));
    await userEvent.click(screen.getByRole('button', { name: 'Salvar preferências' }));

    await waitFor(() => {
      expect(mockedUpdateMyNotificationPreferences).toHaveBeenCalledWith({
        whatsapp_enabled: true,
        whatsapp_phone_e164: '+5511999997766',
        whatsapp_phone_verified: false,
        whatsapp_events: {
          meeting_invite: true,
          meeting_reminder: false,
          meeting_starting: true,
          meeting_cancelled: true,
        },
        updated_at: null,
      });
    });

    expect(await screen.findByText('Preferências salvas.')).toBeInTheDocument();
  });

  it('shows validation errors returned by the API', async () => {
    mockedUpdateMyNotificationPreferences.mockRejectedValue(
      new Error('whatsapp_phone_e164 must be a valid E.164 number')
    );

    renderPage();

    const phoneInput = await screen.findByPlaceholderText('+5511999997766');
    await userEvent.type(phoneInput, '11999997766');
    await userEvent.click(screen.getByLabelText('Ativar notificações por WhatsApp'));
    await userEvent.click(screen.getByRole('button', { name: 'Salvar preferências' }));

    expect(await screen.findByText('whatsapp_phone_e164 must be a valid E.164 number')).toBeInTheDocument();
  });
});
