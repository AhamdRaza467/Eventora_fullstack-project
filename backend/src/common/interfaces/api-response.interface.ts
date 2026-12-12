export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
}

export interface CursorMeta {
  limit: number;
  hasMore: boolean;
}

export type ResponseMeta = PaginationMeta | CursorMeta;

export interface ApiSuccessEnvelope<T> {
  data: T;
  meta?: ResponseMeta;
}

export interface ApiErrorEnvelope {
  statusCode: number;
  error: string;
  message: string;
  details?: Record<string, unknown>;
}

export function ok<T>(data: T): ApiSuccessEnvelope<T>;
export function ok<T>(data: T, meta: ResponseMeta): ApiSuccessEnvelope<T>;
export function ok<T>(data: T, meta?: ResponseMeta): ApiSuccessEnvelope<T> {
  return meta ? { data, meta } : { data };
}
