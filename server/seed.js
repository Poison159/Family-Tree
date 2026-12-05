import fs from 'node:fs';
import path from 'node:path';
import { db, uploadsDir } from './db.js';

const people = [
  {
    id: 1,
    name: 'Thabo Mokoena',
    gender: 'male',
    birthDate: '1942-03-14',
    bio: 'Founder of the family and a retired school principal from Soweto. Known for his Sunday braais and endless storytelling.',
  },
  {
    id: 2,
    name: 'Nomsa Mokoena',
    gender: 'female',
    birthDate: '1946-08-02',
    bio: 'Retired nurse, avid gardener and the keeper of the family recipes.',
  },
  {
    id: 3,
    name: 'Sipho Mokoena',
    gender: 'male',
    birthDate: '1968-05-11',
    bio: 'Eldest son, civil engineer and jazz record collector.',
  },
  {
    id: 4,
    name: 'Zanele Mokoena',
    gender: 'female',
    birthDate: '1970-11-23',
    bio: 'High-school maths teacher and community choir leader.',
  },
  {
    id: 5,
    name: 'Lerato Dlamini',
    gender: 'female',
    birthDate: '1972-02-09',
    bio: 'Graphic designer who runs a small print studio in Cape Town.',
  },
  {
    id: 6,
    name: 'David Dlamini',
    gender: 'male',
    birthDate: '1969-09-30',
    bio: 'Chef and co-owner of a family-run bistro in Woodstock.',
  },
  {
    id: 7,
    name: 'Andile Mokoena',
    gender: 'male',
    birthDate: '1975-07-18',
    bio: 'Youngest son, software developer and weekend trail runner.',
  },
  {
    id: 8,
    name: 'Palesa Mokoena',
    gender: 'female',
    birthDate: '1977-04-05',
    bio: 'Veterinarian with a soft spot for rescue dogs.',
  },
  {
    id: 9,
    name: 'Kagiso Mokoena',
    gender: 'male',
    birthDate: '1992-01-15',
    bio: 'Architect, married to Ayanda, and a doting father to Lesedi.',
  },
  {
    id: 10,
    name: 'Thandi Mokoena',
    gender: 'female',
    birthDate: '1995-06-27',
    bio: 'Documentary photographer travelling across the continent.',
  },
  {
    id: 11,
    name: 'Amara Dlamini',
    gender: 'female',
    birthDate: '1998-12-03',
    bio: "Illustrator and children's book author.",
  },
  {
    id: 12,
    name: 'Neo Mokoena',
    gender: 'male',
    birthDate: '2001-10-21',
    bio: 'Final-year engineering student and gifted guitarist.',
  },
  {
    id: 13,
    name: 'Tumi Mokoena',
    gender: 'female',
    birthDate: '2004-08-14',
    bio: 'Dancer and performing arts student.',
  },
  {
    id: 14,
    name: 'Ayanda Ndlovu',
    gender: 'female',
    birthDate: '1993-03-19',
    bio: 'Paediatric physiotherapist and open-water swimmer.',
  },
  {
    id: 15,
    name: 'Lesedi Mokoena',
    gender: 'female',
    birthDate: '2020-09-08',
    bio: 'The newest branch of the family, already obsessed with painting.',
  },
];

const marriages = [
  { person1Id: 1, person2Id: 2, startDate: '1965-12-04' },
  { person1Id: 3, person2Id: 4, startDate: '1990-04-21' },
  { person1Id: 5, person2Id: 6, startDate: '1996-09-14' },
  { person1Id: 7, person2Id: 8, startDate: '1999-11-06' },
  { person1Id: 9, person2Id: 14, startDate: '2018-03-10' },
];

const parentChild = [
  [1, 3], [2, 3],
  [1, 5], [2, 5],
  [1, 7], [2, 7],
  [3, 9], [4, 9],
  [3, 10], [4, 10],
  [5, 11], [6, 11],
  [7, 12], [8, 12],
  [7, 13], [8, 13],
  [9, 15], [14, 15],
];

const palettes = [
  ['#2f6d5a', '#87b38d'],
  ['#8a5a44', '#d7a77a'],
  ['#3b5f8a', '#94b8d8'],
  ['#7a4b6b', '#c79bb8'],
  ['#7d6a2f', '#d9c37a'],
  ['#356b6b', '#8fc4bd'],
  ['#8b3f3f', '#d99a8f'],
  ['#4b6340', '#a9c48f'],
];

function initials(name) {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');
}

function writeAvatar(person) {
  const [from, to] = palettes[(person.id - 1) % palettes.length];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="480" viewBox="0 0 480 480">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${from}"/>
      <stop offset="1" stop-color="${to}"/>
    </linearGradient>
    <radialGradient id="v" cx="0.5" cy="0.35" r="0.75">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.22"/>
      <stop offset="1" stop-color="#000000" stop-opacity="0.12"/>
    </radialGradient>
  </defs>
  <rect width="480" height="480" fill="url(#g)"/>
  <rect width="480" height="480" fill="url(#v)"/>
  <circle cx="240" cy="196" r="78" fill="#ffffff" opacity="0.16"/>
  <text x="240" y="272" font-family="Georgia, 'Times New Roman', serif" font-size="132" font-weight="600" fill="#fffdf8" text-anchor="middle">${initials(person.name)}</text>
</svg>`;

  const filename = `seed-${person.id}.svg`;
  fs.writeFileSync(path.join(uploadsDir, filename), svg, 'utf8');
  return filename;
}

export function seedIfEmpty() {
  const count = db.prepare('SELECT COUNT(*) AS count FROM people').get().count;
  if (Number(count) > 0) return;

  fs.mkdirSync(uploadsDir, { recursive: true });

  const insertPerson = db.prepare(
    'INSERT INTO people (id, name, gender, birth_date, death_date, bio, avatar) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  const updateAvatar = db.prepare('UPDATE people SET avatar = ? WHERE id = ?');
  const insertMarriage = db.prepare(
    'INSERT INTO marriages (person1_id, person2_id, start_date, end_date) VALUES (?, ?, ?, ?)'
  );
  const insertParentChild = db.prepare(
    'INSERT INTO parent_child (parent_id, child_id) VALUES (?, ?)'
  );
  const insertMedia = db.prepare(
    'INSERT INTO media (person_id, filename, original_name, mime_type, media_type) VALUES (?, ?, ?, ?, ?)'
  );

  db.exec('BEGIN');
  try {
    for (const person of people) {
      insertPerson.run(
        person.id,
        person.name,
        person.gender,
        person.birthDate,
        person.deathDate ?? null,
        person.bio,
        null
      );

      const filename = writeAvatar(person);
      updateAvatar.run(`/uploads/${filename}`, person.id);
      insertMedia.run(person.id, filename, `${person.name} portrait.svg`, 'image/svg+xml', 'image');
    }

    for (const marriage of marriages) {
      insertMarriage.run(
        marriage.person1Id,
        marriage.person2Id,
        marriage.startDate,
        marriage.endDate ?? null
      );
    }

    for (const [parentId, childId] of parentChild) {
      insertParentChild.run(parentId, childId);
    }

    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
