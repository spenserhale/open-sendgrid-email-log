import type { Context } from 'hono';
import type { OselConfig } from '../config/types';
import type { AppVariables, WorkerEnv } from '../types';
import { buildQuery } from '../services/query';

export function createEventsHandler(config: OselConfig) {
  return async (c: Context<{ Bindings: WorkerEnv; Variables: AppVariables }>): Promise<Response> => {
    const params = c.req.query();

    let query;
    try {
      query = buildQuery(params, config.customFields);
    } catch (error) {
      return c.json(
        {
          ok: false,
          error: error instanceof Error ? error.message : 'Invalid query parameters',
        },
        400,
      );
    }

    if (!query.hasFilter) {
      return c.json(
        {
          ok: false,
          error: 'At least one filter parameter is required',
        },
        400,
      );
    }

    const rows = await c.env.DB.prepare(query.sql).bind(...query.bindings).all<Record<string, unknown>>();

    return c.json({
      ok: true,
      count: rows.results.length,
      results: rows.results,
    });
  };
}
