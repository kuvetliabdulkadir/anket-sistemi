// Yalnız yalıtılmış test kurulumunda, API konteynerinde stdin üzerinden çalıştırılır.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { sql } from 'kysely';
import { createDatabase } from './dist/db/kysely.js';
import { requestContext, bindTenant, runAsSystem } from './dist/db/tenant-context.js';

const url = process.env.DATABASE_URL;
const client = new Client({ connectionString: url });
await client.connect();
try {
  await client.query('BEGIN');
  const { rows: [role] } = await client.query(`
    SELECT current_user AS name, row_security_active('sys.tenants') AS active
  `);
  assert.equal(role.name, 'anket_api');
  assert.equal(role.active, true);
  const unprotected = await client.query(`
    SELECT oid::regclass AS name FROM pg_class
    WHERE relnamespace::regnamespace::text IN ('sys','iam','org','people','survey','dist','resp','report','act','audit')
      AND relkind IN ('r','p') AND oid <> 'iam.permissions'::regclass AND NOT row_security_active(oid)
  `);
  assert.deepEqual(unprotected.rows, []);
  const scope = (tenant) => client.query("SELECT set_config('anket.tenant', $1, true)", [tenant]);
  await scope('system');
  const { rows: [a, b] } = await client.query(
    "INSERT INTO sys.tenants(name,slug) VALUES ('A',$1),('B',$2) RETURNING id",
    [randomUUID(), randomUUID()],
  );
  await client.query("INSERT INTO sys.settings(tenant_id,key,value) VALUES ($1,'test','1'),($2,'test','2')", [a.id, b.id]);
  await client.query("INSERT INTO iam.users(tenant_id, name, email) VALUES ($1,'A',$3),($2,'B',$4)",
    [a.id, b.id, randomUUID()+'@test.invalid', randomUUID()+'@test.invalid']);
  await client.query("INSERT INTO iam.user_totp(user_id,secret_enc) SELECT id, 'x' FROM iam.users WHERE tenant_id IN ($1,$2)", [a.id,b.id]);
  const persons = new Map();
  for (const {id} of [a,b]) {
    const { rows: [unitType] } = await client.query(
      "INSERT INTO org.unit_types(tenant_id,code,name,icon) VALUES ($1,'rls','Test','folder') RETURNING id", [id]);
    const { rows: [unit] } = await client.query(
      "INSERT INTO org.units(tenant_id,type_id,name,code,path,depth) VALUES ($1,$2,'Test','RLS',$3,0) RETURNING id",
      [id, unitType.id, 'rls_'+id]);
    const { rows: [person] } = await client.query(
      "INSERT INTO people.persons(tenant_id,first_name,last_name,unit_id,source) VALUES ($1,'A','B',$2,'manual') RETURNING id",
      [id, unit.id]);
    persons.set(id, person.id);
    await client.query("INSERT INTO people.roles(tenant_id,code,name) VALUES ($1,'rls','Test')", [id]);
    await client.query("INSERT INTO people.person_roles(person_id,role_id) SELECT $1,id FROM people.roles WHERE tenant_id=$2 AND code='rls'", [person.id,id]);
  }
  await scope('');
  assert.equal((await client.query('SELECT * FROM sys.tenants')).rowCount, 0);
  assert.equal((await client.query('SELECT * FROM iam.user_totp')).rowCount, 0);
  assert.equal((await client.query('SELECT * FROM people.person_roles')).rowCount, 0);
  for (const {id} of [a,b]) {
    await scope(id);
    assert.deepEqual((await client.query('SELECT id FROM people.persons')).rows, [{id:persons.get(id)}]);
    assert.deepEqual((await client.query('SELECT person_id FROM people.person_roles')).rows, [{person_id:persons.get(id)}]);
    assert.deepEqual((await client.query('SELECT tenant_id FROM sys.settings')).rows, [{tenant_id:id}]);
    assert.equal((await client.query('SELECT * FROM iam.user_totp')).rowCount, 1);
    assert.equal((await client.query("UPDATE sys.settings SET value='3'")).rowCount, 1);
  }
  assert.equal((await client.query('DELETE FROM sys.settings WHERE tenant_id=$1', [a.id])).rowCount, 0);
  await client.query('SAVEPOINT before_person');
  await assert.rejects(client.query('UPDATE people.persons SET tenant_id=$1', [a.id]), {code:'42501'});
  await client.query('ROLLBACK TO before_person');
  await assert.rejects(client.query('UPDATE people.person_roles SET person_id=$1', [persons.get(a.id)]), {code:'42501'});
  await client.query('ROLLBACK TO before_person');
  assert.equal((await client.query('UPDATE iam.user_totp SET secret_enc=$1', ['y'])).rowCount, 1);
  await client.query('SAVEPOINT before_move');
  await assert.rejects(client.query("UPDATE sys.settings SET tenant_id=$1, key='moved'", [a.id]), {code:'42501'});
  await client.query('ROLLBACK TO before_move');
  await scope(a.id);
  assert.deepEqual((await client.query('SELECT secret_enc FROM iam.user_totp')).rows, [{secret_enc:Buffer.from('x')}]);
  await scope(b.id);
  await assert.rejects(client.query("INSERT INTO sys.settings(tenant_id,key,value) VALUES ($1,'bad','1')", [a.id]), {code:'42501'});
} finally {
  await client.query('ROLLBACK');
  await client.end();
}

// Tek fiziksel bağlantı, eşzamanlı istekler, kapsamsız sorgu (erişim yok) ve bir zamanlayıcı işi.
const db = await createDatabase(url, 1);
try {
  const read = async () => (await sql`SELECT current_setting('anket.tenant') AS scope`.execute(db)).rows[0].scope;
  const request = (id) => new Promise((resolve, reject) => requestContext(null, null, () => {
    bindTenant(id);
    read().then(resolve, reject);
  }));
  const ids = ['1','1','2','1','3','2','2'];
  assert.deepEqual(await Promise.all(ids.map(request)), ids);
  assert.equal(await read(), '');
  assert.equal((await sql`SELECT count(*)::int AS n FROM sys.tenants`.execute(db)).rows[0].n, 0);
  assert.equal(await runAsSystem(read), 'system');
  assert.equal(await runAsSystem(read), 'system');
  assert.equal(await request('2'), '2');
} finally {
  await db.destroy();
}
console.log('RLS OK');
