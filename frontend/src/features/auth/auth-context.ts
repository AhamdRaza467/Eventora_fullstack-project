import { createContext, useContext } from 'react';
import type { AuthNotice, LoginPayload, UserSummary } from './auth.types';

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

export interface AuthContextValue {
  status: AuthStatus;
  user: UserSummary | null;
  previousUserEmail: string | null;
  suppressNextFromCapture: boolean;
  authNotice: AuthNotice | null;
  isLoggingOut: boolean;
  login: (payload: LoginPayload) => Promise<UserSummary>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<UserSummary | null>;
  setAuthNotice: (notice: AuthNotice | null) => void;
  clearAuthNotice: () => void;
  consumeSuppressNextFromCapture: () => void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider.');
  }
  return ctx;
}
