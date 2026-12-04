declare module 'cloudflare:node' {
  import type { ExecutionContext } from '@cloudflare/workers-types';

  export interface HttpServerHandlerOptions {
    port: number;
  }

  export function httpServerHandler(options: HttpServerHandlerOptions): {
    fetch(request: Request, env: unknown, ctx: ExecutionContext): Promise<Response>;
  };
}
