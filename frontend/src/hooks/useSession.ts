import { useCallback, useEffect, useState } from 'react';
import { authClient, getSessionDetails } from '../services/authClient';
import { SessionResponse } from '../types/notifications';

interface UseSessionResult {
  data: SessionResponse | null;
  authenticated: boolean;
  isPending: boolean;
  error: string;
  refetch: () => Promise<SessionResponse | null>;
}

export function useSession(): UseSessionResult {
  const authState = authClient.useSession();
  const [data, setData] = useState<SessionResponse | null>(null);
  const [isLoadingDetails, setIsLoadingDetails] = useState(true);
  const [error, setError] = useState('');

  const refetch = useCallback(async () => {
    setIsLoadingDetails(true);
    setError('');

    try {
      const nextData = await getSessionDetails();
      setData(nextData);
      return nextData;
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : 'Falha ao carregar sessão');
      setData(null);
      return null;
    } finally {
      setIsLoadingDetails(false);
    }
  }, []);

  useEffect(() => {
    if (authState.isPending) {
      return;
    }

    void refetch();
  }, [authState.data?.session?.id, authState.isPending, refetch]);

  return {
    data,
    authenticated: Boolean(data?.authenticated),
    isPending: authState.isPending || isLoadingDetails,
    error,
    refetch,
  };
}
