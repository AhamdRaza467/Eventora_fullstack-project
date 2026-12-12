export type UserStatus = 'PENDING_VERIFICATION' | 'ACTIVE' | 'SUSPENDED';

export interface UserSummary {
  id: string;
  name: string;
  email: string;
  rollNumber: string | null;
  status: UserStatus;
  isSuperAdmin: boolean;
}

export interface RegisterPayload {
  name: string;
  email: string;
  password: string;
  rollNumber?: string | null;
}

export interface RegisterResponse {
  email: string;
  status: UserStatus;
  message: string;
}

export interface VerifyEmailPayload {
  email: string;
  otp: string;
}

export interface VerifyEmailResponse {
  verified: boolean;
}

export interface EmailRequestPayload {
  email: string;
}

export interface GenericActionResponse {
  success: boolean;
  message: string;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export interface RefreshResponse {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
}

export interface LoginResponse extends RefreshResponse {
  user: UserSummary;
}

export interface LogoutResponse {
  success: boolean;
}

export interface ResetPasswordPayload {
  email: string;
  otp: string;
  newPassword: string;
}

export interface ResetPasswordResponse {
  passwordReset: boolean;
}

export type AuthNoticeKind =
  | 'session_expired'
  | 'account_restricted'
  | 'logged_out'
  | 'verified'
  | 'password_reset';

export interface AuthNotice {
  kind: AuthNoticeKind;
  title: string;
  message: string;
  email?: string;
}
