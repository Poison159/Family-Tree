export const CARD_WIDTH = 178;
export const CARD_HEIGHT = 168;
export const COUPLE_GAP = 24;
export const SIBLING_GAP = 46;
export const ROOT_GAP = 90;
export const LEVEL_HEIGHT = 260;
export const MARGIN_X = 90;
export const MARGIN_Y = 90;

function birthSortValue(person) {
  if (!person?.birthDate) return Number.MAX_SAFE_INTEGER;
  const value = Date.parse(person.birthDate);
  return Number.isNaN(value) ? Number.MAX_SAFE_INTEGER : value;
}

export function unitWidth(unit) {
  return unit.members.length * CARD_WIDTH + (unit.members.length - 1) * COUPLE_GAP;
}

export function buildLayout(
  people,
  marriages,
  parentChild,
  sectionOffsets = [],
  personOffsets = []
) {
  if (!people.length) {
    return {
      positions: new Map(),
      edges: [],
      marriageLinks: [],
      trunks: [],
      units: [],
      width: 0,
      height: 0,
      bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
    };
  }

  const offsetByKey = new Map();
  for (const offset of sectionOffsets) {
    if (!offset?.unitKey) continue;
    offsetByKey.set(offset.unitKey, {
      dx: Number(offset.dx) || 0,
      dy: Number(offset.dy) || 0,
    });
  }

  const personOffsetById = new Map();
  for (const offset of personOffsets) {
    if (offset?.personId == null) continue;
    personOffsetById.set(Number(offset.personId), {
      dx: Number(offset.dx) || 0,
      dy: Number(offset.dy) || 0,
    });
  }

  const peopleById = new Map(people.map((person) => [person.id, person]));

  const parent = new Map();
  const find = (id) => {
    if (!parent.has(id)) parent.set(id, id);
    let current = id;
    while (parent.get(current) !== current) {
      parent.set(current, parent.get(parent.get(current)));
      current = parent.get(current);
    }
    return current;
  };
  const union = (a, b) => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) parent.set(rootA, rootB);
  };

  for (const person of people) find(person.id);
  for (const marriage of marriages) union(marriage.person1Id, marriage.person2Id);

  const unitsByRoot = new Map();
  for (const person of people) {
    const root = find(person.id);
    if (!unitsByRoot.has(root)) {
      unitsByRoot.set(root, {
        id: `unit-${root}`,
        members: [],
        children: new Set(),
        parents: new Set(),
        placementChildren: [],
        level: 0,
        order: person.id,
      });
    }
    unitsByRoot.get(root).members.push(person);
  }

  const units = [...unitsByRoot.values()];
  const personToUnit = new Map();
  for (const unit of units) {
    unit.members.sort((a, b) => birthSortValue(a) - birthSortValue(b) || a.id - b.id);
    unit.order = Math.min(...unit.members.map((person) => person.id));
    unit.key = String(unit.order);
    for (const member of unit.members) personToUnit.set(member.id, unit);
  }

  for (const link of parentChild) {
    const parentUnit = personToUnit.get(link.parentId);
    const childUnit = personToUnit.get(link.childId);
    if (!parentUnit || !childUnit || parentUnit === childUnit) continue;
    parentUnit.children.add(childUnit);
    childUnit.parents.add(parentUnit);
  }

  for (const unit of units) {
    if (unit.parents.size === 0) continue;
    const primaryParent = [...unit.parents].sort((a, b) => a.order - b.order)[0];
    primaryParent.placementChildren.push(unit);
    unit.primaryParent = primaryParent;
  }

  for (const unit of units) {
    unit.placementChildren.sort((a, b) => a.order - b.order);
  }

  const roots = units
    .filter((unit) => !unit.primaryParent)
    .sort((a, b) => a.order - b.order);

  const indegree = new Map(units.map((unit) => [unit, unit.parents.size]));
  const queue = [...roots];
  const level = new Map(units.map((unit) => [unit, 0]));

  while (queue.length) {
    const unit = queue.shift();
    for (const child of unit.children) {
      level.set(child, Math.max(level.get(child) ?? 0, level.get(unit) + 1));
      indegree.set(child, (indegree.get(child) ?? 0) - 1);
      if (indegree.get(child) === 0) queue.push(child);
    }
  }

  for (const unit of units) unit.level = level.get(unit) ?? 0;
  const maxLevel = Math.max(...units.map((unit) => unit.level));

  const measuring = new Set();
  const measure = (unit) => {
    if (unit.subtreeWidth != null) return unit.subtreeWidth;
    if (measuring.has(unit)) return unitWidth(unit);

    measuring.add(unit);
    let childrenWidth = 0;
    unit.placementChildren.forEach((child, index) => {
      childrenWidth += measure(child);
      if (index < unit.placementChildren.length - 1) childrenWidth += SIBLING_GAP;
    });
    measuring.delete(unit);

    unit.subtreeWidth = Math.max(unitWidth(unit), childrenWidth);
    return unit.subtreeWidth;
  };

  let cursor = MARGIN_X;
  for (const root of roots) {
    measure(root);
    cursor += measure(root) + ROOT_GAP;
  }

  const place = (unit, left, inheritedX = 0, inheritedY = 0) => {
    const ownOffset = offsetByKey.get(unit.key);
    const offsetX = inheritedX + (ownOffset?.dx ?? 0);
    const offsetY = inheritedY + (ownOffset?.dy ?? 0);
    const own = unitWidth(unit);
    const top = MARGIN_Y + (maxLevel - unit.level) * LEVEL_HEIGHT;
    const children = unit.placementChildren;

    if (children.length) {
      let childrenWidth = 0;
      children.forEach((child, index) => {
        childrenWidth += measure(child);
        if (index < children.length - 1) childrenWidth += SIBLING_GAP;
      });

      let childLeft = left + (unit.subtreeWidth - childrenWidth) / 2;
      for (const child of children) {
        place(child, childLeft, offsetX, offsetY);
        childLeft += measure(child) + SIBLING_GAP;
      }
    }

    unit.centerX = left + unit.subtreeWidth / 2 + offsetX;
    unit.left = unit.centerX - own / 2;
    unit.y = top + offsetY;
    unit.offsetX = offsetX;
    unit.offsetY = offsetY;
  };

  let rootCursor = MARGIN_X;
  for (const root of roots) {
    place(root, rootCursor);
    rootCursor += measure(root) + ROOT_GAP;
  }

  const positions = new Map();
  for (const unit of units) {
    unit.members.forEach((member, index) => {
      const personOffset = personOffsetById.get(member.id);
      const x =
        unit.left + index * (CARD_WIDTH + COUPLE_GAP) + (personOffset?.dx ?? 0);
      const y = unit.y + (personOffset?.dy ?? 0);
      positions.set(member.id, {
        id: member.id,
        x,
        y,
        width: CARD_WIDTH,
        height: CARD_HEIGHT,
        centerX: x + CARD_WIDTH / 2,
        centerY: y + CARD_HEIGHT / 2,
        unitId: unit.id,
        unitKey: unit.key,
      });
    });
  }

  const actualByUnit = new Map();
  for (const unit of units) {
    const memberPositions = unit.members
      .map((member) => positions.get(member.id))
      .filter(Boolean);
    if (!memberPositions.length) continue;
    actualByUnit.set(unit, {
      centerX:
        memberPositions.reduce((sum, position) => sum + position.centerX, 0) /
        memberPositions.length,
      top: Math.min(...memberPositions.map((position) => position.y)),
      bottom: Math.max(
        ...memberPositions.map((position) => position.y + CARD_HEIGHT)
      ),
    });
  }

  const seenEdges = new Set();
  const edges = [];
  for (const link of parentChild) {
    const parentUnit = personToUnit.get(link.parentId);
    const childPos = positions.get(link.childId);
    if (!parentUnit || !childPos) continue;
    const fromUnit = actualByUnit.get(parentUnit);
    if (!fromUnit) continue;
    const key = `${parentUnit.id}->person-${link.childId}`;
    if (seenEdges.has(key)) continue;
    if (parentUnit.members.some((member) => member.id === link.childId)) continue;
    seenEdges.add(key);
    edges.push({
      id: key,
      type: 'child',
      label: 'child',
      parentId: link.parentId,
      childId: link.childId,
      from: { x: fromUnit.centerX, y: fromUnit.top },
      to: { x: childPos.centerX, y: childPos.y + CARD_HEIGHT },
    });
  }

  const marriageLinks = [];
  for (const marriage of marriages) {
    const first = positions.get(marriage.person1Id);
    const second = positions.get(marriage.person2Id);
    if (!first || !second) continue;
    marriageLinks.push({
      id: `marriage-${marriage.id}`,
      type: 'spouse',
      label: 'spouse',
      person1Id: marriage.person1Id,
      person2Id: marriage.person2Id,
      x1: first.centerX,
      y1: first.centerY,
      x2: second.centerX,
      y2: second.centerY,
      startDate: marriage.startDate,
    });
  }

  const minX = Math.min(...positions.values().map((position) => position.x));
  const minY = Math.min(...positions.values().map((position) => position.y));
  const maxRight = Math.max(
    ...positions.values().map((position) => position.x + CARD_WIDTH)
  );
  const maxBottom = Math.max(
    ...positions.values().map((position) => position.y + CARD_HEIGHT)
  );
  const width = Math.max(maxRight + MARGIN_X, MARGIN_X);
  const height = Math.max(maxBottom + MARGIN_Y, MARGIN_Y);

  const trunks = roots
    .map((root) => {
      const actual = actualByUnit.get(root);
      if (!actual) return null;
      return {
        id: `trunk-${root.id}`,
        x: actual.centerX,
        y1: actual.bottom,
        y2: height,
      };
    })
    .filter(Boolean);

  return {
    positions,
    edges,
    marriageLinks,
    trunks,
    units,
    width,
    height,
    bounds: { minX, minY, maxX: maxRight, maxY: maxBottom },
  };
}
