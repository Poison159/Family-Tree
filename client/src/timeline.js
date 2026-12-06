export function yearFromDate(date) {
  if (!date) return null;
  const match = /^(\d{4})/.exec(String(date).trim());
  return match ? Number(match[1]) : null;
}

const TYPE_ORDER = { birth: 0, marriage: 1, 'marriage-end': 2, death: 3 };

export function buildTimelineEvents(people, marriages) {
  const peopleById = new Map(people.map((person) => [person.id, person]));
  const events = [];

  for (const person of people) {
    const birthYear = yearFromDate(person.birthDate);
    if (birthYear != null) {
      events.push({
        id: `birth-${person.id}`,
        type: 'birth',
        year: birthYear,
        date: person.birthDate,
        personIds: [person.id],
        title: `${person.name} was born`,
      });
    }
    const deathYear = yearFromDate(person.deathDate);
    if (deathYear != null) {
      events.push({
        id: `death-${person.id}`,
        type: 'death',
        year: deathYear,
        date: person.deathDate,
        personIds: [person.id],
        title: `${person.name} died`,
      });
    }
  }

  for (const marriage of marriages) {
    const first = peopleById.get(marriage.person1Id);
    const second = peopleById.get(marriage.person2Id);
    if (!first || !second) continue;
    const names = `${first.name} & ${second.name}`;
    const startYear = yearFromDate(marriage.startDate);
    if (startYear != null) {
      events.push({
        id: `marriage-${marriage.id}`,
        type: 'marriage',
        year: startYear,
        date: marriage.startDate,
        personIds: [first.id, second.id],
        title: `${names} married`,
      });
    }
    const endYear = yearFromDate(marriage.endDate);
    if (endYear != null) {
      const status = marriage.status || 'married';
      const verb =
        status === 'divorced'
          ? 'divorced'
          : status === 'separated'
            ? 'separated'
            : 'marriage ended';
      events.push({
        id: `marriage-end-${marriage.id}`,
        type: 'marriage-end',
        year: endYear,
        date: marriage.endDate,
        personIds: [first.id, second.id],
        title: `${names} ${verb}`,
      });
    }
  }

  return events.sort(
    (a, b) =>
      a.year - b.year ||
      (a.date ?? '').localeCompare(b.date ?? '') ||
      (TYPE_ORDER[a.type] ?? 9) - (TYPE_ORDER[b.type] ?? 9) ||
      a.id.localeCompare(b.id)
  );
}

export function timelineYearBounds(events) {
  if (!events.length) return null;
  let min = Infinity;
  let max = -Infinity;
  for (const event of events) {
    if (event.year < min) min = event.year;
    if (event.year > max) max = event.year;
  }
  return { min, max };
}

export function livingIdsAtYear(year, people) {
  const ids = new Set();
  for (const person of people) {
    const birthYear = yearFromDate(person.birthDate);
    const deathYear = yearFromDate(person.deathDate);
    const bornByYear = birthYear == null || birthYear <= year;
    const aliveInYear = deathYear == null || deathYear >= year;
    if (bornByYear && aliveInYear) ids.add(person.id);
  }
  return ids;
}

export function marriageActiveAtYear(marriage, year) {
  const startYear = yearFromDate(marriage.startDate);
  const endYear = yearFromDate(marriage.endDate);
  const startedByYear = startYear == null || startYear <= year;
  const notEndedBeforeYear = endYear == null || endYear >= year;
  return startedByYear && notEndedBeforeYear;
}
