import { createAuthClient } from 'better-auth/react';
import { config } from '../config/environment';
import { SessionResponse } from '../types/notifications';

const JSON_HEADERS = {
  'Content-Type': 'application/json',
};

export const authClient = createAuthClient({
  baseURL: config.authBaseUrl,
  basePath: '/api/auth',
});

export async function getSessionDetails(): Promise<SessionResponse> {
  const response = await fetch(`${config.apiBaseUrl}/api/v1/session`, {
    credentials: 'include',
  });

  if (!response.ok) {
    throw new Error('Failed to load session');
  }

  return response.json();
}

export async function startGoogleSignIn(callbackURL: string): Promise<void> {
  const response = await fetch(`${config.authBaseUrl}/api/auth/sign-in/social`, {
    method: 'POST',
    credentials: 'include',
    headers: JSON_HEADERS,
    body: JSON.stringify({
      provider: 'google',
      callbackURL,
      disableRedirect: true,
    }),
  });

  if (!response.ok) {
    throw new Error('Failed to start Google sign-in');
  }

  const data = await response.json();
  if (!data.url) {
    throw new Error('Google sign-in URL not returned');
  }

  window.location.assign(data.url);
}

export async function logout(): Promise<void> {
  const result = await authClient.signOut();
  if (result?.error) {
    throw new Error(result.error.message || 'Failed to sign out');
  }
}
