import fs from 'fs';
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';
import initSqlJs from 'sql.js';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

function resolveDbFilePath() {
  const configured = String(process.env.SQLITE_DB_PATH || '').trim();
  if (!configured) {
    return path.join(__dirname, 'seva_foundation.sqlite');
  }
  const resolved = path.resolve(projectRoot, configured);
  const allowedBase = projectRoot + path.sep;
  if (!resolved.startsWith(allowedBase) && resolved !== projectRoot) {
    throw new Error('SQLITE_DB_PATH must resolve inside the project directory.');
  }
  return resolved;
}

const DB_FILE_PATH = resolveDbFilePath();
const SCHEMA_FILE_PATH = path.join(__dirname, 'schema.sql');

let SQL = null;
let dbInstance = null;
let inTransaction = false;

function normalizeParams(params = []) {
  return params.map((v) => (v === undefined ? null : v));
}

export function saveDatabase() {
  if (!dbInstance) return;
  fs.mkdirSync(path.dirname(DB_FILE_PATH), { recursive: true });
  const data = dbInstance.export();
  const tmpPath = `${DB_FILE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, Buffer.from(data));
  fs.renameSync(tmpPath, DB_FILE_PATH);
}

export async function initDatabase() {
  if (dbInstance) return dbInstance;

  const wasmDir = path.dirname(require.resolve('sql.js'));

  SQL = await initSqlJs({
    locateFile: (file) => path.join(wasmDir, file),
  });

  if (fs.existsSync(DB_FILE_PATH)) {
    const fileBuffer = fs.readFileSync(DB_FILE_PATH);
    dbInstance = new SQL.Database(new Uint8Array(fileBuffer));
  } else {
    dbInstance = new SQL.Database();
  }

  dbInstance.run('PRAGMA foreign_keys = ON;');
  const schemaSql = fs.readFileSync(SCHEMA_FILE_PATH, 'utf8');
  dbInstance.exec(schemaSql);
  saveDatabase();
  return dbInstance;
}

function getDb() {
  if (!dbInstance) {
    throw new Error('Database has not been initialized. Call initDatabase() first.');
  }
  return dbInstance;
}

export function all(sql, params = []) {
  const db = getDb();
  const stmt = db.prepare(sql);
  try {
    stmt.bind(normalizeParams(params));
    const rows = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject());
    }
    return rows;
  } finally {
    stmt.free();
  }
}

export function get(sql, params = []) {
  const rows = all(sql, params);
  return rows.length > 0 ? rows[0] : null;
}

export function run(sql, params = []) {
  const db = getDb();
  const stmt = db.prepare(sql);
  try {
    stmt.bind(normalizeParams(params));
    stmt.step();
  } finally {
    stmt.free();
  }

  const lastRow = get('SELECT last_insert_rowid() AS id, changes() AS changes');
  if (!inTransaction) {
    saveDatabase();
  }
  return {
    lastInsertRowid: Number(lastRow?.id || 0),
    changes: Number(lastRow?.changes || 0),
  };
}

export function transaction(fn) {
  const db = getDb();
  if (inTransaction) {
    return fn();
  }
  inTransaction = true;
  db.run('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    db.run('COMMIT;');
    inTransaction = false;
    saveDatabase();
    return result;
  } catch (err) {
    try {
      db.run('ROLLBACK;');
    } catch {
      // Ignore rollback failure
    }
    inTransaction = false;
    throw err;
  }
}

export function generateNextCode(table, column, prefix) {
  const year = new Date().getFullYear();
  const head = `${prefix}-${year}-`;
  const rows = all(`SELECT ${column} AS code FROM ${table} WHERE ${column} LIKE ?`, [`${head}%`]);
  let maxSeq = 0;
  for (const row of rows) {
    const code = String(row.code || '');
    if (code.startsWith(head)) {
      const seq = Number.parseInt(code.slice(head.length), 10);
      if (Number.isInteger(seq) && seq > maxSeq) {
        maxSeq = seq;
      }
    }
  }
  return `${head}${String(maxSeq + 1).padStart(4, '0')}`;
}

export function getDatabaseFilePath() {
  return DB_FILE_PATH;
}

export function closeDatabase() {
  if (dbInstance) {
    saveDatabase();
    dbInstance.close();
    dbInstance = null;
  }
}

// Allow standalone initialization via `npm run init-db`
if (process.argv.includes('--init')) {
  initDatabase()
    .then(() => {
      const tables = all("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
      console.log(`SQLite database ready at ${DB_FILE_PATH}`);
      console.log(`Tables verified (${tables.length}): ${tables.map((t) => t.name).join(', ')}`);
      closeDatabase();
    })
    .catch((err) => {
      console.error('Failed to initialize SQLite database:', err);
      process.exit(1);
    });
}
