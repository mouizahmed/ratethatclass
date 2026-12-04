import { httpServerHandler } from 'cloudflare:node';
import type { ExecutionContext, ScheduledController } from '@cloudflare/workers-types';
import app from './app';
import { requestStorage, type RequestContext, type WorkerEnv } from './context';
import { pool } from './db/db';

const PORT = 3001;
app.listen(PORT);
const expressHandler = httpServerHandler({ port: PORT });

export default {
  async fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext): Promise<Response> {
    const reqCtx: RequestContext = { env };
    return requestStorage.run(reqCtx, async () => {
      return expressHandler.fetch(request, env, ctx);
    });
  },

  async scheduled(_controller: ScheduledController, env: WorkerEnv, ctx: ExecutionContext): Promise<void> {
    const reqCtx: RequestContext = { env };
    ctx.waitUntil(
      requestStorage.run(reqCtx, async () => {
        // now() is volatile so Hyperdrive forwards it to Supabase instead of serving from edge cache
        await pool.query('SELECT now()');
      })
    );
  },
};
