/**
 * Runs each file in database/migrations/ once, in name order, and notes it in
 * `schema_migrations`. Safe to run as often as you like.
 *
 * schema.sql already has every change up to December 2026 (the old 001-007). For a new change,
 * add a numbered file from 008 on, and make the same change in schema.sql so new installs get it.
 *
 *   npm run db:migrate
 */
import fs from 'fs';
import path from 'path';
import mysql from 'mysql2/promise';
import { env } from '../config/env';
import { splitSql } from './setup';

async function main() {
  const dir = path.resolve(__dirname, '../../../database/migrations');
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort() : [];
  const conn = await mysql.createConnection({ ...env.db });
  await conn.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name VARCHAR(150) PRIMARY KEY, applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB`);
  const [done] = await conn.query<any[]>('SELECT name FROM schema_migrations');
  const applied = new Set(done.map((d: any) => d.name));

  let count = 0;
  for (const f of files) {
    if (applied.has(f)) continue;
    for (const stmt of splitSql(fs.readFileSync(path.join(dir, f), 'utf8'))) await conn.query(stmt);
    await conn.query('INSERT INTO schema_migrations (name) VALUES (?)', [f]);
    console.log(`Applied ${f}`);
    count++;
  }
  console.log(count ? `${count} migration(s) applied.` : 'Database is up to date.');
  await conn.end();
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
