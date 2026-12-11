import { readFile } from 'node:fs/promises';
import pg from 'pg';

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  const apiCheck = process.argv[2] === '--api-check';
  const expectedRole = apiCheck ? 'anket_api' : 'anket_migrator';
  const { rows: [roles] } = await client.query(`
    SELECT current_user = $1 AND count(*) = 2
           AND bool_and(rolcanlogin AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls))
           AND NOT EXISTS (
             SELECT FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.member
             WHERE r.rolname IN ('anket_api', 'anket_migrator')
           ) AS valid
    FROM pg_roles WHERE rolname IN ('anket_api', 'anket_migrator')
  `, [expectedRole]);
  if (!roles.valid) throw new Error('Göç ve API için ayrı, yetkileri kısıtlı roller gerekli.');
  if (!apiCheck && process.argv[2] !== '--check') {
    const grants = await readFile(new URL('./db-grants.sql', import.meta.url), 'utf8');
    await client.query(grants);
  }
} finally {
  await client.end();
}
