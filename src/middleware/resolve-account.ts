import type { OselConfig, AccountDefinition } from '../config/types';
import type { WorkerEnv } from '../types';
import { verifyEcdsaSignature } from './verify-sendgrid';

interface ResolveInput {
  accountKey: string;
  bodyText: string;
  request: Request;
  env: WorkerEnv;
  config: OselConfig;
}

export async function resolveAndVerify({
  accountKey,
  bodyText,
  request,
  env,
  config,
}: ResolveInput): Promise<AccountDefinition | Response> {
  const account = config.accounts.find((entry) => entry.key === accountKey);
  if (!account) {
    return new Response('Unknown account', { status: 404 });
  }

  if (!config.webhook.verification) {
    return account;
  }

  const publicKey = env[account.publicKeySecret];
  if (typeof publicKey !== 'string' || publicKey.length === 0) {
    console.error(
      JSON.stringify({
        level: 'error',
        message: 'Missing webhook verification key',
        accountKey: account.key,
        secretName: account.publicKeySecret,
      }),
    );
    return new Response('Webhook verification key is not configured', { status: 500 });
  }

  const signature = request.headers.get('X-Twilio-Email-Event-Webhook-Signature') ?? '';
  const timestamp = request.headers.get('X-Twilio-Email-Event-Webhook-Timestamp') ?? '';

  const valid = await verifyEcdsaSignature(publicKey, bodyText, signature, timestamp);
  if (!valid) {
    return new Response('Invalid signature', { status: 403 });
  }

  return account;
}
