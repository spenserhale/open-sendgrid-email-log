import type { Context } from 'hono';
import type { OselConfig } from '../config/types';
import type { AppVariables, WorkerEnv } from '../types';

export function createHealthHandler(config: OselConfig) {
  return async (c: Context<{ Bindings: WorkerEnv; Variables: AppVariables }>): Promise<Response> => {
    try {
      await c.env.DB.prepare('SELECT 1').first();

      const syncCursor = await c.env.DB
        .prepare('SELECT last_synced_at, last_event_id, updated_at FROM sync_cursor WHERE id = 1')
        .first<Record<string, unknown>>();

      return c.json({
        ok: true,
        version: c.env.VERSION ?? 'dev',
        syncEnabled: config.sync.enabled,
        database: 'ok',
        syncCursor: syncCursor ?? null,
      });
    } catch (error) {
      return c.json(
        {
          ok: false,
          version: c.env.VERSION ?? 'dev',
          error: error instanceof Error ? error.message : 'Database health check failed',
        },
        500,
      );
    }
  };
}
