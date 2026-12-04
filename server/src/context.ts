import { AsyncLocalStorage } from 'node:async_hooks';
import type { Pool } from 'pg';

export interface WorkerEnv {
  HYPERDRIVE?: {
    connectionString: string;
  };
  PROJECT_ID?: string;
  CLIENT_EMAIL?: string;
  PRIVATE_KEY?: string;
  TRUST_PROXY?: string;
}

export interface RequestContext {
  env: WorkerEnv;
  pool?: Pool;
}

export const requestStorage = new AsyncLocalStorage<RequestContext>();

export function getEnvValue(key: keyof WorkerEnv): string | undefined {
  const store = requestStorage.getStore();
  const fromWorker = store?.env?.[key];
  if (typeof fromWorker === 'string' && fromWorker.length > 0) {
    return fromWorker;
  }
  return process.env[key];
}
