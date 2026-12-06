const ORDINALS = [
  'first',
  'second',
  'third',
  'fourth',
  'fifth',
  'sixth',
  'seventh',
  'eighth',
  'ninth',
  'tenth',
];

const REMOVED = ['once', 'twice', 'three times', 'four times', 'five times'];

function ordinal(value) {
  return ORDINALS[value - 1] ?? `${value}th`;
}

function removedWord(value) {
  return REMOVED[value - 1] ?? `${value} times`;
}

function greats(count) {
  return 'great-'.repeat(Math.max(0, count));
}

function pick(gender, male, female, neutral) {
  if (gender === 'male') return male;
  if (gender === 'female') return female;
  return neutral;
}

function possessive(name) {
  return /s$/i.test(name) ? `${name}'` : `${name}'s`;
}

function resultFor(kind, a, b, relation, detail = null) {
  return {
    kind,
    relation,
    sentence: `${b.name} is ${possessive(a.name)} ${relation}.`,
    detail,
  };
}

function ancestorDistances(startId, parentsByChild) {
  const distances = new Map([[startId, 0]]);
  const queue = [startId];
  while (queue.length) {
    const id = queue.shift();
    const next = (distances.get(id) ?? 0) + 1;
    for (const parentId of parentsByChild.get(id) ?? []) {
      if (!distances.has(parentId) || distances.get(parentId) > next) {
        distances.set(parentId, next);
        queue.push(parentId);
      }
    }
  }
  return distances;
}

function bloodRelationNoun(a, b, dA, dB, maps) {
  const gender = b.gender;

  if (dA === 0) {
    if (dB === 1) {
      const type = maps.parentLinkType ? maps.parentLinkType(a.id, b.id) : 'biological';
      const child = pick(gender, 'son', 'daughter', 'child');
      if (type === 'adoptive') return `adopted ${child}`;
      if (type === 'step') return `step${child}`;
      if (type === 'foster') return `foster ${child}`;
      if (type === 'guardian') return 'ward';
      return child;
    }
    return `${greats(dB - 2)}${pick(gender, 'grandson', 'granddaughter', 'grandchild')}`;
  }

  if (dB === 0) {
    if (dA === 1) {
      const type = maps.parentLinkType ? maps.parentLinkType(b.id, a.id) : 'biological';
      const parent = pick(gender, 'father', 'mother', 'parent');
      if (type === 'adoptive') return `adoptive ${parent}`;
      if (type === 'step') return `step${parent}`;
      if (type === 'foster') return `foster ${parent}`;
      if (type === 'guardian') return 'guardian';
      return parent;
    }
    return `${greats(dA - 2)}${pick(gender, 'grandfather', 'grandmother', 'grandparent')}`;
  }

  if (dA === 1 && dB === 1) {
    const aParents = maps.parentsOf(a.id);
    const bParents = maps.parentsOf(b.id);
    let shared = 0;
    for (const parentId of aParents) {
      if (bParents.has(parentId)) shared += 1;
    }
    const halfSibling = shared === 1 && (aParents.size > 1 || bParents.size > 1);
    return `${halfSibling ? 'half-' : ''}${pick(gender, 'brother', 'sister', 'sibling')}`;
  }

  if (dA === 1 && dB >= 2) {
    return `${greats(dB - 2)}${pick(gender, 'nephew', 'niece', 'niece/nephew')}`;
  }

  if (dB === 1 && dA >= 2) {
    return `${greats(dA - 2)}${pick(gender, 'uncle', 'aunt', 'aunt/uncle')}`;
  }

  if (dA >= 2 && dB >= 2) {
    const degree = Math.min(dA, dB) - 1;
    const removed = Math.abs(dA - dB);
    let noun = `${ordinal(degree)} cousin`;
    if (removed > 0) noun += ` ${removedWord(removed)} removed`;
    return noun;
  }

  return null;
}

