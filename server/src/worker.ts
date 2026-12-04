import { httpServerHandler } from 'cloudflare:node';
import type { ExecutionContext } from '@cloudflare/workers-types';
import app from './app';
import { requestStorage, type RequestContext, type WorkerEnv } from './context';

const PORT = 3001;
app.listen(PORT);
const expressHandler = httpServerHandler({ port: PORT });

export default {
  async fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext): Promise<Response> {
    const reqCtx: RequestContext = { env };
    return requestStorage.run(reqCtx, async () => {
      try {
        return await expressHandler.fetch(request, env, ctx);
      } finally {
        if (reqCtx.pool) {
          ctx.waitUntil(reqCtx.pool.end());
        }
      }
    });
  },
};
