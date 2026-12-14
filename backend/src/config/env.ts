import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(__dirname, '../../.env'), quiet: true });

function required(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (v === undefined) throw new Error(`Missing environment variable ${name}`);
  return v;
}

const bool = (v: string | undefined) => (v === undefined || v === '' ? undefined : ['1', 'true', 'yes'].includes(v.toLowerCase()));

/**
 * MySQL 8 signs in with caching_sha2_password, which sometimes needs the server's RSA key.
 * On localhost it's fine to fetch it because nothing leaves the machine. For a database on
 * another server, turn on TLS (DB_SSL=true) instead so the password never crosses the network
 * in a readable form. DB_ALLOW_PUBLIC_KEY_RETRIEVAL lets you override this.
 */
function dbSecurity(host: string) {
  const isLocal = ['localhost', '127.0.0.1', '::1'].includes(host.toLowerCase());
  const useSsl = bool(process.env.DB_SSL) ?? false;
  const ssl = useSsl
    ? {
        // DB_SSL_CA points at the server's CA certificate. Without it the certificate is still checked,
        // unless DB_SSL_VERIFY=false (only do that for a self-signed certificate on a trusted network).
        ...(process.env.DB_SSL_CA ? { ca: fs.readFileSync(path.resolve(__dirname, '../..', process.env.DB_SSL_CA), 'utf8') } : {}),
        rejectUnauthorized: bool(process.env.DB_SSL_VERIFY) ?? true,
      }
    : undefined;
  const allowPublicKeyRetrieval = bool(process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL) ?? (isLocal && !useSsl);
  return { ...(ssl ? { ssl } : {}), allowPublicKeyRetrieval };
}

const dbHost = required('DB_HOST', 'localhost');

export const env = {
  port: Number(process.env.PORT ?? 4000),
  db: {
    host: dbHost,
    port: Number(process.env.DB_PORT ?? 3306),
    user: required('DB_USER', 'root'),
    password: process.env.DB_PASSWORD ?? '',
    database: required('DB_NAME', 'cpstl_ims'),
<<<<<<< Updated upstream
    ...dbSecurity(dbHost),
=======
    allowPublicKeyRetrieval: process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL === 'true',
>>>>>>> Stashed changes
  },
  jwtSecret: required('JWT_SECRET'),
  jwtExpiresHours: Number(process.env.JWT_EXPIRES_HOURS ?? 10),
  corsOrigin: (process.env.CORS_ORIGIN ?? 'http://localhost:5173').split(','),
  schedulerIntervalSeconds: Number(process.env.SCHEDULER_INTERVAL_SECONDS ?? 30),
};
