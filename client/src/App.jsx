import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMachine } from '@xstate/react';
import { familyTreeMachine, familyForPerson } from './machine';
import { buildLayout, CARD_HEIGHT, CARD_WIDTH } from './layout';
import PersonCard from './components/PersonCard';
import PersonPanel from './components/PersonPanel';
import UploadModal from './components/UploadModal';
import AddPersonModal from './components/AddPersonModal';
import ConfirmDeleteModal from './components/ConfirmDeleteModal';
import RelationshipModal from './components/RelationshipModal';
import TimelinePanel from './components/TimelinePanel';
import {
  buildTimelineEvents,
  livingIdsAtYear,
  marriageActiveAtYear,
  timelineYearBounds,
} from './timeline';

const MIN_SCALE = 0.16;
const MAX_SCALE = 2.8;

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function edgePath(edge) {
  const midY = edge.from.y + (edge.to.y - edge.from.y) / 2;
  return `M ${edge.from.x} ${edge.from.y} C ${edge.from.x} ${midY}, ${edge.to.x} ${midY}, ${edge.to.x} ${edge.to.y}`;
}

function relationLabelAnchor(link) {
  const midX = (link.x1 + link.x2) / 2;
  const bend = Math.max(28, Math.abs(link.x2 - link.x1) * 0.1);
  if (link.goesDown) {
    const botY = Math.max(link.y1, link.y2) + bend;
    return { x: midX, y: botY - 4 };
  }
  const topY = Math.min(link.y1, link.y2) - bend;
  return { x: midX, y: topY + 10 };
}

function labelIntersectsCard(x, y, halfWidth, halfHeight, card) {
  return (
    x + halfWidth > card.left &&
    x - halfWidth < card.right &&
    y + halfHeight > card.top &&
    y - halfHeight < card.bottom
  );
}

function placeLabelOffCards(x, y, width, height, cards) {
  const halfWidth = width / 2;
  const halfHeight = height / 2;
  const collides = (cx, cy) =>
    cards.some((card) => labelIntersectsCard(cx, cy, halfWidth, halfHeight, card));
  if (!collides(x, y)) return { x, y };

  const verticalStep = 15;
  const horizontalStep = 26;
  for (let i = 1; i <= 10; i += 1) {
    const up = y - verticalStep * i;
    if (!collides(x, up)) return { x, y: up };
    const down = y + verticalStep * i;
    if (!collides(x, down)) return { x, y: down };
  }
  for (let i = 1; i <= 8; i += 1) {
    const left = x - horizontalStep * i;
    if (!collides(left, y)) return { x: left, y };
    const right = x + horizontalStep * i;
    if (!collides(right, y)) return { x: right, y };
  }
  return { x, y };
}

