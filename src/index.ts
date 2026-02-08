import { app, config } from './router';
import { runSync } from './services/sync';
import type { WorkerEnv } from './types';

export default {
  async fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext): Promise<Response> {
    return app.fetch(request, env, ctx);
  },

  async scheduled(_event: ScheduledController, env: WorkerEnv, ctx: ExecutionContext): Promise<void> {
    if (!config.sync.enabled) {
      return;
    }

    ctx.waitUntil(runSync(env, config));
  },
};
