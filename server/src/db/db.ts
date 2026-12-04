import pg, { type Pool as PgPool, type PoolClient, type QueryConfig, type QueryResult, type QueryResultRow } from 'pg';
import { requestStorage } from '../context';

const { Pool, Client } = pg;

let nodePool: PgPool | null = null;

function getHyperdriveConnectionString(): string | undefined {
  return requestStorage.getStore()?.env?.HYPERDRIVE?.connectionString;
}

function getNodePool(): PgPool {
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
  async query<R extends QueryResultRow = any, I = any[]>(
    queryTextOrConfig: string | QueryConfig<I>,
    values?: I
  ): Promise<QueryResult<R>> {
    const connStr = getHyperdriveConnectionString();
    if (connStr) {
      const client = new Client({ connectionString: connStr });
      await client.connect();
      try {
        return await client.query<R, I>(queryTextOrConfig as any, values as any);
      } finally {
        await client.end().catch(() => {});
      }
    }
    return getNodePool().query<R, I>(queryTextOrConfig as any, values as any);
  },

  async connect(): Promise<PoolClient> {
    const connStr = getHyperdriveConnectionString();
    if (connStr) {
      const client = new Client({ connectionString: connStr });
      await client.connect();
      const wrapped = client as unknown as PoolClient;
      wrapped.release = () => {
        void client.end().catch(() => {});
      };
      return wrapped;
    }
    return getNodePool().connect();
  },

  async end(): Promise<void> {
    if (nodePool) {
      await nodePool.end();
      nodePool = null;
    }
  },
};
