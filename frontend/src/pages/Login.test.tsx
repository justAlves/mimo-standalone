import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { useSession } from '../hooks/useSession';
import { startGoogleSignIn } from '../services/authClient';
import LoginPage from './Login';

jest.mock('../hooks/useSession', () => ({
  useSession: jest.fn(),
}));
jest.mock('../services/authClient', () => ({
  startGoogleSignIn: jest.fn(),
}));

const mockedUseSession = useSession as jest.MockedFunction<typeof useSession>;
const mockedStartGoogleSignIn = startGoogleSignIn as jest.MockedFunction<typeof startGoogleSignIn>;

describe('LoginPage', () => {
  afterEach(() => {
    jest.resetAllMocks();
  });

  it('renders the Google login button and starts sign-in', async () => {
    mockedUseSession.mockReturnValue({
      data: {
        authenticated: false,
        session: null,
        user: null,
        auth: {
          googleConfigured: true,
        },
      },
      authenticated: false,
      isPending: false,
      error: '',
      refetch: jest.fn(),
    });

    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>
    );

    await userEvent.click(screen.getByRole('button', { name: 'Entrar com Google' }));

    expect(mockedStartGoogleSignIn).toHaveBeenCalledWith('http://localhost/notifications/preferences');
  });
});
