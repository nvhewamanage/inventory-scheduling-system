/**
 * Runs a .sql file (e.g. database/seed.sql) against the database in backend/.env.
 *
 *   npm run db:demo      → db:setup (fresh schema) + database/seed.sql
 *   npx tsx src/db/import-sql.ts <file.sql>
 */
import fs from 'fs';
import path from 'path';
import mysql from 'mysql2/promise';
import { env } from '../config/env';
import { splitSql } from './setup';

async function main() {
  const file = path.resolve(process.cwd(), process.argv[2] ?? '../database/seed.sql');
  if (!fs.existsSync(file)) throw new Error(`File not found: ${file}`);
  const statements = splitSql(fs.readFileSync(file, 'utf8'));
  const conn = await mysql.createConnection({ ...env.db });
  try {
    for (const s of statements) await conn.query(s);
  } finally {
    await conn.end();
  }
  console.log(`Imported ${path.basename(file)} into "${env.db.database}" (${statements.length} statements).`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
