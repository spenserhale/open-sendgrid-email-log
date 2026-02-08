import type { AccountDefinition } from './config/types';

export interface WorkerEnv {
  DB: D1Database;
  VERSION?: string;
  [key: string]: unknown;
}

export interface AppVariables {
  account?: AccountDefinition;
}
