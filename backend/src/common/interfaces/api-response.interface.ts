export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
}

export interface ApiSuccessEnvelope<T> {
  data: T;
  meta?: PaginationMeta;
}

export interface ApiErrorEnvelope {
  statusCode: number;
  error: string;
  message: string;
  details?: Record<string, unknown>;
}

export function ok<T>(data: T): ApiSuccessEnvelope<T>;
export function ok<T>(data: T, meta: PaginationMeta): ApiSuccessEnvelope<T>;
export function ok<T>(data: T, meta?: PaginationMeta): ApiSuccessEnvelope<T> {
  return meta ? { data, meta } : { data };
}
