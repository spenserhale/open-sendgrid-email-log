import { Hono } from 'hono';
import rawConfig from '../osel.config';
import { loadConfig } from './config/loader';
import { createEventsHandler } from './handlers/events';
import { createHealthHandler } from './handlers/health';
import { createWebhookHandler } from './handlers/webhook';
import { apiAuth } from './middleware/auth';
import type { AppVariables, WorkerEnv } from './types';

export const config = loadConfig(rawConfig);

export const app = new Hono<{ Bindings: WorkerEnv; Variables: AppVariables }>();

app.post('/webhooks/sendgrid/:accountKey', createWebhookHandler(config));

app.use('/api/events', apiAuth(config.api.auth));
app.get('/api/events', createEventsHandler(config));
app.get('/api/health', createHealthHandler(config));
