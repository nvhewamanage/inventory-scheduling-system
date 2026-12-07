import mysql, { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { env } from '../config/env';

export const pool = mysql.createPool({
  ...env.db,
  connectionLimit: 15,
  dateStrings: false,
  decimalNumbers: true,
  timezone: 'local',
  namedPlaceholders: false,
});

/** Anything that can run a query: the pool or a transaction connection. */
export type Db = Pick<PoolConnection, 'query'> | typeof pool;

export async function q<T = any>(sql: string, params: unknown[] = [], db: Db = pool): Promise<T[]> {
  const [rows] = await db.query<RowDataPacket[]>(sql, params);
  return rows as unknown as T[];
}

export async function one<T = any>(sql: string, params: unknown[] = [], db: Db = pool): Promise<T | undefined> {
  const rows = await q<T>(sql, params, db);
  return rows[0];
}

export async function exec(sql: string, params: unknown[] = [], db: Db = pool): Promise<ResultSetHeader> {
  const [res] = await db.query<ResultSetHeader>(sql, params);
  return res;
}

/** Run fn inside a transaction; commits on success, rolls back on throw. */
export async function tx<T>(fn: (conn: PoolConnection) => Promise<T>): Promise<T> {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

/** Builds "?, ?, ?" for IN clauses. Never call with an empty array. */
export const inList = (arr: unknown[]) => arr.map(() => '?').join(',');
