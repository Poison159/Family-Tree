import { assign, createMachine, fromPromise } from 'xstate';

async function loadTree() {
  const response = await fetch('/api/tree');
  if (!response.ok) {
    throw new Error('Could not load the family tree.');
  }
  return response.json();
}

const initialContext = {
  people: [],
  marriages: [],
  parentChild: [],
  sectionOffsets: [],
  personOffsets: [],
  settings: { familyName: 'Mokoena Family Tree', icon: 'M', primaryColor: '#14382c', secondaryColor: '#2f6d5a', tertiaryColor: '#b8863b' },
  scale: 0.8,
  x: 0,
  y: 0,
  selectedPersonId: null,
  uploadPersonId: null,
  hasFitted: false,
  error: null,
};

export const familyTreeMachine = createMachine({
  id: 'familyTree',
  initial: 'loading',
  context: initialContext,
  states: {
    loading: {
      invoke: {
        id: 'loadTree',
        src: fromPromise(loadTree),
        onDone: {
          target: 'ready',
          actions: assign(({ event }) => ({
            people: event.output.people,
            marriages: event.output.marriages,
            parentChild: event.output.parentChild,
            sectionOffsets: event.output.sectionOffsets ?? [],
            personOffsets: event.output.personOffsets ?? [],
            settings: event.output.settings ?? { familyName: 'Mokoena Family Tree', icon: 'M', primaryColor: '#14382c', secondaryColor: '#2f6d5a', tertiaryColor: '#b8863b' },
            error: null,
          })),
        },
        onError: {
          target: 'error',
          actions: assign(({ event }) => ({
            error: event.error?.message ?? 'Could not load the family tree.',
          })),
        },
      },
    },
    ready: {
      on: {
        REFRESH: 'loading',
        SELECT_PERSON: {
          actions: assign(({ event }) => ({ selectedPersonId: event.personId })),
        },
        CLEAR_SELECTION: {
          actions: assign({ selectedPersonId: null }),
        },
        OPEN_UPLOAD: {
          actions: assign(({ event }) => ({ uploadPersonId: event.personId })),
        },
        CLOSE_UPLOAD: {
          actions: assign({ uploadPersonId: null }),
        },
        SET_VIEW: {
          actions: assign(({ event }) => ({
            x: event.x,
            y: event.y,
            scale: event.scale,
            hasFitted: true,
          })),
        },
        PAN_BY: {
          actions: assign(({ context, event }) => ({
            x: context.x + event.dx,
            y: context.y + event.dy,
            hasFitted: true,
          })),
        },
        SET_SECTION_OFFSET: {
          actions: assign(({ context, event }) => {
            const exists = context.sectionOffsets.some(
              (offset) => offset.unitKey === event.unitKey
            );
            const next = exists
              ? context.sectionOffsets.map((offset) =>
                  offset.unitKey === event.unitKey
                    ? { ...offset, dx: event.dx, dy: event.dy }
                    : offset
                )
              : [
                  ...context.sectionOffsets,
                  { unitKey: event.unitKey, dx: event.dx, dy: event.dy },
                ];
            return { sectionOffsets: next };
          }),
        },
        CLEAR_SECTION_OFFSETS: {
          actions: assign({ sectionOffsets: [] }),
        },
        SET_PERSON_OFFSET: {
          actions: assign(({ context, event }) => {
            const personId = Number(event.personId);
            const exists = context.personOffsets.some(
              (offset) => offset.personId === personId
            );
            const next = exists
              ? context.personOffsets.map((offset) =>
                  offset.personId === personId
                    ? { ...offset, dx: event.dx, dy: event.dy }
                    : offset
                )
              : [...context.personOffsets, { personId, dx: event.dx, dy: event.dy }];
            return { personOffsets: next };
          }),
        },
        CLEAR_PERSON_OFFSETS: {
          actions: assign({ personOffsets: [] }),
        },
      },
    },
    error: {
      on: {
        RETRY: 'loading',
      },
    },
  },
});

export function findPerson(people, personId) {
  return people.find((person) => person.id === personId) ?? null;
}

export function familyForPerson(personId, people, marriages, parentChild) {
  const peopleById = new Map(people.map((person) => [person.id, person]));

  const spouses = marriages
    .filter((marriage) => marriage.person1Id === personId || marriage.person2Id === personId)
    .map((marriage) => ({
      person: peopleById.get(
        marriage.person1Id === personId ? marriage.person2Id : marriage.person1Id
      ),
      marriage,
    }))
    .filter((entry) => entry.person);

  const parents = parentChild
    .filter((link) => link.childId === personId)
    .map((link) => ({ person: peopleById.get(link.parentId), link }))
    .filter((entry) => entry.person);

  const children = parentChild
    .filter((link) => link.parentId === personId)
    .map((link) => ({ person: peopleById.get(link.childId), link }))
    .filter((entry) => entry.person);

  const uniqueEntries = (list) => {
    const seen = new Set();
    return list.filter((entry) => {
      if (!entry.person || seen.has(entry.person.id)) return false;
      seen.add(entry.person.id);
      return true;
    });
  };

  return {
    spouses: spouses.filter(
      (entry, index, list) =>
        list.findIndex((other) => other.person.id === entry.person.id) === index
    ),
    parents: uniqueEntries(parents),
    children: uniqueEntries(children),
  };
}
