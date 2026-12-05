import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const projectRoot = path.resolve(__dirname, '..');
export const uploadsDir = path.join(projectRoot, 'uploads');

export const db = new DatabaseSync(path.join(projectRoot, 'family-tree.db'));

db.exec('PRAGMA foreign_keys = ON;');

export function initDb() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS people (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      gender TEXT,
      birth_date TEXT,
      death_date TEXT,
      bio TEXT,
      avatar TEXT
    );

    CREATE TABLE IF NOT EXISTS marriages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      person1_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
      person2_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
      start_date TEXT,
      end_date TEXT,
      status TEXT NOT NULL DEFAULT 'married'
    );

    CREATE TABLE IF NOT EXISTS parent_child (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      parent_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
      child_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
      relationship_type TEXT NOT NULL DEFAULT 'biological',
      UNIQUE(parent_id, child_id)
    );

    CREATE TABLE IF NOT EXISTS media (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
      filename TEXT NOT NULL,
      original_name TEXT,
      mime_type TEXT,
      media_type TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS section_offsets (
      unit_key TEXT PRIMARY KEY,
      dx REAL NOT NULL DEFAULT 0,
      dy REAL NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS person_offsets (
      person_id INTEGER PRIMARY KEY REFERENCES people(id) ON DELETE CASCADE,
      dx REAL NOT NULL DEFAULT 0,
      dy REAL NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS family_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      family_name TEXT NOT NULL DEFAULT 'Mokoena Family Tree',
      icon TEXT NOT NULL DEFAULT 'M'
    );

    CREATE INDEX IF NOT EXISTS idx_media_person ON media(person_id);
  `);

  const cols = db.prepare(`PRAGMA table_info(family_settings)`).all().map((r) => r.name);
  if (!cols.includes('primary_color')) db.exec(`ALTER TABLE family_settings ADD COLUMN primary_color TEXT NOT NULL DEFAULT '#14382c'`);
  if (!cols.includes('secondary_color')) db.exec(`ALTER TABLE family_settings ADD COLUMN secondary_color TEXT NOT NULL DEFAULT '#2f6d5a'`);
  if (!cols.includes('tertiary_color')) db.exec(`ALTER TABLE family_settings ADD COLUMN tertiary_color TEXT NOT NULL DEFAULT '#b8863b'`);

  const marriageCols = db.prepare(`PRAGMA table_info(marriages)`).all().map((r) => r.name);
  if (!marriageCols.includes('status')) {
    db.exec(`ALTER TABLE marriages ADD COLUMN status TEXT NOT NULL DEFAULT 'married'`);
  }

  const parentChildCols = db.prepare(`PRAGMA table_info(parent_child)`).all().map((r) => r.name);
  if (!parentChildCols.includes('relationship_type')) {
    db.exec(`ALTER TABLE parent_child ADD COLUMN relationship_type TEXT NOT NULL DEFAULT 'biological'`);
  }

  db.prepare(
    `INSERT OR IGNORE INTO family_settings (id, family_name, icon) VALUES (1, 'Mokoena Family Tree', 'M')`
  ).run();
}
