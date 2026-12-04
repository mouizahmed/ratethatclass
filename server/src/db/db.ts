import pg, { type Pool as PgPool, type PoolClient, type QueryConfig, type QueryResult, type QueryResultRow } from 'pg';
import { requestStorage } from '../context';

const { Pool } = pg;

let nodePool: PgPool | null = null;

function getActivePool(): PgPool {
  const store = requestStorage.getStore();
  if (store?.env?.HYPERDRIVE?.connectionString) {
    if (!store.pool) {
      store.pool = new Pool({
        connectionString: store.env.HYPERDRIVE.connectionString,
        max: 5,
      });
    }
    return store.pool;
  }

  if (!nodePool) {
    nodePool = new Pool({
      host: process.env.DB_HOST,
      port: Number(String(process.env.DB_PORT)),
      user: process.env.DB_USER,
      password: process.env.DB_PASS,
      max: 20,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 2000,
      database: process.env.DB_NAME,
    });
  }
  return nodePool;
}

export const pool = {
  query<R extends QueryResultRow = any, I = any[]>(
    queryTextOrConfig: string | QueryConfig<I>,
    values?: I
  ): Promise<QueryResult<R>> {
    return getActivePool().query<R, I>(queryTextOrConfig as any, values as any);
  },

  connect(): Promise<PoolClient> {
    return getActivePool().connect();
  },

  async end(): Promise<void> {
    if (nodePool) {
      await nodePool.end();
      nodePool = null;
    }
  },
};
