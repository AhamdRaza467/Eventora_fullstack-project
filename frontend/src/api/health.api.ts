import type { ApiSuccessResponse } from '../types/api';
import { apiClient } from './client';

export interface HealthStatus {
  status: string;
}

export async function getHealthStatus(): Promise<HealthStatus> {
  const response = await apiClient.get<ApiSuccessResponse<HealthStatus>>('/health');
  return response.data.data;
}
