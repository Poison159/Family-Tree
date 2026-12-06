import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { db, initDb, projectRoot, uploadsDir } from './db.js';
import { seedIfEmpty } from './seed.js';

fs.mkdirSync(uploadsDir, { recursive: true });
initDb();
seedIfEmpty();

const app = express();
app.use(express.json());

app.use(
  '/uploads',
  express.static(uploadsDir, {
    maxAge: '1h',
    setHeaders(res) {
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    },
  })
);

const storage = multer.diskStorage({
  destination(_req, _file, cb) {
    cb(null, uploadsDir);
  },
  filename(_req, file, cb) {
    const safeExtension = path.extname(file.originalname || '').toLowerCase().slice(0, 12);
    cb(null, `${Date.now()}-${randomUUID()}${safeExtension}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 100 * 1024 * 1024, files: 12 },
  fileFilter(_req, file, cb) {
    if (file.mimetype.startsWith('image/') || file.mimetype.startsWith('video/')) {
      cb(null, true);
      return;
    }
    cb(new Error('Only image and video files are supported.'));
  },
});

function mapMedia(row) {
  return {
    id: Number(row.id),
    personId: Number(row.personId),
    filename: row.filename,
    originalName: row.originalName,
    mimeType: row.mimeType,
    mediaType: row.mediaType,
    createdAt: row.createdAt,
    url: `/uploads/${row.filename}`,
  };
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/tree', (_req, res) => {
  const people = db
    .prepare(
      `SELECT id, name, gender, birth_date AS birthDate, death_date AS deathDate, bio, avatar
       FROM people ORDER BY id`
    )
    .all();

  const media = db
    .prepare(
      `SELECT id, person_id AS personId, filename, original_name AS originalName,
              mime_type AS mimeType, media_type AS mediaType, created_at AS createdAt
       FROM media ORDER BY datetime(created_at) DESC, id DESC`
    )
    .all()
    .map(mapMedia);

  const mediaByPerson = new Map();
  for (const item of media) {
    if (!mediaByPerson.has(item.personId)) mediaByPerson.set(item.personId, []);
    mediaByPerson.get(item.personId).push(item);
  }

  const marriages = db
    .prepare(
      `SELECT id, person1_id AS person1Id, person2_id AS person2Id,
              start_date AS startDate, end_date AS endDate, status
       FROM marriages ORDER BY id`
    )
    .all();

  const parentChild = db
    .prepare(
      `SELECT id, parent_id AS parentId, child_id AS childId,
              relationship_type AS relationshipType
       FROM parent_child ORDER BY id`
    )
    .all();

  const sectionOffsets = db
    .prepare('SELECT unit_key AS unitKey, dx, dy FROM section_offsets')
    .all()
    .map((row) => ({
      unitKey: row.unitKey,
      dx: Number(row.dx),
      dy: Number(row.dy),
    }));

  const personOffsets = db
    .prepare('SELECT person_id AS personId, dx, dy FROM person_offsets')
    .all()
    .map((row) => ({
      personId: Number(row.personId),
      dx: Number(row.dx),
      dy: Number(row.dy),
    }));

  const settings = db
    .prepare('SELECT family_name AS familyName, icon, primary_color AS primaryColor, secondary_color AS secondaryColor, tertiary_color AS tertiaryColor FROM family_settings WHERE id = 1')
    .get() ?? { familyName: 'Mokoena Family Tree', icon: 'M', primaryColor: '#14382c', secondaryColor: '#2f6d5a', tertiaryColor: '#b8863b' };

  res.json({
    settings,
    people: people.map((person) => ({
      ...person,
      id: Number(person.id),
      media: mediaByPerson.get(Number(person.id)) ?? [],
    })),
    marriages: marriages.map((marriage) => ({
      ...marriage,
      id: Number(marriage.id),
      person1Id: Number(marriage.person1Id),
      person2Id: Number(marriage.person2Id),
    })),
    parentChild: parentChild.map((link) => ({
      ...link,
      id: Number(link.id),
      parentId: Number(link.parentId),
      childId: Number(link.childId),
    })),
    sectionOffsets,
    personOffsets,
  });
});

function cleanText(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

const MARRIAGE_STATUSES = ['married', 'divorced', 'separated', 'widowed'];
const PARENT_RELATIONSHIP_TYPES = ['biological', 'adoptive', 'step', 'guardian', 'foster'];

function cleanMarriageStatus(value) {
  return MARRIAGE_STATUSES.includes(value) ? value : 'married';
}

function cleanRelationshipType(value) {
  return PARENT_RELATIONSHIP_TYPES.includes(value) ? value : 'biological';
}

app.post('/api/people', (req, res) => {
  const body = req.body ?? {};
  const name = cleanText(body.name);

  if (!name) {
    res.status(400).json({ error: 'A name is required.' });
    return;
  }

  const gender = ['male', 'female', 'other'].includes(body.gender) ? body.gender : 'other';
  const birthDate = cleanText(body.birthDate);
  const deathDate = cleanText(body.deathDate);
  const bio = cleanText(body.bio);
  const startDate = cleanText(body.startDate);
  const relationshipType = cleanRelationshipType(body.relationshipType);
  const marriageStatus = cleanMarriageStatus(body.status);
  const relationship = ['child', 'spouse', 'parent'].includes(body.relationship)
    ? body.relationship
    : null;
  const relativeId = body.relativeId == null ? null : Number(body.relativeId);

  if (relationship && !Number.isInteger(relativeId)) {
    res.status(400).json({ error: 'Choose a family member to attach the branch to.' });
    return;
  }

  if (relationship) {
    const relative = db.prepare('SELECT id FROM people WHERE id = ?').get(relativeId);
    if (!relative) {
      res.status(404).json({ error: 'Family member not found.' });
      return;
    }
  }

  const insertPerson = db.prepare(
    `INSERT INTO people (name, gender, birth_date, death_date, bio, avatar)
     VALUES (?, ?, ?, ?, ?, NULL)`
  );
  const insertMarriage = db.prepare(
    `INSERT INTO marriages (person1_id, person2_id, start_date, end_date, status)
     VALUES (?, ?, ?, NULL, ?)`
  );
  const insertParentChild = db.prepare(
    `INSERT OR IGNORE INTO parent_child (parent_id, child_id, relationship_type)
     VALUES (?, ?, ?)`
  );

  db.exec('BEGIN');
  try {
    const result = insertPerson.run(name, gender, birthDate, deathDate, bio);
    const personId = Number(result.lastInsertRowid);

    if (relationship === 'spouse') {
      insertMarriage.run(relativeId, personId, startDate, marriageStatus);
    } else if (relationship === 'child') {
      const parentIds = new Set([relativeId]);
      const spouseRows = db
        .prepare('SELECT person1_id AS person1Id, person2_id AS person2Id FROM marriages WHERE person1_id = ? OR person2_id = ?')
        .all(relativeId, relativeId);

      for (const row of spouseRows) {
        const first = Number(row.person1Id);
        const second = Number(row.person2Id);
        parentIds.add(first === relativeId ? second : first);
      }

      for (const parentId of parentIds) {
        insertParentChild.run(parentId, personId, relationshipType);
      }
    } else if (relationship === 'parent') {
      insertParentChild.run(personId, relativeId, relationshipType);
    }

    db.exec('COMMIT');

    res.status(201).json({
      id: personId,
      name,
      gender,
      birthDate,
      deathDate,
      bio,
      avatar: null,
      media: [],
    });
  } catch (error) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: error.message || 'Could not add the family member.' });
  }
});

app.put('/api/people/:id', (req, res) => {
  const personId = Number(req.params.id);
  if (!Number.isInteger(personId) || personId <= 0) {
    res.status(400).json({ error: 'Invalid person.' });
    return;
  }

  const existing = db.prepare('SELECT id FROM people WHERE id = ?').get(personId);
  if (!existing) {
    res.status(404).json({ error: 'Person not found.' });
    return;
  }

  const body = req.body ?? {};
  const name = cleanText(body.name);
  if (!name) {
    res.status(400).json({ error: 'A name is required.' });
    return;
  }

  const gender = ['male', 'female', 'other'].includes(body.gender) ? body.gender : 'other';
  const birthDate = cleanText(body.birthDate);
  const deathDate = cleanText(body.deathDate);
  const bio = cleanText(body.bio);
  const avatar = typeof body.avatar === 'string' && body.avatar.trim() ? body.avatar.trim() : null;

  db.prepare(
    `UPDATE people
     SET name = ?, gender = ?, birth_date = ?, death_date = ?, bio = ?, avatar = ?
     WHERE id = ?`
  ).run(name, gender, birthDate, deathDate, bio, avatar, personId);

  res.json({ id: personId, name, gender, birthDate, deathDate, bio, avatar });
});

app.put('/api/marriages/:id', (req, res) => {
  const marriageId = Number(req.params.id);
  if (!Number.isInteger(marriageId) || marriageId <= 0) {
    res.status(400).json({ error: 'Invalid marriage.' });
    return;
  }

  const existing = db.prepare('SELECT id FROM marriages WHERE id = ?').get(marriageId);
  if (!existing) {
    res.status(404).json({ error: 'Marriage not found.' });
    return;
  }

  const body = req.body ?? {};
  const startDate = cleanText(body.startDate);
  const endDate = cleanText(body.endDate);
  const status = cleanMarriageStatus(body.status);

  db.prepare('UPDATE marriages SET start_date = ?, end_date = ?, status = ? WHERE id = ?').run(
    startDate,
    endDate,
    status,
    marriageId
  );

  res.json({ id: marriageId, startDate, endDate, status });
});

app.put('/api/parent-child/:id', (req, res) => {
  const linkId = Number(req.params.id);
  if (!Number.isInteger(linkId) || linkId <= 0) {
    res.status(400).json({ error: 'Invalid parent relationship.' });
    return;
  }

  const existing = db.prepare('SELECT id FROM parent_child WHERE id = ?').get(linkId);
  if (!existing) {
    res.status(404).json({ error: 'Parent relationship not found.' });
    return;
  }

  const relationshipType = cleanRelationshipType(req.body?.relationshipType);
  db.prepare('UPDATE parent_child SET relationship_type = ? WHERE id = ?').run(
    relationshipType,
    linkId
  );

  res.json({ id: linkId, relationshipType });
});

app.put('/api/settings', (req, res) => {
  const body = req.body ?? {};
  const familyName = cleanText(body.familyName) || 'Mokoena Family Tree';
  const icon = (typeof body.icon === 'string' && body.icon.trim() ? body.icon.trim() : 'M').slice(0, 8);
  const isHex = (v, fallback) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.trim()) ? v.trim() : fallback);
  const primaryColor = isHex(body.primaryColor, '#14382c');
  const secondaryColor = isHex(body.secondaryColor, '#2f6d5a');
  const tertiaryColor = isHex(body.tertiaryColor, '#b8863b');

  db.prepare(
    `INSERT INTO family_settings (id, family_name, icon, primary_color, secondary_color, tertiary_color) VALUES (1, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET family_name = excluded.family_name, icon = excluded.icon, primary_color = excluded.primary_color, secondary_color = excluded.secondary_color, tertiary_color = excluded.tertiary_color`
  ).run(familyName, icon, primaryColor, secondaryColor, tertiaryColor);

  res.json({ familyName, icon, primaryColor, secondaryColor, tertiaryColor });
});

function deletePeopleByIds(rawIds) {
  const ids = [
    ...new Set(
      (Array.isArray(rawIds) ? rawIds : [])
        .map((id) => Number(id))
        .filter((id) => Number.isInteger(id) && id > 0)
    ),
  ];

  if (ids.length === 0) return [];

  const placeholders = ids.map(() => '?').join(',');
  const rows = db
    .prepare(`SELECT id, avatar FROM people WHERE id IN (${placeholders})`)
    .all(...ids);
  const existing = rows.map((row) => Number(row.id));

  if (existing.length === 0) return [];

  const existingPlaceholders = existing.map(() => '?').join(',');
  const mediaRows = db
    .prepare(`SELECT filename FROM media WHERE person_id IN (${existingPlaceholders})`)
    .all(...existing);

  const filesToRemove = new Set();
  for (const row of mediaRows) {
    if (row.filename) filesToRemove.add(path.basename(row.filename));
  }
  for (const row of rows) {
    if (typeof row.avatar === 'string' && row.avatar) {
      filesToRemove.add(path.basename(row.avatar));
    }
  }

  db.exec('BEGIN');
  try {
    db.prepare(`DELETE FROM people WHERE id IN (${existingPlaceholders})`).run(...existing);
    db.prepare(`DELETE FROM section_offsets WHERE unit_key IN (${existingPlaceholders})`).run(
      ...existing.map((id) => String(id))
    );
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }

  for (const filename of filesToRemove) {
    fs.rm(path.join(uploadsDir, filename), { force: true }, () => {});
  }

  return existing;
}

app.delete('/api/people/:id', (req, res) => {
  const personId = Number(req.params.id);

  if (!Number.isInteger(personId) || personId <= 0) {
    res.status(400).json({ error: 'Invalid person.' });
    return;
  }

  try {
    const deleted = deletePeopleByIds([personId]);
    if (deleted.length === 0) {
      res.status(404).json({ error: 'Person not found.' });
      return;
    }
    res.json({ deleted });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Could not delete the person.' });
  }
});

app.post('/api/people/delete', (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];

  if (ids.length === 0) {
    res.status(400).json({ error: 'Choose at least one person to delete.' });
    return;
  }

  try {
    const deleted = deletePeopleByIds(ids);
    res.json({ deleted });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Could not delete the branch.' });
  }
});

app.put('/api/section-offsets/:key', (req, res) => {
  const unitKey = String(req.params.key || '');
  const dx = Number(req.body?.dx);
  const dy = Number(req.body?.dy);

  if (!unitKey || !Number.isFinite(dx) || !Number.isFinite(dy)) {
    res.status(400).json({ error: 'Invalid section position.' });
    return;
  }

  db.prepare(
    `INSERT INTO section_offsets (unit_key, dx, dy) VALUES (?, ?, ?)
     ON CONFLICT(unit_key) DO UPDATE SET dx = excluded.dx, dy = excluded.dy`
  ).run(unitKey, dx, dy);

  res.json({ ok: true, unitKey, dx, dy });
});

app.delete('/api/section-offsets', (_req, res) => {
  db.prepare('DELETE FROM section_offsets').run();
  res.json({ ok: true });
});

app.put('/api/person-offsets/:id', (req, res) => {
  const personId = Number(req.params.id);
  const dx = Number(req.body?.dx);
  const dy = Number(req.body?.dy);

  if (!Number.isInteger(personId) || !Number.isFinite(dx) || !Number.isFinite(dy)) {
    res.status(400).json({ error: 'Invalid card position.' });
    return;
  }

  const person = db.prepare('SELECT id FROM people WHERE id = ?').get(personId);
  if (!person) {
    res.status(404).json({ error: 'Person not found.' });
    return;
  }

  db.prepare(
    `INSERT INTO person_offsets (person_id, dx, dy) VALUES (?, ?, ?)
     ON CONFLICT(person_id) DO UPDATE SET dx = excluded.dx, dy = excluded.dy`
  ).run(personId, dx, dy);

  res.json({ ok: true, personId, dx, dy });
});

app.delete('/api/person-offsets', (_req, res) => {
  db.prepare('DELETE FROM person_offsets').run();
  res.json({ ok: true });
});

app.post('/api/people/:id/media', upload.array('files', 12), (req, res) => {
  const personId = Number(req.params.id);
  const person = db.prepare('SELECT id FROM people WHERE id = ?').get(personId);

  if (!person) {
    for (const file of req.files ?? []) {
      fs.rm(file.path, { force: true }, () => {});
    }
    res.status(404).json({ error: 'Person not found.' });
    return;
  }

  const files = req.files ?? [];
  if (files.length === 0) {
    res.status(400).json({ error: 'No files were uploaded.' });
    return;
  }

  const insert = db.prepare(
    `INSERT INTO media (person_id, filename, original_name, mime_type, media_type)
     VALUES (?, ?, ?, ?, ?)`
  );

  const created = [];
  for (const file of files) {
    const mediaType = file.mimetype.startsWith('video/') ? 'video' : 'image';
    const result = insert.run(personId, file.filename, file.originalname, file.mimetype, mediaType);
    created.push(
      mapMedia({
        id: result.lastInsertRowid,
        personId,
        filename: file.filename,
        originalName: file.originalname,
        mimeType: file.mimetype,
        mediaType,
        createdAt: new Date().toISOString(),
      })
    );
  }

  res.status(201).json({ media: created });
});

app.put('/api/media/:id', (req, res) => {
  const mediaId = Number(req.params.id);
  if (!Number.isInteger(mediaId) || mediaId <= 0) {
    res.status(400).json({ error: 'Invalid media item.' });
    return;
  }
  const row = db
    .prepare(
      `SELECT id, person_id AS personId, filename, original_name AS originalName,
              mime_type AS mimeType, media_type AS mediaType, created_at AS createdAt
       FROM media WHERE id = ?`
    )
    .get(mediaId);
  if (!row) {
    res.status(404).json({ error: 'Media not found.' });
    return;
  }
  const originalName = cleanText(req.body?.originalName);
  if (!originalName) {
    res.status(400).json({ error: 'A name is required.' });
    return;
  }
  db.prepare('UPDATE media SET original_name = ? WHERE id = ?').run(originalName, mediaId);
  res.json({ media: mapMedia({ ...row, originalName }) });
});

app.delete('/api/media/:id', (req, res) => {
  const mediaId = Number(req.params.id);
  if (!Number.isInteger(mediaId) || mediaId <= 0) {
    res.status(400).json({ error: 'Invalid media item.' });
    return;
  }
  const row = db.prepare('SELECT id, filename FROM media WHERE id = ?').get(mediaId);
  if (!row) {
    res.status(404).json({ error: 'Media not found.' });
    return;
  }
  db.prepare('DELETE FROM media WHERE id = ?').run(mediaId);
  if (row.filename) {
    fs.rm(path.join(uploadsDir, path.basename(row.filename)), { force: true }, () => {});
  }
  res.json({ ok: true, id: mediaId });
});

const distDir = path.join(projectRoot, 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.use((error, _req, res, _next) => {
  const status = error instanceof multer.MulterError ? 400 : 500;
  res.status(status).json({ error: error.message || 'Unexpected server error.' });
});

const port = Number(process.env.PORT) || 4000;
app.listen(port, () => {
  console.log(`Family tree API listening on http://localhost:${port}`);
});
