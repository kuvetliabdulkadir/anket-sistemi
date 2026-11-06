// 1. adım: canlı veritabanının yapısını ve SQL dosyalarındaki Türkçe yorumları okur,
// hepsini bir JSON dosyasına yazar. Salt okuma; veritabanına hiçbir şey yazmaz.
// Kullanım: node --env-file=.env tools/db-doc/1-dump.cjs <cikti.json>
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
// Betik backend-nest kökünden çalıştırılır (npm run docs:db).
const SQL_DIR = path.join(process.cwd(), 'src', 'db', 'sql');

// ---------- 1) SQL dosyalarından yorumları çıkar ----------
const colNote = {};   // "sema.tablo.kolon" -> yorum
const tableNote = {}; // "sema.tablo" -> tablo üstündeki açıklama
const enumNote = {};  // "sema.tip" -> yorum
const KW = /^(CHECK|UNIQUE|PRIMARY|FOREIGN|CONSTRAINT|EXCLUDE|LIKE)\b/i;

for (const f of fs.readdirSync(SQL_DIR).filter((x) => x.endsWith('.sql')).sort()) {
  const lines = fs.readFileSync(path.join(SQL_DIR, f), 'utf8').split(/\r?\n/);
  let cur = null;
  let pre = [];
  for (const raw of lines) {
    const line = raw.trimEnd();
    const m = line.match(/^CREATE TABLE (?:IF NOT EXISTS )?([a-z_]+)\.([a-z_]+)\s*\(/i);
    if (m) {
      cur = `${m[1]}.${m[2]}`;
      // Tablo acıklaması: CREATE TABLE satırının sonundaki yorum, yoksa üstündeki yorum bloğu.
      const satirSonu = line.match(/--\s*(.+)$/);
      if (satirSonu) tableNote[cur] = satirSonu[1].trim();
      else if (pre.length) tableNote[cur] = pre.join(' ');
      pre = [];
      continue;
    }
    const e = line.match(/^CREATE TYPE ([a-z_]+)\.([a-z_]+) AS ENUM/i);
    if (e) {
      const c = line.match(/--\s*(.+)$/);
      if (c) enumNote[`${e[1]}.${e[2]}`] = c[1].trim();
      pre = [];
      continue;
    }
    if (cur) {
      if (/^\);/.test(line)) { cur = null; continue; }
      const c = line.match(/--\s*(.+)$/);
      const body = line.replace(/--.*$/, '').trim();
      const name = (body.match(/^([a-z_][a-z0-9_]*)/) || [])[1];
      if (c && name && !KW.test(body)) colNote[`${cur}.${name}`] = c[1].trim();
      continue;
    }
    // tablo üstündeki yorum bloğu
    const only = line.match(/^--\s?(.*)$/);
    if (only) {
      const t = only[1].trim();
      if (t && !/^-+$/.test(t)) pre.push(t); else pre = [];
    } else if (line.trim() === '') { /* boş satır bloğu bozmaz */ } else pre = [];
  }
}

// ---------- 2) Canlı veritabanını oku ----------
const SCHEMAS = ['sys', 'org', 'iam', 'people', 'survey', 'dist', 'resp', 'report', 'act', 'audit'];
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const q = (s, p) => pool.query(s, p).then((r) => r.rows);

