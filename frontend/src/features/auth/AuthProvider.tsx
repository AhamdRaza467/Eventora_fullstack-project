import { useQueryClient } from '@tanstack/react-query';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  refreshAccessToken,
  setAccessToken,
  setAuthFailureHandler,
} from '../../api/client';
import { fetchCurrentUser, loginUser, logoutUser } from './auth.api';
import { AuthContext, type AuthStatus } from './auth-context';
import { parseApiError } from './auth-errors';
import type { AuthNotice, LoginPayload, UserSummary } from './auth.types';

interface AuthProviderProps {
  children: ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<UserSummary | null>(null);
  const [authNotice, setAuthNotice] = useState<AuthNotice | null>(null);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const statusRef = useRef<AuthStatus>(status);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    setAuthFailureHandler(() => {
      const wasAuthenticated = statusRef.current === 'authenticated';
      setAccessToken(null);
      setUser(null);
      setStatus('unauthenticated');
      queryClient.removeQueries({ queryKey: ['auth'] });
      if (wasAuthenticated) {
        setAuthNotice({
          kind: 'session_expired',
          title: 'Session Expired',
          message: 'Your session timed out for security. Sign in again to continue.',
        });
      }
    });

    return () => {
      setAuthFailureHandler(null);
    };
  }, [queryClient]);

  useEffect(() => {
    let active = true;

    async function initSession() {
      const token = await refreshAccessToken();
      if (!active) {
        return;
      }

      if (!token) {
        setAccessToken(null);
        setUser(null);
        setStatus('unauthenticated');
        return;
      }

      try {
        const currentUser = await fetchCurrentUser();
        if (!active) {
          return;
        }
        setUser(currentUser);
        setStatus('authenticated');
      } catch (error) {
        if (!active) {
          return;
        }
        const parsed = parseApiError(error);
        setAccessToken(null);
        setUser(null);
        setStatus('unauthenticated');
        if (parsed.code === 'ACCOUNT_NOT_ACTIVE') {
          setAuthNotice({
            kind: 'account_restricted',
            title: 'Account Suspended / Access Restricted',
            message:
              'This account is currently restricted. Contact platform support for assistance.',
          });
        }
      }
    }

    void initSession();

    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(
    async (payload: LoginPayload): Promise<UserSummary> => {
      const response = await loginUser(payload);
      setAccessToken(response.accessToken);
      setUser(response.user);
      setStatus('authenticated');
      setAuthNotice(null);
      queryClient.setQueryData(['auth', 'me'], response.user);
      return response.user;
    },
    [queryClient],
  );

  const logout = useCallback(async (): Promise<void> => {
    setIsLoggingOut(true);
    try {
      await logoutUser();
    } catch {
      // Clear local session state even if the cookie/session was already invalidated.
    } finally {
      setAccessToken(null);
      setUser(null);
      setStatus('unauthenticated');
      queryClient.clear();
      setAuthNotice({
        kind: 'logged_out',
        title: 'Signed out',
        message: 'You have been signed out of your Eventora session.',
      });
      setIsLoggingOut(false);
    }
  }, [queryClient]);

  const refreshUser = useCallback(async (): Promise<UserSummary | null> => {
    try {
      const currentUser = await fetchCurrentUser();
      setUser(currentUser);
      setStatus('authenticated');
      queryClient.setQueryData(['auth', 'me'], currentUser);
      return currentUser;
    } catch {
      return null;
    }
  }, [queryClient]);

  const clearAuthNotice = useCallback(() => {
    setAuthNotice(null);
  }, []);

  const value = useMemo(
    () => ({
      status,
      user,
      authNotice,
      isLoggingOut,
      login,
      logout,
      refreshUser,
      setAuthNotice,
      clearAuthNotice,
    }),
    [
      status,
      user,
      authNotice,
      isLoggingOut,
      login,
      logout,
      refreshUser,
      clearAuthNotice,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
