import { Pool, type PoolClient } from "pg";
import { PGlite } from "@electric-sql/pglite";
import { join } from "node:path";

export interface Sql {
  query<T = Record<string, any>>(sql: string, values?: any[]): Promise<T[]>;
  transaction<T>(fn: (db: Sql) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

class PgDatabase implements Sql {
  constructor(private pool: Pool, private connection?: PoolClient) {}
  async query<T>(sql: string, values: any[] = []): Promise<T[]> {
    return (await (this.connection ?? this.pool).query(sql, values)).rows as T[];
  }
  async transaction<T>(fn: (db: Sql) => Promise<T>): Promise<T> {
    if (this.connection) return fn(this);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const value = await fn(new PgDatabase(this.pool, client));
      await client.query("COMMIT");
      return value;
    } catch (e) { await client.query("ROLLBACK"); throw e; }
    finally { client.release(); }
  }
  async close() { await this.pool.end(); }
}

export function embeddedDatabase(path?: string): Sql {
  const pg = new PGlite(path);
  const wrap = (client: any): Sql => ({
    query: async <T>(sql: string, values: any[] = []) => (await client.query(sql, values)).rows as T[],
    transaction: fn => client.transaction((tx: any) => fn(wrap(tx))),
    close: () => pg.close(),
  });
  return wrap(pg);
}

export function postgresDatabase(connectionString: string): Sql {
  const pool = new Pool({ connectionString, max: 10 });
  pool.on("error", () => { /* Request handlers return generic errors without connection details. */ });
  return new PgDatabase(pool);
}

export async function migrate(db: Sql) {
  const sql = await Bun.file(join(import.meta.dir, "schema.sql")).text();
  // Run in a transaction so a failed migration cannot leave a partial schema.
  await db.transaction(async tx => {
    for (const statement of sql.split(";").map(s => s.trim()).filter(Boolean)) await tx.query(statement);
  });
}
