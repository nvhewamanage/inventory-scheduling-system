/**
 * Applies database/migrations/*.sql in name order, once each.
 * Applied migrations are recorded in `schema_migrations`. Safe to run repeatedly.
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

  // A fresh install from schema.sql already contains these changes: mark them applied.
  const [cols] = await conn.query<any[]>(
    `SELECT COUNT(*) n FROM information_schema.columns WHERE table_schema = ? AND table_name = 'stock_count_sessions' AND column_name = 'accountant_id'`,
    [env.db.database],
  );
  if (cols[0].n > 0 && !applied.has('001_session_schedule_accountant.sql')) {
    await conn.query('INSERT INTO schema_migrations (name) VALUES (?)', ['001_session_schedule_accountant.sql']);
    applied.add('001_session_schedule_accountant.sql');
  }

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
