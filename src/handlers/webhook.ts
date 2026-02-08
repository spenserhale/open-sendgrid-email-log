import type { Context } from 'hono';
import { ZodError } from 'zod';
import type { OselConfig } from '../config/types';
import type { AppVariables, WorkerEnv } from '../types';
import { resolveAndVerify } from '../middleware/resolve-account';
import { parseWebhookPayload, persistEvents } from '../services/ingestion';

export function createWebhookHandler(config: OselConfig) {
  return async (c: Context<{ Bindings: WorkerEnv; Variables: AppVariables }>): Promise<Response> => {
    const accountKey = c.req.param('accountKey');
    const bodyText = await c.req.raw.text();

    const accountOrResponse = await resolveAndVerify({
      accountKey,
      bodyText,
      request: c.req.raw,
      env: c.env,
      config,
    });

    if (accountOrResponse instanceof Response) {
      return accountOrResponse;
    }

    let payload: unknown;
    try {
      payload = JSON.parse(bodyText);
    } catch {
      return c.text('Invalid JSON payload', 400);
    }

    try {
      const events = parseWebhookPayload(payload);
      const accepted = await persistEvents({
        db: c.env.DB,
        accountKey: accountOrResponse.key,
        events,
        fieldDefs: config.customFields,
        storeRawPayload: config.webhook.storeRawPayload === true,
      });

      return c.json({ ok: true, accepted }, 200);
    } catch (error) {
      if (error instanceof ZodError) {
        return c.json(
          {
            ok: false,
            error: 'Invalid SendGrid payload',
            issues: error.issues,
          },
          400,
        );
      }

      console.error(
        JSON.stringify({
          level: 'error',
          message: 'Failed to ingest webhook payload',
          accountKey,
          error: error instanceof Error ? error.message : String(error),
        }),
      );

      return c.text('Internal error while storing events', 500);
    }
  };
}