export default function App() {
  const [state, send] = useMachine(familyTreeMachine);
  const {
    people,
    marriages,
    parentChild,
    sectionOffsets,
    personOffsets,
    settings,
    scale,
    x,
    y,
    selectedPersonId,
    uploadPersonId,
    error,
  } = state.context;

  const [dragging, setDragging] = useState(false);
  const [moveMode, setMoveMode] = useState(false);
  const [sectionAnchorId, setSectionAnchorId] = useState(null);
  const [addBranch, setAddBranch] = useState(null);
  const [pendingFocusId, setPendingFocusId] = useState(null);
  const [pendingPlacement, setPendingPlacement] = useState(null);
  const [connectionDraft, setConnectionDraft] = useState(null);
  const [deleteRequest, setDeleteRequest] = useState(null);
  const [relationshipOpen, setRelationshipOpen] = useState(false);
  const [timelineOpen, setTimelineOpen] = useState(false);
  const [timelineYear, setTimelineYear] = useState(null);
  const [timelinePlaying, setTimelinePlaying] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [focusMode, setFocusMode] = useState(null);
  const viewportRef = useRef(null);
  const dragRef = useRef(null);
  const sectionDragRef = useRef(null);
  const connectDragRef = useRef(null);
  const searchInputRef = useRef(null);
  const fittedRef = useRef(false);

  const layout = useMemo(
    () => buildLayout(people, marriages, parentChild, sectionOffsets, personOffsets),
    [people, marriages, parentChild, sectionOffsets, personOffsets]
  );

  function siblingIdsFrom(personId, parentIdsByChild, childrenByParent) {
    const out = new Set();
    for (const p of parentIdsByChild.get(personId) ?? []) {
      for (const c of childrenByParent.get(p) ?? []) {
        if (c !== personId) out.add(c);
      }
    }
    return out;
  }

  const relationLinks = useMemo(() => {
    const pos = layout.positions;
    const links = [];
    if (selectedPersonId == null) return links;

    const parentIdsByChild = new Map();
    const childrenByParent = new Map();
    for (const link of parentChild) {
      if (!parentIdsByChild.has(link.childId)) parentIdsByChild.set(link.childId, new Set());
      parentIdsByChild.get(link.childId).add(link.parentId);
      if (!childrenByParent.has(link.parentId)) childrenByParent.set(link.parentId, new Set());
      childrenByParent.get(link.parentId).add(link.childId);
    }
    const spouseIdsByPerson = new Map();
    for (const m of marriages) {
      if (!spouseIdsByPerson.has(m.person1Id)) spouseIdsByPerson.set(m.person1Id, new Set());
      if (!spouseIdsByPerson.has(m.person2Id)) spouseIdsByPerson.set(m.person2Id, new Set());
      spouseIdsByPerson.get(m.person1Id).add(m.person2Id);
      spouseIdsByPerson.get(m.person2Id).add(m.person1Id);
    }

    const sel = selectedPersonId;
    const parents = parentIdsByChild.get(sel) ?? new Set();
    const children = childrenByParent.get(sel) ?? new Set();
    const spouses = spouseIdsByPerson.get(sel) ?? new Set();

    const siblingIds = new Set();
    for (const p of parents) {
      for (const c of childrenByParent.get(p) ?? []) {
        if (c !== sel) siblingIds.add(c);
      }
    }

    const add = (otherId, type, label) => {
      if (otherId === sel) return;
      const a = pos.get(sel);
      const b = pos.get(otherId);
      if (!a || !b) return;
      const key = sel < otherId ? `${sel}-${otherId}` : `${otherId}-${sel}`;
      // avoid duplicates by type+pair
      if (links.some((l) => l.pair === key && l.label === label)) return;
      // skip if this is an immediate relation already drawn (parent/child/spouse)
      const immediate = parents.has(otherId) || children.has(otherId) || spouses.has(otherId);
      if (immediate) return;
      links.push({ id: `${type}-${key}`, pair: key, type, label, otherId, a, b });
    };

    // siblings
    for (const id of siblingIds) add(id, 'sibling', 'sibling');

    // grandparents / grandchildren
    for (const p of parents) {
      for (const gp of parentIdsByChild.get(p) ?? []) add(gp, 'grandparent', 'grandparent');
    }
    for (const c of children) {
      for (const gc of childrenByParent.get(c) ?? []) add(gc, 'grandchild', 'grandchild');
    }

    // aunt/uncle (parents' siblings) & niece/nephew (siblings' children)
    for (const p of parents) {
      for (const gp of parentIdsByChild.get(p) ?? []) {
        for (const ps of childrenByParent.get(gp) ?? []) {
          if (ps !== p) add(ps, 'aunt-uncle', 'aunt/uncle');
        }
      }
    }
    for (const sib of siblingIds) {
      for (const n of childrenByParent.get(sib) ?? []) add(n, 'niece-nephew', 'niece/nephew');
    }

    // cousins
    for (const p of parents) {
      for (const gp of parentIdsByChild.get(p) ?? []) {
        for (const ps of childrenByParent.get(gp) ?? []) {
          if (ps === p) continue;
          for (const c of childrenByParent.get(ps) ?? []) add(c, 'cousin', 'cousin');
        }
      }
    }

    // in-laws: parent-in-law, child-in-law, sibling-in-law
    for (const sp of spouses) {
      for (const pil of parentIdsByChild.get(sp) ?? []) add(pil, 'parent-in-law', 'parent-in-law');
      for (const sil of siblingIdsFrom(sp, parentIdsByChild, childrenByParent)) add(sil, 'sibling-in-law', 'sibling-in-law');
    }
    for (const sib of siblingIds) {
      for (const sp of spouseIdsByPerson.get(sib) ?? []) add(sp, 'sibling-in-law', 'sibling-in-law');
    }
    for (const c of children) {
      for (const sp of spouseIdsByPerson.get(c) ?? []) add(sp, 'child-in-law', 'child-in-law');
    }

    // map to drawable coords (dedupe by pair keeping first/more specific? we already dedup by label+pair)
    const seenPair = new Set();
    return links.filter((l) => {
      if (seenPair.has(l.pair)) return false;
      seenPair.add(l.pair);
      return true;
    }).map((l) => {
      const from = l.a;
      const to = l.b;
      const goesUp = to.y < from.y - 10;
      const goesDown = to.y > from.y + 10;
      const x1 = from.centerX;
      const x2 = to.centerX;
      let y1, y2;
      if (goesUp) { y1 = from.y; y2 = to.y + CARD_HEIGHT; }
      else if (goesDown) { y1 = from.y + CARD_HEIGHT; y2 = to.y; }
      else { y1 = from.y; y2 = to.y; }
      return { id: l.id, type: l.type, label: l.label, otherId: l.otherId, x1, y1, x2, y2, goesUp, goesDown };
    });
  }, [layout.positions, parentChild, marriages, people, selectedPersonId]);

  const unitByPersonId = useMemo(() => {
    const map = new Map();
    for (const unit of layout.units) {
      for (const member of unit.members) map.set(member.id, unit);
    }
    return map;
  }, [layout.units]);

  const sectionUnit =
    moveMode && sectionAnchorId ? unitByPersonId.get(sectionAnchorId) ?? null : null;

  const sectionMemberIds = useMemo(() => {
    const ids = new Set();
    if (!sectionUnit) return ids;
    const walk = (unit) => {
      for (const member of unit.members) ids.add(member.id);
      for (const child of unit.placementChildren) walk(child);
    };
    walk(sectionUnit);
    return ids;
  }, [sectionUnit]);

  const sectionOffsetsRef = useRef(sectionOffsets);
  sectionOffsetsRef.current = sectionOffsets;
  const personOffsetsRef = useRef(personOffsets);
  personOffsetsRef.current = personOffsets;

  const viewRef = useRef({ scale, x, y });
  viewRef.current = { scale, x, y };
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  const fitToScreen = useCallback(() => {
    const viewport = viewportRef.current;
    const currentLayout = layoutRef.current;
    if (!viewport || !currentLayout.positions.size) return;

    const rect = viewport.getBoundingClientRect();
    const padding = rect.width < 700 ? 28 : 64;
    const bounds = currentLayout.bounds;
    const contentWidth = Math.max(bounds.maxX - bounds.minX, 1);
    const contentHeight = Math.max(bounds.maxY - bounds.minY, 1);
    const nextScale = clamp(
      Math.min(
        (rect.width - padding * 2) / contentWidth,
        (rect.height - padding * 2) / contentHeight
      ),
      MIN_SCALE,
      1.15
    );

    send({
      type: 'SET_VIEW',
      scale: nextScale,
      x: (rect.width - contentWidth * nextScale) / 2 - bounds.minX * nextScale,
      y: (rect.height - contentHeight * nextScale) / 2 - bounds.minY * nextScale,
    });
  }, [send]);

  useEffect(() => {
    if (!state.matches('ready') || !layout.positions.size || fittedRef.current) return;
    const frame = requestAnimationFrame(() => {
      fittedRef.current = true;
      fitToScreen();
    });
    return () => cancelAnimationFrame(frame);
  }, [state, layout, fitToScreen]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    const handleWheel = (event) => {
      event.preventDefault();
      const current = viewRef.current;
      const rect = viewport.getBoundingClientRect();
      const pointerX = event.clientX - rect.left;
      const pointerY = event.clientY - rect.top;
      const factor = Math.exp(-event.deltaY * 0.0015);
      const nextScale = clamp(current.scale * factor, MIN_SCALE, MAX_SCALE);
      if (nextScale === current.scale) return;

      send({
        type: 'SET_VIEW',
        scale: nextScale,
        x: pointerX - (pointerX - current.x) * (nextScale / current.scale),
        y: pointerY - (pointerY - current.y) * (nextScale / current.scale),
      });
    };

    viewport.addEventListener('wheel', handleWheel, { passive: false });
    return () => viewport.removeEventListener('wheel', handleWheel);
  }, [send]);

  const focusPerson = useCallback(
    (personId) => {
      const viewport = viewportRef.current;
      const position = layoutRef.current.positions.get(personId);
      if (!viewport || !position) return;

      const rect = viewport.getBoundingClientRect();
      const current = viewRef.current;
      const panelSpace = rect.width < 900 ? 0 : 380;
      const targetScale = Math.max(1.55, Math.min(2.05, current.scale));
      const centerX = (rect.width - panelSpace) / 2;
      const centerY = rect.height / 2;

      send({
        type: 'SET_VIEW',
        scale: targetScale,
        x: centerX - position.centerX * targetScale,
        y: centerY - position.centerY * targetScale,
      });
      send({ type: 'SELECT_PERSON', personId });
    },
    [send]
  );

  const searchResults = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return [];
    return people
      .map((person) => ({ person, index: (person.name || '').toLowerCase().indexOf(query) }))
      .filter((entry) => entry.index !== -1)
      .sort((a, b) => a.index - b.index || a.person.name.localeCompare(b.person.name))
      .slice(0, 8)
      .map((entry) => entry.person);
  }, [searchQuery, people]);

  const chooseSearchResult = useCallback(
    (person) => {
      if (!person) return;
      setSearchQuery('');
      setSearchOpen(false);
      setFocusMode('lineage');
      focusPerson(person.id);
    },
    [focusPerson]
  );

  useEffect(() => {
    const handleShortcut = (event) => {
      const target = event.target;
      const typing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);
      const isSlash = event.key === '/' && !typing;
      const isCmdK = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k';
      if (!isSlash && !isCmdK) return;
      event.preventDefault();
      searchInputRef.current?.focus();
      setSearchOpen(true);
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, []);

  const lineageIds = useMemo(() => {
    if (!selectedPersonId || !focusMode) return null;

    const parentsByChild = new Map();
    const childrenByParent = new Map();
    const spousesByPerson = new Map();
    for (const link of parentChild) {
      if (!parentsByChild.has(link.childId)) parentsByChild.set(link.childId, new Set());
      parentsByChild.get(link.childId).add(link.parentId);
      if (!childrenByParent.has(link.parentId)) childrenByParent.set(link.parentId, new Set());
      childrenByParent.get(link.parentId).add(link.childId);
    }
    for (const marriage of marriages) {
      if (!spousesByPerson.has(marriage.person1Id)) spousesByPerson.set(marriage.person1Id, new Set());
      if (!spousesByPerson.has(marriage.person2Id)) spousesByPerson.set(marriage.person2Id, new Set());
      spousesByPerson.get(marriage.person1Id).add(marriage.person2Id);
      spousesByPerson.get(marriage.person2Id).add(marriage.person1Id);
    }

    const climb = (startId, neighbours) => {
      const found = new Set();
      const stack = [...(neighbours.get(startId) ?? [])];
      while (stack.length) {
        const id = stack.pop();
        if (found.has(id)) continue;
        found.add(id);
        for (const next of neighbours.get(id) ?? []) stack.push(next);
      }
      return found;
    };

    const ids = new Set([selectedPersonId]);

    if (focusMode === 'ancestors' || focusMode === 'lineage') {
      for (const id of climb(selectedPersonId, parentsByChild)) ids.add(id);
    }
    if (focusMode === 'descendants' || focusMode === 'lineage') {
      for (const id of climb(selectedPersonId, childrenByParent)) ids.add(id);
    }
    if (focusMode === 'couple') {
      const spouses = [...(spousesByPerson.get(selectedPersonId) ?? [])];
      const descendants = climb(selectedPersonId, childrenByParent);
      for (const spouseId of spouses) {
        ids.add(spouseId);
        const spouseDescendants = climb(spouseId, childrenByParent);
        for (const id of descendants) {
          if (spouseDescendants.has(id)) ids.add(id);
        }
      }
      if (spouses.length === 0) {
        for (const id of descendants) ids.add(id);
      }
    }

    return ids;
  }, [selectedPersonId, focusMode, parentChild, marriages]);

  const timelineEvents = useMemo(
    () => buildTimelineEvents(people, marriages),
    [people, marriages]
  );

  const timelineBounds = useMemo(
    () => timelineYearBounds(timelineEvents),
    [timelineEvents]
  );

  const aliveIds = useMemo(
    () => (timelineYear == null ? null : livingIdsAtYear(timelineYear, people)),
    [timelineYear, people]
  );

  const activeMarriagePairs = useMemo(() => {
    if (timelineYear == null) return null;
    const pairs = new Set();
    for (const marriage of marriages) {
      if (!marriageActiveAtYear(marriage, timelineYear)) continue;
      const low = Math.min(marriage.person1Id, marriage.person2Id);
      const high = Math.max(marriage.person1Id, marriage.person2Id);
      pairs.add(`${low}-${high}`);
    }
    return pairs;
  }, [timelineYear, marriages]);

  const openTimeline = useCallback(() => {
    setTimelineOpen(true);
    setTimelineYear((current) => current ?? (timelineBounds ? timelineBounds.max : null));
  }, [timelineBounds]);

  const closeTimeline = useCallback(() => {
    setTimelineOpen(false);
    setTimelineYear(null);
    setTimelinePlaying(false);
  }, []);

  function toggleTimelinePlay() {
    if (!timelineBounds) return;
    if (!timelinePlaying && (timelineYear == null || timelineYear >= timelineBounds.max)) {
      setTimelineYear(timelineBounds.min);
    }
    setTimelinePlaying((current) => !current);
  }

  const pickTimelineEvent = useCallback(
    (event) => {
      setTimelinePlaying(false);
      setTimelineYear(event.year);
      setFocusMode(event.personIds.length > 1 ? 'couple' : 'lineage');
      focusPerson(event.personIds[0]);
    },
    [focusPerson]
  );

  useEffect(() => {
    if (!timelinePlaying || !timelineBounds) return undefined;
    if (timelineYear == null) {
      setTimelineYear(timelineBounds.min);
      return undefined;
    }
    if (timelineYear >= timelineBounds.max) {
      setTimelinePlaying(false);
      return undefined;
    }
    const timer = setTimeout(() => {
      setTimelineYear((current) =>
        Math.min(timelineBounds.max, (current ?? timelineBounds.min) + 1)
      );
    }, 340);
    return () => clearTimeout(timer);
  }, [timelinePlaying, timelineYear, timelineBounds]);

  const relationLinkLabels = useMemo(() => {
    if (!relationLinks.length) return [];
    const cardRects = [];
    for (const position of layout.positions.values()) {
      cardRects.push({
        left: position.x - 6,
        top: position.y - 6,
        right: position.x + CARD_WIDTH + 6,
        bottom: position.y + CARD_HEIGHT + 6,
      });
    }
    return relationLinks.map((link) => {
      const anchor = relationLabelAnchor(link);
      const width = link.label.length * 6 + 8;
      const height = 14;
      const placed = placeLabelOffCards(anchor.x, anchor.y, width, height, cardRects);
      return {
        id: link.id,
        type: link.type,
        label: link.label,
        otherId: link.otherId,
        x: placed.x,
        y: placed.y,
      };
    });
  }, [relationLinks, layout.positions]);

  useEffect(() => {
    if (selectedPersonId == null && focusMode) setFocusMode(null);
  }, [selectedPersonId, focusMode]);

  const zoomBy = useCallback(
    (factor) => {
      const viewport = viewportRef.current;
      if (!viewport) return;
      const current = viewRef.current;
      const rect = viewport.getBoundingClientRect();
      const centerX = rect.width / 2;
      const centerY = rect.height / 2;
      const nextScale = clamp(current.scale * factor, MIN_SCALE, MAX_SCALE);

      send({
        type: 'SET_VIEW',
        scale: nextScale,
        x: centerX - (centerX - current.x) * (nextScale / current.scale),
        y: centerY - (centerY - current.y) * (nextScale / current.scale),
      });
    },
    [send]
  );

  useEffect(() => {
    if (!pendingFocusId || !state.matches('ready')) return;
    if (!layout.positions.has(pendingFocusId)) return;
    focusPerson(pendingFocusId);
    setPendingFocusId(null);
  }, [pendingFocusId, state, layout, focusPerson]);

  useEffect(() => {
    if (!pendingPlacement || !state.matches('ready')) return;
    const position = layout.positions.get(pendingPlacement.personId);
    if (!position) return;

    const dx = pendingPlacement.x - position.x;
    const dy = pendingPlacement.y - position.y;
    const { personId } = pendingPlacement;
    setPendingPlacement(null);

    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;

    send({ type: 'SET_PERSON_OFFSET', personId, dx, dy });
    fetch(`/api/person-offsets/${personId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dx, dy }),
    }).catch(() => {});
  }, [pendingPlacement, state, layout, send]);

  const clientToStage = useCallback((clientX, clientY) => {
    const viewport = viewportRef.current;
    if (!viewport) return { x: 0, y: 0 };
    const rect = viewport.getBoundingClientRect();
    const view = viewRef.current;
    return {
      x: (clientX - rect.left - view.x) / view.scale,
      y: (clientY - rect.top - view.y) / view.scale,
    };
  }, []);

  function dropPointFor(side, point) {
    if (side === 'left') {
      return { x: point.x - CARD_WIDTH, y: point.y - CARD_HEIGHT / 2 };
    }
    if (side === 'right') {
      return { x: point.x, y: point.y - CARD_HEIGHT / 2 };
    }
    return { x: point.x - CARD_WIDTH / 2, y: point.y - CARD_HEIGHT };
  }

  const startConnect = useCallback((person, side, event, point) => {
    event.stopPropagation();
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    connectDragRef.current = {
      pointerId: event.pointerId,
      sourceId: person.id,
      side,
      start: point,
      current: point,
      moved: false,
    };
    setConnectionDraft({ sourceId: person.id, side, start: point, current: point });
  }, []);

  const moveConnect = useCallback(
    (event) => {
      const drag = connectDragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      const current = clientToStage(event.clientX, event.clientY);
      drag.current = current;
      if (Math.hypot(current.x - drag.start.x, current.y - drag.start.y) > 6) {
        drag.moved = true;
      }
      setConnectionDraft({
        sourceId: drag.sourceId,
        side: drag.side,
        start: drag.start,
        current,
      });
    },
    [clientToStage]
  );

  const endConnect = useCallback(
    (event) => {
      const drag = connectDragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      const current = clientToStage(event.clientX, event.clientY);
      const moved =
        drag.moved ||
        Math.hypot(current.x - drag.start.x, current.y - drag.start.y) > 6;
      connectDragRef.current = null;
      setConnectionDraft(null);
      if (!moved) return;

      const source = people.find((person) => person.id === drag.sourceId);
      if (!source) return;

      setAddBranch({
        relativeId: source.id,
        relationship: drag.side === 'top' ? 'child' : 'spouse',
        placement: dropPointFor(drag.side, current),
      });
    },
    [clientToStage, people]
  );


  const startSectionDrag = useCallback(
    (person, event) => {
      if (event.altKey) {
        const existing = personOffsetsRef.current.find(
          (offset) => offset.personId === person.id
        );
        setSectionAnchorId(person.id);
        sectionDragRef.current = {
          mode: 'person',
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          personId: person.id,
          baseDx: existing?.dx ?? 0,
          baseDy: existing?.dy ?? 0,
          dx: existing?.dx ?? 0,
          dy: existing?.dy ?? 0,
          moved: false,
        };
        return;
      }

      const unit = unitByPersonId.get(person.id);
      if (!unit) return;

      const draggingSection = sectionUnit && sectionMemberIds.has(person.id);
      const dragUnit = draggingSection ? sectionUnit : unit;
      if (!draggingSection) setSectionAnchorId(person.id);

      const existing = sectionOffsetsRef.current.find(
        (offset) => offset.unitKey === dragUnit.key
      );

      sectionDragRef.current = {
        mode: 'unit',
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        unitKey: dragUnit.key,
        baseDx: existing?.dx ?? 0,
        baseDy: existing?.dy ?? 0,
        dx: existing?.dx ?? 0,
        dy: existing?.dy ?? 0,
        moved: false,
      };
    },
    [unitByPersonId, sectionUnit, sectionMemberIds]
  );

  const moveSection = useCallback(
    (event) => {
      const drag = sectionDragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;

      const dx = drag.baseDx + (event.clientX - drag.startX) / viewRef.current.scale;
      const dy = drag.baseDy + (event.clientY - drag.startY) / viewRef.current.scale;
      if (Math.abs(dx - drag.dx) < 0.4 && Math.abs(dy - drag.dy) < 0.4) return;

      drag.dx = dx;
      drag.dy = dy;
      drag.moved = true;

      if (drag.mode === 'person') {
        send({ type: 'SET_PERSON_OFFSET', personId: drag.personId, dx, dy });
      } else {
        send({ type: 'SET_SECTION_OFFSET', unitKey: drag.unitKey, dx, dy });
      }
    },
    [send]
  );

  const endSectionDrag = useCallback((event) => {
    const drag = sectionDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    sectionDragRef.current = null;
    if (!drag.moved) return;

    if (drag.mode === 'person') {
      fetch(`/api/person-offsets/${drag.personId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dx: drag.dx, dy: drag.dy }),
      }).catch(() => {});
      return;
    }

    fetch(`/api/section-offsets/${encodeURIComponent(drag.unitKey)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dx: drag.dx, dy: drag.dy }),
    }).catch(() => {});
  }, []);

  const toggleMoveMode = useCallback(() => {
    setMoveMode((current) => !current);
    setSectionAnchorId(null);
    send({ type: 'CLEAR_SELECTION' });
  }, [send]);

  const resetSectionPositions = useCallback(async () => {
    setSectionAnchorId(null);
    send({ type: 'CLEAR_SECTION_OFFSETS' });
    send({ type: 'CLEAR_PERSON_OFFSETS' });
    try {
      await Promise.all([
        fetch('/api/section-offsets', { method: 'DELETE' }),
        fetch('/api/person-offsets', { method: 'DELETE' }),
      ]);
    } catch {
      // the tree is already reset locally
    }
  }, [send]);

  const requestDeletePerson = useCallback((person) => {
    setDeleteRequest({
      ids: [person.id],
      title: `Delete ${person.name}?`,
      message:
        'This removes the person from the tree along with their relationships and media. This cannot be undone.',
      confirmLabel: 'Delete person',
    });
  }, []);

  const requestDeleteSection = useCallback(() => {
    if (sectionMemberIds.size === 0) return;
    const ids = [...sectionMemberIds];
    const count = ids.length;
    setDeleteRequest({
      ids,
      title: count === 1 ? 'Delete this person?' : 'Delete this branch?',
      message:
        count === 1
          ? 'This removes the person from the tree along with their relationships and media. This cannot be undone.'
          : `${count} people in this branch, their relationships and their media will be removed. This cannot be undone.`,
      confirmLabel: count === 1 ? 'Delete person' : `Delete ${count} people`,
    });
  }, [sectionMemberIds]);

  const performDelete = useCallback(async () => {
    const ids = deleteRequest?.ids ?? [];
    if (ids.length === 0) return;

    const response =
      ids.length === 1
        ? await fetch(`/api/people/${ids[0]}`, { method: 'DELETE' })
        : await fetch('/api/people/delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids }),
          });

    if (!response.ok) {
      const payload = await response.json().catch(() => null);
      throw new Error(payload?.error || 'Could not delete from the tree.');
    }

    setSectionAnchorId(null);
    send({ type: 'CLEAR_SELECTION' });
    send({ type: 'REFRESH' });
  }, [deleteRequest, send]);

  function handlePersonCreated(person) {
    const placement = addBranch?.placement ?? null;
    setAddBranch(null);
    if (person?.id) {
      if (placement) {
        setPendingPlacement({ personId: person.id, x: placement.x, y: placement.y });
      } else {
        setPendingFocusId(person.id);
      }
    }
    send({ type: 'REFRESH' });
  }

  function handlePointerDown(event) {
    if (event.button !== 0) return;
    if (event.target.closest('[data-no-pan]')) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    setDragging(true);
  }
  function handlePointerMove(event) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!dx && !dy) return;
    drag.x = event.clientX;
    drag.y = event.clientY;
    send({ type: 'PAN_BY', dx, dy });
  }

  function handlePointerEnd(event) {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
  }

  function handleUploaded() {
    send({ type: 'CLOSE_UPLOAD' });
    send({ type: 'REFRESH' });
  }

  const [editingSettings, setEditingSettings] = useState(false);
  const [settingsDraft, setSettingsDraft] = useState({ familyName: '', icon: '', primaryColor: '#14382c', secondaryColor: '#2f6d5a', tertiaryColor: '#b8863b' });
  const [savingSettings, setSavingSettings] = useState(false);

  const selectedPerson = selectedPersonId
    ? people.find((person) => person.id === selectedPersonId) ?? null
    : null;
  const selectedFamily =
    selectedPerson && familyForPerson(selectedPerson.id, people, marriages, parentChild);
  const uploadPerson = uploadPersonId
    ? people.find((person) => person.id === uploadPersonId) ?? null
    : null;
  const addRelative = addBranch
    ? people.find((person) => person.id === addBranch.relativeId) ?? null
    : null;
  const connectionGhost = connectionDraft
    ? dropPointFor(connectionDraft.side, connectionDraft.current)
    : null;
  const connectionLabel =
    connectionDraft?.side === 'top' ? 'New child' : 'New spouse';

  function openSettings() {
    setSettingsDraft({
      familyName: settings?.familyName || 'Mokoena Family Tree',
      icon: settings?.icon || 'M',
      primaryColor: settings?.primaryColor || '#14382c',
      secondaryColor: settings?.secondaryColor || '#2f6d5a',
      tertiaryColor: settings?.tertiaryColor || '#b8863b',
    });
    setEditingSettings(true);
  }

  async function saveSettings(event) {
    event.preventDefault();
    if (savingSettings) return;
    setSavingSettings(true);
    try {
      const response = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          familyName: settingsDraft.familyName || 'Mokoena Family Tree',
          icon: settingsDraft.icon || 'M',
          primaryColor: settingsDraft.primaryColor || '#14382c',
          secondaryColor: settingsDraft.secondaryColor || '#2f6d5a',
          tertiaryColor: settingsDraft.tertiaryColor || '#b8863b',
        }),
      });
      if (!response.ok) throw new Error('Could not save settings.');
      setEditingSettings(false);
      send({ type: 'REFRESH' });
    } finally {
      setSavingSettings(false);
    }
  }

  useEffect(() => {
    const root = document.documentElement;
    const s = settings || {};
    root.style.setProperty('--forest', s.primaryColor || '#14382c');
    root.style.setProperty('--forest-deep', s.primaryColor || '#14382c');
    root.style.setProperty('--moss', s.secondaryColor || '#2f6d5a');
    root.style.setProperty('--gold', s.tertiaryColor || '#b8863b');
  }, [settings]);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <button className="brand__mark brand__mark--button" aria-label="Edit family name and icon" onClick={openSettings} type="button">
            {settings?.icon || 'M'}
          </button>
          <div>
            <p className="eyebrow">Family archive</p>
            <button className="brand__title-button" type="button" onClick={openSettings} aria-label="Edit family name">
              <h1>{settings?.familyName || 'Mokoena Family Tree'}</h1>
            </button>
          </div>
        </div>

        <div className="topbar__meta">
          <span>{people.length} people</span>
          <span className="dot" aria-hidden="true" />
          <span>{marriages.length} marriages</span>
          <span className="dot" aria-hidden="true" />
          <span>{Math.round(scale * 100)}% zoom</span>
        </div>

        <div className="controls" data-no-pan>
          <div className="search">
            <span className="search__icon" aria-hidden="true">⌕</span>
            <input
              ref={searchInputRef}
              className="search__input"
              type="search"
              placeholder="Find a person…"
              value={searchQuery}
              onChange={(event) => {
                setSearchQuery(event.target.value);
                setSearchOpen(true);
              }}
              onFocus={() => setSearchOpen(true)}
              onBlur={() => window.setTimeout(() => setSearchOpen(false), 120)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  chooseSearchResult(searchResults[0]);
                } else if (event.key === 'Escape') {
                  setSearchQuery('');
                  setSearchOpen(false);
                  event.currentTarget.blur();
                }
              }}
              aria-label="Search people"
            />
            {searchOpen && searchQuery.trim() && (
              <div className="search__results" role="listbox">
                {searchResults.length === 0 ? (
                  <p className="search__empty">No matches</p>
                ) : (
                  searchResults.map((person) => (
                    <button
                      key={person.id}
                      type="button"
                      className="search__result"
                      role="option"
                      onMouseDown={(event) => {
                        event.preventDefault();
                        chooseSearchResult(person);
                      }}
                    >
                      <span className="search__result-name">{person.name}</span>
                      <span className="search__result-meta">
                        {person.birthDate ? person.birthDate.slice(0, 4) : 'Year unknown'}
                        {person.deathDate ? ` – ${person.deathDate.slice(0, 4)}` : ''}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
          <button className="icon-button" type="button" onClick={() => zoomBy(1 / 1.25)} aria-label="Zoom out">
            −
          </button>
          <button className="icon-button" type="button" onClick={() => zoomBy(1.25)} aria-label="Zoom in">
            +
          </button>
          <button className="btn btn--light" type="button" onClick={fitToScreen}>
            Fit tree
          </button>
          <button
            className="btn btn--light"
            type="button"
            onClick={() => setRelationshipOpen(true)}
          >
            How related?
          </button>
          <button
            className={`btn ${timelineOpen ? 'btn--primary' : 'btn--light'}`}
            type="button"
            onClick={() => (timelineOpen ? closeTimeline() : openTimeline())}
            aria-pressed={timelineOpen}
            disabled={!timelineBounds}
            title={timelineBounds ? 'Browse the family timeline' : 'Add dates to people or marriages first'}
          >
            Timeline
          </button>
          <button
            className="btn btn--light"
            type="button"
            onClick={() => setAddBranch({ relativeId: null })}
          >
            + Add branch
          </button>
          <button
            className={`btn ${moveMode ? 'btn--primary' : 'btn--light'}`}
            type="button"
            onClick={toggleMoveMode}
            aria-pressed={moveMode}
          >
            {moveMode ? 'Done moving' : 'Move branches'}
          </button>
        </div>
      </header>

      <main className="workspace">
        <div
          ref={viewportRef}
          className={`viewport${dragging ? ' is-dragging' : ''}${moveMode ? ' is-moving' : ''}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
        >
          <div
            className="stage"
            style={{
              width: layout.width,
              height: layout.height,
              transform: `translate(${x}px, ${y}px) scale(${scale})`,
            }}
          >
            <svg
              className="tree-edges"
              width={layout.width}
              height={layout.height}
              aria-hidden="true"
            >
              {layout.trunks.map((trunk) => {
                const sway = 9;
                const path = `M ${trunk.x} ${trunk.y1} C ${trunk.x - sway} ${trunk.y1 + 24}, ${trunk.x + sway} ${trunk.y2 - 28}, ${trunk.x} ${trunk.y2}`;
                return (
                  <g key={trunk.id}>
                    <path className="tree-trunk" d={path} />
                    <path className="tree-trunk__core" d={path} />
                  </g>
                );
              })}
              {layout.edges.map((edge) => {
                const lineageDimmed = Boolean(lineageIds) && !lineageIds.has(edge.childId);
                const timeDimmed =
                  Boolean(aliveIds) &&
                  (!aliveIds.has(edge.childId) ||
                    (edge.parentId != null && !aliveIds.has(edge.parentId)));
                const dimClass = lineageDimmed || timeDimmed ? ' is-dimmed' : '';
                return (
                  <g key={edge.id}>
                    <path d={edgePath(edge)} className={`tree-edge${dimClass}`} />
                    <text
                      className={`edge-label edge-label--child${dimClass}`}
                      x={(edge.from.x + edge.to.x) / 2}
                      y={(edge.from.y + edge.to.y) / 2 - 4}
                    >
                      {edge.label}
                    </text>
                  </g>
                );
              })}
              {layout.marriageLinks.map((link) => {
                const mx = (link.x1 + link.x2) / 2;
                const my = (link.y1 + link.y2) / 2;
                const lineageDimmed =
                  Boolean(lineageIds) &&
                  !(lineageIds.has(link.person1Id) || lineageIds.has(link.person2Id));
                const pairKey = `${Math.min(link.person1Id, link.person2Id)}-${Math.max(
                  link.person1Id,
                  link.person2Id
                )}`;
                const timeDimmed =
                  Boolean(activeMarriagePairs) && !activeMarriagePairs.has(pairKey);
                const dimClass = lineageDimmed || timeDimmed ? ' is-dimmed' : '';
                return (
                  <g key={link.id}>
                    <line
                      x1={link.x1}
                      y1={link.y1}
                      x2={link.x2}
                      y2={link.y2}
                      className={`marriage-line${dimClass}`}
                    />
                    <circle cx={mx} cy={my} r="5" className={`marriage-dot${dimClass}`} />
                    <text className={`edge-label edge-label--spouse${dimClass}`} x={mx} y={my - 10}>
                      {link.label}
                    </text>
                  </g>
                );
              })}
              {relationLinks.map((link) => {
                const bend = Math.max(28, Math.abs(link.x2 - link.x1) * 0.1);
                let d;
                if (link.goesDown) {
                  const botY = Math.max(link.y1, link.y2) + bend;
                  d = `M ${link.x1} ${link.y1} C ${link.x1} ${botY}, ${link.x2} ${botY}, ${link.x2} ${link.y2}`;
                } else {
                  const topY = Math.min(link.y1, link.y2) - bend;
                  d = `M ${link.x1} ${link.y1} C ${link.x1} ${topY}, ${link.x2} ${topY}, ${link.x2} ${link.y2}`;
                }
                const lineageDimmed = Boolean(lineageIds) && !lineageIds.has(link.otherId);
                const timeDimmed =
                  Boolean(aliveIds) &&
                  (!aliveIds.has(link.otherId) || !aliveIds.has(selectedPersonId));
                return (
                  <path
                    key={link.id}
                    d={d}
                    className={`relation-line relation-line--${link.type}${
                      lineageDimmed || timeDimmed ? ' is-dimmed' : ''
                    }`}
                  />
                );
              })}
            </svg>

            {connectionDraft && (
              <svg
                className="connect-overlay"
                width={layout.width}
                height={layout.height}
                aria-hidden="true"
              >
                <line
                  x1={connectionDraft.start.x}
                  y1={connectionDraft.start.y}
                  x2={connectionDraft.current.x}
                  y2={connectionDraft.current.y}
                  className="connect-line"
                />
                <circle
                  cx={connectionDraft.current.x}
                  cy={connectionDraft.current.y}
                  r="5"
                  className="connect-dot"
                />
              </svg>
            )}

            {people.map((person) => {
              const position = layout.positions.get(person.id);
              if (!position) return null;
              return (
                <PersonCard
                  key={person.id}
                  person={person}
                  position={position}
                  selected={selectedPersonId === person.id}
                  moveMode={moveMode}
                  dimmed={
                    (Boolean(lineageIds) && !lineageIds.has(person.id)) ||
                    (Boolean(aliveIds) && !aliveIds.has(person.id))
                  }
                  sectionSelected={sectionMemberIds.has(person.id)}
                  onSelect={focusPerson}
                  onSectionDragStart={startSectionDrag}
                  onSectionDragMove={moveSection}
                  onSectionDragEnd={endSectionDrag}
                  onStartConnect={startConnect}
                  onConnectMove={moveConnect}
                  onConnectEnd={endConnect}
                />
              );
            })}

            {relationLinkLabels.length > 0 && (
              <svg
                className="relation-labels"
                width={layout.width}
                height={layout.height}
                aria-hidden="true"
              >
                {relationLinkLabels.map((label) => {
                  const lineageDimmed = Boolean(lineageIds) && !lineageIds.has(label.otherId);
                  const timeDimmed =
                    Boolean(aliveIds) &&
                    (!aliveIds.has(label.otherId) || !aliveIds.has(selectedPersonId));
                  return (
                    <text
                      key={label.id}
                      className={`edge-label edge-label--${label.type}${
                        lineageDimmed || timeDimmed ? ' is-dimmed' : ''
                      }`}
                      x={label.x}
                      y={label.y}
                    >
                      {label.label}
                    </text>
                  );
                })}
              </svg>
            )}

            {connectionDraft && connectionGhost && (
              <div
                className="connect-ghost"
                style={{
                  left: connectionGhost.x,
                  top: connectionGhost.y,
                  width: CARD_WIDTH,
                  height: CARD_HEIGHT,
                }}
              >
                <span className="connect-ghost__plus" aria-hidden="true">
                  +
                </span>
                <span className="connect-ghost__label">{connectionLabel}</span>
              </div>
            )}
          </div>

          <div className="legend" data-no-pan>
            <span className="legend__item">
              <span className="legend__swatch legend__swatch--male" /> Male
            </span>
            <span className="legend__item">
              <span className="legend__swatch legend__swatch--female" /> Female
            </span>
            <span className="legend__item">
              <span className="legend__swatch legend__swatch--married" /> Spouse
            </span>
            <span className="legend__item">
              <span className="legend__swatch legend__swatch--child" /> Child
            </span>
            <span className="legend__item">
              <span className="legend__swatch legend__swatch--sibling" /> Sibling
            </span>
            <span className="legend__item">
              <span className="legend__swatch legend__swatch--cousin" /> Cousin
            </span>
            <span className="legend__item">
              <span className="legend__swatch legend__swatch--aunt-uncle" /> Aunt/Uncle
            </span>
            <span className="legend__item">
              <span className="legend__swatch legend__swatch--extended" /> Extended (on click)
            </span>
          </div>

          {selectedPerson && !moveMode && (
            <div className="focus-bar" data-no-pan>
              <span className="focus-bar__label">Highlight</span>
              {[
                ['ancestors', 'Ancestors'],
                ['descendants', 'Descendants'],
                ['lineage', 'Lineage'],
                ['couple', 'Couple'],
              ].map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  className={`focus-chip${focusMode === mode ? ' is-active' : ''}`}
                  aria-pressed={focusMode === mode}
                  onClick={() => setFocusMode((current) => (current === mode ? null : mode))}
                >
                  {label}
                </button>
              ))}
              {focusMode && (
                <button
                  type="button"
                  className="focus-chip focus-chip--clear"
                  onClick={() => setFocusMode(null)}
                >
                  Clear
                </button>
              )}
            </div>
          )}

          {timelineOpen && timelineBounds && (
            <TimelinePanel
              year={timelineYear}
              bounds={timelineBounds}
              events={timelineEvents}
              totalPeople={people.length}
              aliveCount={aliveIds ? aliveIds.size : people.length}
              playing={timelinePlaying}
              onTogglePlay={toggleTimelinePlay}
              onChangeYear={(year) => {
                setTimelinePlaying(false);
                setTimelineYear(year);
              }}
              onShowAll={() => {
                setTimelinePlaying(false);
                setTimelineYear(null);
              }}
              onClose={closeTimeline}
              onPickEvent={pickTimelineEvent}
            />
          )}

          <p className="hint" data-no-pan>
            {moveMode
              ? 'Drag a card to move its branch · Alt/Option-drag to move just that card'
              : 'Drag a connection point to add family · Scroll to zoom · Click to focus · Press / to search'}
          </p>

          {moveMode && (
            <div className="move-banner" data-no-pan>
              <div>
                <strong>Move branches</strong>
                <span>
                  {sectionMemberIds.size
                    ? `${sectionMemberIds.size} people highlighted · Alt/Option-drag moves one card`
                    : 'Drag any person to move their branch'}
                </span>
              </div>
              <div className="move-banner__actions">
                {sectionMemberIds.size > 0 && (
                  <button className="btn btn--danger" type="button" onClick={requestDeleteSection}>
                    {sectionMemberIds.size === 1
                      ? 'Delete person'
                      : `Delete branch (${sectionMemberIds.size})`}
                  </button>
                )}
                <button
                  className="btn btn--ghost"
                  type="button"
                  onClick={resetSectionPositions}
                >
                  Reset positions
                </button>
                <button className="btn btn--primary" type="button" onClick={toggleMoveMode}>
                  Done
                </button>
              </div>
            </div>
          )}

          {state.matches('loading') && (
            <div className="status-card" role="status">
              <span className="spinner" aria-hidden="true" />
              <p>Loading the family archive…</p>
            </div>
          )}

          {state.matches('error') && (
            <div className="status-card status-card--error" role="alert">
              <p>{error}</p>
              <button className="btn btn--primary" type="button" onClick={() => send({ type: 'RETRY' })}>
                Try again
              </button>
            </div>
          )}
        </div>

        {selectedPerson && selectedFamily && (
          <PersonPanel
            person={selectedPerson}
            family={selectedFamily}
            onClose={() => send({ type: 'CLEAR_SELECTION' })}
            onUpload={(personId) => send({ type: 'OPEN_UPLOAD', personId })}
            onAddBranch={(personId) => setAddBranch({ relativeId: personId, relationship: 'child' })}
            onSelectPerson={(personId) => focusPerson(personId)}
            onDelete={requestDeletePerson}
            onUpdated={() => send({ type: 'REFRESH' })}
          />
        )}
      </main>

      {uploadPerson && (
        <UploadModal
          person={uploadPerson}
          onClose={() => send({ type: 'CLOSE_UPLOAD' })}
          onUploaded={handleUploaded}
        />
      )}

      {addBranch && (
        <AddPersonModal
          relative={addRelative}
          initialRelationship={addBranch.relationship ?? null}
          onClose={() => setAddBranch(null)}
          onCreated={handlePersonCreated}
        />
      )}

      {deleteRequest && (
        <ConfirmDeleteModal
          title={deleteRequest.title}
          message={deleteRequest.message}
          confirmLabel={deleteRequest.confirmLabel}
          onClose={() => setDeleteRequest(null)}
          onConfirm={performDelete}
        />
      )}

      {relationshipOpen && (
        <RelationshipModal
          people={people}
          marriages={marriages}
          parentChild={parentChild}
          initialPersonId={selectedPersonId}
          onClose={() => setRelationshipOpen(false)}
        />
      )}

      {editingSettings && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !savingSettings) setEditingSettings(false);
          }}
        >
          <div className="add-modal add-modal--compact" role="dialog" aria-modal="true" aria-label="Edit family details">
            <header className="add-modal__header">
              <div>
                <p className="eyebrow">Family details</p>
                <h2>Edit family name</h2>
              </div>
              <button className="icon-button" type="button" onClick={() => setEditingSettings(false)} disabled={savingSettings} aria-label="Close">
                ×
              </button>
            </header>
            <form onSubmit={saveSettings}>
              <div className="form-grid">
                <label className="field field--full">
                  <span>Family name</span>
                  <input type="text" value={settingsDraft.familyName} onChange={(e) => setSettingsDraft((c) => ({ ...c, familyName: e.target.value }))} disabled={savingSettings} />
                </label>
                <label className="field">
                  <span>Icon (letter/emoji)</span>
                  <input type="text" value={settingsDraft.icon} maxLength={8} onChange={(e) => setSettingsDraft((c) => ({ ...c, icon: e.target.value }))} disabled={savingSettings} />
                </label>
                <label className="field">
                  <span>Primary color (header)</span>
                  <input type="color" value={settingsDraft.primaryColor} onChange={(e) => setSettingsDraft((c) => ({ ...c, primaryColor: e.target.value }))} disabled={savingSettings} />
                </label>
                <label className="field">
                  <span>Secondary color (actions)</span>
                  <input type="color" value={settingsDraft.secondaryColor} onChange={(e) => setSettingsDraft((c) => ({ ...c, secondaryColor: e.target.value }))} disabled={savingSettings} />
                </label>
                <label className="field">
                  <span>Tertiary color (accents)</span>
                  <input type="color" value={settingsDraft.tertiaryColor} onChange={(e) => setSettingsDraft((c) => ({ ...c, tertiaryColor: e.target.value }))} disabled={savingSettings} />
                </label>
              </div>
              <footer className="add-modal__footer">
                <button type="button" className="btn btn--ghost" onClick={() => setEditingSettings(false)} disabled={savingSettings}>Cancel</button>
                <button type="submit" className="btn btn--primary" disabled={savingSettings}>{savingSettings ? 'Saving…' : 'Save'}</button>
              </footer>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
