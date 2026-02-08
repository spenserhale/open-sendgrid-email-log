import type { MiddlewareHandler } from 'hono';
import type { AuthConfig } from '../config/types';
import type { WorkerEnv } from '../types';

function unauthorized(message = 'Unauthorized'): Response {
  return new Response(message, {
    status: 401,
    headers: {
      'WWW-Authenticate': 'Bearer',
    },
  });
}

function readSecret(env: WorkerEnv, secretName?: string): string | null {
  if (!secretName) {
    return null;
  }

  const value = env[secretName];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function verifyBasicHeader(headerValue: string, expectedSecret: string): boolean {
  if (!headerValue.startsWith('Basic ')) {
    return false;
  }

  const token = headerValue.slice('Basic '.length).trim();
  if (!token) {
    return false;
  }

  if (expectedSecret.includes(':')) {
    const decoded = atob(token);
    return decoded === expectedSecret;
  }

  return token === expectedSecret;
}

export function apiAuth(config: AuthConfig): MiddlewareHandler<{ Bindings: WorkerEnv }> {
  return async (c, next) => {
    if (config.type === 'none') {
      await next();
      return;
    }

    const expected = readSecret(c.env, config.secretName);
    if (!expected) {
      return c.text('API auth secret is not configured', 500);
    }

    const authorization = c.req.header('Authorization') ?? '';

    if (config.type === 'bearer') {
      if (!authorization.startsWith('Bearer ')) {
        return unauthorized();
      }
      const token = authorization.slice('Bearer '.length).trim();
      if (token !== expected) {
        return unauthorized();
      }
      await next();
      return;
    }

    if (config.type === 'basic') {
      if (!verifyBasicHeader(authorization, expected)) {
        return unauthorized('Invalid basic auth credentials');
      }
      await next();
      return;
    }

    const headerName = config.headerName;
    if (!headerName) {
      return c.text('Header auth is missing headerName in config', 500);
    }

    const headerValue = c.req.header(headerName);
    if (!headerValue || headerValue !== expected) {
      return unauthorized(`Missing or invalid ${headerName}`);
    }

    await next();
  };
}