function inLawNoun(a, b, maps) {
  const aId = a.id;
  const bId = b.id;
  const gender = b.gender;
  const { parentsOf, childrenOf, spousesOf } = maps;

  for (const spouseId of spousesOf(aId)) {
    if (parentsOf(spouseId).has(bId)) {
      return pick(gender, 'father-in-law', 'mother-in-law', 'parent-in-law');
    }
  }

  for (const spouseId of spousesOf(aId)) {
    if (childrenOf(spouseId).has(bId) && !childrenOf(aId).has(bId)) {
      return `step${pick(gender, 'son', 'daughter', 'child')}`;
    }
  }

  for (const parentId of parentsOf(aId)) {
    if (spousesOf(parentId).has(bId)) {
      return `step${pick(gender, 'father', 'mother', 'parent')}`;
    }
  }

  for (const childId of childrenOf(aId)) {
    if (spousesOf(childId).has(bId)) {
      return pick(gender, 'son-in-law', 'daughter-in-law', 'child-in-law');
    }
  }

  for (const parentId of parentsOf(aId)) {
    for (const siblingId of childrenOf(parentId)) {
      if (siblingId === aId) continue;
      if (spousesOf(siblingId).has(bId)) return 'sibling-in-law';
    }
  }

  for (const spouseId of spousesOf(aId)) {
    for (const parentId of parentsOf(spouseId)) {
      for (const siblingId of childrenOf(parentId)) {
        if (siblingId !== spouseId && siblingId === bId) return 'sibling-in-law';
      }
    }
  }

  return null;
}

function areConnected(startId, targetId, maps) {
  const seen = new Set([startId]);
  const queue = [startId];
  while (queue.length) {
    const id = queue.shift();
    if (id === targetId) return true;
    const neighbours = [
      ...maps.parentsOf(id),
      ...maps.childrenOf(id),
      ...maps.spousesOf(id),
    ];
    for (const next of neighbours) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return false;
}

export function describeRelationship(aId, bId, people, marriages, parentChild) {
  const peopleById = new Map(people.map((person) => [person.id, person]));
  const a = peopleById.get(aId);
  const b = peopleById.get(bId);
  if (!a || !b) return null;

  const parentsByChild = new Map();
  const childrenByParent = new Map();
  const spouseByPerson = new Map();
  const parentLinkTypes = new Map();

  const addEdge = (map, key, value) => {
    if (!map.has(key)) map.set(key, new Set());
    map.get(key).add(value);
  };

  for (const link of parentChild) {
    addEdge(parentsByChild, link.childId, link.parentId);
    addEdge(childrenByParent, link.parentId, link.childId);
    parentLinkTypes.set(
      `${link.parentId}-${link.childId}`,
      link.relationshipType || 'biological'
    );
  }
  for (const marriage of marriages) {
    addEdge(spouseByPerson, marriage.person1Id, marriage.person2Id);
    addEdge(spouseByPerson, marriage.person2Id, marriage.person1Id);
  }

  const maps = {
    parentsOf: (id) => parentsByChild.get(id) ?? new Set(),
    childrenOf: (id) => childrenByParent.get(id) ?? new Set(),
    spousesOf: (id) => spouseByPerson.get(id) ?? new Set(),
    parentLinkType: (parentId, childId) =>
      parentLinkTypes.get(`${parentId}-${childId}`) ?? 'biological',
  };

  if (aId === bId) {
    return {
      kind: 'self',
      relation: null,
      sentence: `${a.name} is the same person.`,
      detail: null,
    };
  }

  if (maps.spousesOf(aId).has(bId)) {
    return resultFor('spouse', a, b, pick(b.gender, 'husband', 'wife', 'spouse'));
  }

  const ancestorsA = ancestorDistances(aId, parentsByChild);
  const ancestorsB = ancestorDistances(bId, parentsByChild);

  let best = null;
  for (const [id, dA] of ancestorsA) {
    if (!ancestorsB.has(id)) continue;
    const dB = ancestorsB.get(id);
    const score = dA + dB;
    if (
      !best ||
      score < best.score ||
      (score === best.score && Math.max(dA, dB) < Math.max(best.dA, best.dB))
    ) {
      best = { id, dA, dB, score };
    }
  }

  if (best) {
    const noun = bloodRelationNoun(a, b, best.dA, best.dB, maps);
    if (noun) {
      const common = peopleById.get(best.id);
      const detail =
        best.id !== aId && best.id !== bId && common
          ? `Common ancestor: ${common.name}`
          : null;
      return resultFor('blood', a, b, noun, detail);
    }
  }

  const inLaw = inLawNoun(a, b, maps);
  if (inLaw) return resultFor('in-law', a, b, inLaw);

  if (areConnected(aId, bId, maps)) {
    return {
      kind: 'distant',
      relation: 'distant relative',
      sentence: `${b.name} is a distant or extended relative of ${a.name}.`,
      detail: 'Connected through marriage or the wider family tree.',
    };
  }

  return {
    kind: 'none',
    relation: null,
    sentence: `${a.name} and ${b.name} are not connected in this tree.`,
    detail: null,
  };
}
