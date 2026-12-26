export type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>;
export class DataProviderError extends Error { constructor(public code: 'AUTH' | 'RATE_LIMIT' | 'BAD_RESPONSE' | 'NETWORK' | 'NO_KEY', message: string) { super(message); this.name = 'DataProviderError'; } }