(async () => {
  const enums = await q(`
    SELECT n.nspname sch, t.typname nm, string_agg(e.enumlabel, ', ' ORDER BY e.enumsortorder) vals
      FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace
      JOIN pg_enum e ON e.enumtypid=t.oid
     WHERE n.nspname = ANY($1) GROUP BY 1,2 ORDER BY 1,2`, [SCHEMAS]);

  const tables = await q(`
    SELECT table_schema sch, table_name nm FROM information_schema.tables
     WHERE table_schema = ANY($1) AND table_type='BASE TABLE' ORDER BY 1,2`, [SCHEMAS]);

  const cols = await q(`
    SELECT table_schema sch, table_name tbl, ordinal_position pos, column_name nm,
           format_type(a.atttypid, a.atttypmod) typ, is_nullable nullable, column_default dflt
      FROM information_schema.columns c
      JOIN pg_attribute a ON a.attrelid = (quote_ident(c.table_schema)||'.'||quote_ident(c.table_name))::regclass
                         AND a.attname = c.column_name
     WHERE table_schema = ANY($1) ORDER BY 1,2,3`, [SCHEMAS]);

  const cons = await q(`
    SELECT n.nspname sch, cl.relname tbl, c.conname nm, c.contype typ,
           pg_get_constraintdef(c.oid) def
      FROM pg_constraint c JOIN pg_class cl ON cl.oid=c.conrelid
      JOIN pg_namespace n ON n.oid=cl.relnamespace
     WHERE n.nspname = ANY($1) ORDER BY 1,2,4,3`, [SCHEMAS]);

  const idx = await q(`
    SELECT schemaname sch, tablename tbl, indexname nm, indexdef def
      FROM pg_indexes WHERE schemaname = ANY($1) ORDER BY 1,2,3`, [SCHEMAS]);

  const funcs = await q(`
    SELECT n.nspname sch, p.proname nm, pg_get_function_arguments(p.oid) args,
           pg_get_function_result(p.oid) ret, p.prokind kind
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
     WHERE n.nspname = ANY($1) ORDER BY 1,2`, [SCHEMAS]);

  const trigs = await q(`
    SELECT n.nspname sch, cl.relname tbl, t.tgname nm,
           pg_get_triggerdef(t.oid) def
      FROM pg_trigger t JOIN pg_class cl ON cl.oid=t.tgrelid
      JOIN pg_namespace n ON n.oid=cl.relnamespace
     WHERE n.nspname = ANY($1) AND NOT t.tgisinternal ORDER BY 1,2,3`, [SCHEMAS]);

  const dbcol = await q(`
    SELECT n.nspname sch, cl.relname tbl, a.attname nm, col_description(cl.oid, a.attnum) note
      FROM pg_class cl JOIN pg_namespace n ON n.oid=cl.relnamespace
      JOIN pg_attribute a ON a.attrelid=cl.oid AND a.attnum>0 AND NOT a.attisdropped
     WHERE n.nspname = ANY($1) AND cl.relkind='r' AND col_description(cl.oid, a.attnum) IS NOT NULL`, [SCHEMAS]);
  const dbtbl = await q(`
    SELECT n.nspname sch, cl.relname nm, obj_description(cl.oid) note
      FROM pg_class cl JOIN pg_namespace n ON n.oid=cl.relnamespace
     WHERE n.nspname = ANY($1) AND cl.relkind='r' AND obj_description(cl.oid) IS NOT NULL`, [SCHEMAS]);
  // Veritabanındaki yorum, SQL dosyasındaki eski yorumu EZER (014/016 ile güncellenenler).
  dbcol.forEach((r) => { colNote[`${r.sch}.${r.tbl}.${r.nm}`] = r.note; });
  dbtbl.forEach((r) => { tableNote[`${r.sch}.${r.nm}`] = r.note; });

  await pool.end();
  fs.writeFileSync(
    process.argv[2],
    JSON.stringify({ enums, tables, cols, cons, idx, funcs, trigs, colNote, tableNote, enumNote }, null, 1),
  );
  console.log('tablolar:', tables.length, '| kolonlar:', cols.length, '| enum:', enums.length,
    '| kisit:', cons.length, '| indeks:', idx.length, '| fonksiyon:', funcs.length, '| tetikleyici:', trigs.length);
  console.log('kolon yorumu bulunan:', Object.keys(colNote).length, '| tablo yorumu:', Object.keys(tableNote).length);
})().catch((e) => { console.error(e.message); process.exit(1); });
