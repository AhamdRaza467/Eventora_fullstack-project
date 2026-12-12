import { apiClient } from '../../api/client';
import type { ApiSuccessResponse } from '../../types/api';
import type {
  EmailRequestPayload,
  GenericActionResponse,
  LoginPayload,
  LoginResponse,
  LogoutResponse,
  RegisterPayload,
  RegisterResponse,
  ResetPasswordPayload,
  ResetPasswordResponse,
  UserSummary,
  VerifyEmailPayload,
  VerifyEmailResponse,
} from './auth.types';

export async function registerUser(
  payload: RegisterPayload,
): Promise<RegisterResponse> {
  const response = await apiClient.post<ApiSuccessResponse<RegisterResponse>>(
    '/auth/register',
    payload,
  );
  return response.data.data;
}

export async function verifyEmailOtp(
  payload: VerifyEmailPayload,
): Promise<VerifyEmailResponse> {
  const response = await apiClient.post<ApiSuccessResponse<VerifyEmailResponse>>(
    '/auth/email/verify',
    payload,
  );
  return response.data.data;
}

export async function resendVerificationOtp(
  payload: EmailRequestPayload,
): Promise<GenericActionResponse> {
  const response = await apiClient.post<ApiSuccessResponse<GenericActionResponse>>(
    '/auth/email/resend',
    payload,
  );
  return response.data.data;
}

export async function loginUser(payload: LoginPayload): Promise<LoginResponse> {
  const response = await apiClient.post<ApiSuccessResponse<LoginResponse>>(
    '/auth/login',
    payload,
  );
  return response.data.data;
}

export async function logoutUser(): Promise<LogoutResponse> {
  const response = await apiClient.post<ApiSuccessResponse<LogoutResponse>>(
    '/auth/logout',
  );
  return response.data.data;
}

export async function requestPasswordReset(
  payload: EmailRequestPayload,
): Promise<GenericActionResponse> {
  const response = await apiClient.post<ApiSuccessResponse<GenericActionResponse>>(
    '/auth/password/forgot',
    payload,
  );
  return response.data.data;
}

export async function resetPassword(
  payload: ResetPasswordPayload,
): Promise<ResetPasswordResponse> {
  const response = await apiClient.post<ApiSuccessResponse<ResetPasswordResponse>>(
    '/auth/password/reset',
    payload,
  );
  return response.data.data;
}

export async function fetchCurrentUser(): Promise<UserSummary> {
  const response = await apiClient.get<ApiSuccessResponse<UserSummary>>('/users/me');
  return response.data.data;
}
