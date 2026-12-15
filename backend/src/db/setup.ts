/**
 * Creates the database from database/schema.sql: all tables, roles, permissions, settings
 * and the System Administrator account (no demo data).
 * It understands DELIMITER (needed for the triggers), which normally only the mysql client does.
 * Careful: it drops and recreates every table, so all data is lost.
 */
import fs from 'fs';
import path from 'path';
import mysql from 'mysql2/promise';
import { env } from '../config/env';

export function splitSql(sql: string): string[] {
  const out: string[] = [];
  let delimiter = ';';
  let buf = '';
  for (const line of sql.split(/\r?\n/)) {
    const m = line.match(/^\s*DELIMITER\s+(\S+)\s*$/i);
    if (m) { delimiter = m[1]; continue; }
    if (/^\s*--/.test(line) && !buf.trim()) continue;
    buf += line + '\n';
    if (buf.trimEnd().endsWith(delimiter)) {
      const stmt = buf.trimEnd().slice(0, -delimiter.length).trim();
      if (stmt) out.push(stmt);
      buf = '';
    }
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}

async function main() {
  const file = path.resolve(__dirname, '../../../database/schema.sql');
  const sql = fs.readFileSync(file, 'utf8').replace(/\bcpstl_ims\b/g, env.db.database);
  const { database: _db, ...server } = env.db; // connect to the server only; the schema creates the database
  const conn = await mysql.createConnection(server);
  const statements = splitSql(sql);
  for (const s of statements) await conn.query(s);
  await conn.end();
  console.log(`Database "${env.db.database}" created (${statements.length} statements).`);
  console.log('Sign in as head with password Cpstl@2026. You will be asked to choose a new password.');
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
