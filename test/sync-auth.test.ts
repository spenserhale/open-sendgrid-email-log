import { describe, expect, it } from 'vitest';
import { buildSyncAuthHeaders } from '../src/services/sync';
import type { AuthConfig } from '../src/config/types';
import type { WorkerEnv } from '../src/types';

function makeEnv(values: Record<string, unknown>): WorkerEnv {
  return values as unknown as WorkerEnv;
}

describe('buildSyncAuthHeaders', () => {
  it('does not send auth header when bearer secretName is missing', () => {
    const auth: AuthConfig = { type: 'bearer' };
    const headers = buildSyncAuthHeaders(auth, makeEnv({}));
    expect(headers.has('Authorization')).toBe(false);
  });

  it('does not send auth header when bearer secret is not set in env', () => {
    const auth: AuthConfig = { type: 'bearer', secretName: 'SYNC_AUTH_TOKEN' };
    const headers = buildSyncAuthHeaders(auth, makeEnv({}));
    expect(headers.has('Authorization')).toBe(false);
  });

  it('sends auth header when bearer secret exists', () => {
    const auth: AuthConfig = { type: 'bearer', secretName: 'SYNC_AUTH_TOKEN' };
    const headers = buildSyncAuthHeaders(auth, makeEnv({ SYNC_AUTH_TOKEN: 'abc123' }));
    expect(headers.get('Authorization')).toBe('Bearer abc123');
  });
});
