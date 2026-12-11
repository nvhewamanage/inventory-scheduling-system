/**
 * Creates the database and all tables from database/schema.sql.
 * Handles the DELIMITER directive used for triggers (a mysql-client feature).
 * WARNING: drops and recreates every table.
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
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
