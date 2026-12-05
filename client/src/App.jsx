import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMachine } from '@xstate/react';
import { familyTreeMachine, familyForPerson } from './machine';
import { buildLayout, CARD_HEIGHT, CARD_WIDTH } from './layout';
import PersonCard from './components/PersonCard';
import PersonPanel from './components/PersonPanel';
import UploadModal from './components/UploadModal';
import AddPersonModal from './components/AddPersonModal';
import ConfirmDeleteModal from './components/ConfirmDeleteModal';

const MIN_SCALE = 0.16;
const MAX_SCALE = 2.8;

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function edgePath(edge) {
  const midY = edge.from.y + (edge.to.y - edge.from.y) / 2;
  return `M ${edge.from.x} ${edge.from.y} C ${edge.from.x} ${midY}, ${edge.to.x} ${midY}, ${edge.to.x} ${edge.to.y}`;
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
  const viewportRef = useRef(null);
  const dragRef = useRef(null);
  const sectionDragRef = useRef(null);
  const connectDragRef = useRef(null);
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
      return { id: l.id, type: l.type, label: l.label, x1, y1, x2, y2, goesUp, goesDown };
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
  const [settingsDraft, setSettingsDraft] = useState({ familyName: '', icon: '' });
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
        }),
      });
      if (!response.ok) throw new Error('Could not save settings.');
      setEditingSettings(false);
      send({ type: 'REFRESH' });
    } finally {
      setSavingSettings(false);
    }
  }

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
              {layout.edges.map((edge) => (
                <g key={edge.id}>
                  <path d={edgePath(edge)} className="tree-edge" />
                  <text
                    className="edge-label edge-label--child"
                    x={(edge.from.x + edge.to.x) / 2}
                    y={(edge.from.y + edge.to.y) / 2 - 4}
                  >
                    {edge.label}
                  </text>
                </g>
              ))}
              {layout.marriageLinks.map((link) => {
                const mx = (link.x1 + link.x2) / 2;
                const my = (link.y1 + link.y2) / 2;
                return (
                  <g key={link.id}>
                    <line
                      x1={link.x1}
                      y1={link.y1}
                      x2={link.x2}
                      y2={link.y2}
                      className="marriage-line"
                    />
                    <circle cx={mx} cy={my} r="5" className="marriage-dot" />
                    <text className="edge-label edge-label--spouse" x={mx} y={my - 10}>
                      {link.label}
                    </text>
                  </g>
                );
              })}
              {relationLinks.map((link) => {
                const midX = (link.x1 + link.x2) / 2;
                const sameLevel = !link.goesUp && !link.goesDown;
                const bend = Math.max(28, Math.abs(link.x2 - link.x1) * 0.1);
                let d;
                let labelX = midX;
                let labelY;
                if (sameLevel) {
                  const topY = Math.min(link.y1, link.y2) - bend;
                  d = `M ${link.x1} ${link.y1} C ${link.x1} ${topY}, ${link.x2} ${topY}, ${link.x2} ${link.y2}`;
                  labelY = topY + 10;
                } else if (link.goesDown) {
                  const botY = Math.max(link.y1, link.y2) + bend;
                  d = `M ${link.x1} ${link.y1} C ${link.x1} ${botY}, ${link.x2} ${botY}, ${link.x2} ${link.y2}`;
                  labelY = botY - 4;
                } else {
                  const topY = Math.min(link.y1, link.y2) - bend;
                  d = `M ${link.x1} ${link.y1} C ${link.x1} ${topY}, ${link.x2} ${topY}, ${link.x2} ${link.y2}`;
                  labelY = topY + 10;
                }
                return (
                  <g key={link.id}>
                    <path d={d} className={`relation-line relation-line--${link.type}`} />
                    <text className={`edge-label edge-label--${link.type}`} x={labelX} y={labelY}>
                      {link.label}
                    </text>
                  </g>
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
              <span className="legend__swatch legend__swatch--extended" /> Extended (on click)
            </span>
          </div>

          <p className="hint" data-no-pan>
            {moveMode
              ? 'Drag a card to move its branch · Alt/Option-drag to move just that card'
              : 'Drag a connection point to add family · Scroll to zoom · Click to focus'}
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
