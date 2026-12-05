import { useEffect, useMemo, useState } from 'react';
import { describeRelationship } from '../relationships';

export default function RelationshipModal({
  people,
  marriages,
  parentChild,
  initialPersonId,
  onClose,
}) {
  const sortedPeople = useMemo(
    () => [...people].sort((a, b) => a.name.localeCompare(b.name)),
    [people]
  );

  const [aId, setAId] = useState(() =>
    initialPersonId != null ? initialPersonId : sortedPeople[0]?.id ?? null
  );
  const [bId, setBId] = useState(() => {
    const firstId = initialPersonId != null ? initialPersonId : sortedPeople[0]?.id ?? null;
    return sortedPeople.find((person) => person.id !== firstId)?.id ?? firstId;
  });

  useEffect(() => {
    const handleKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  const result = useMemo(
    () =>
      aId != null && bId != null
        ? describeRelationship(aId, bId, people, marriages, parentChild)
        : null,
    [aId, bId, people, marriages, parentChild]
  );

  function swap() {
    setAId(bId);
    setBId(aId);
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="add-modal add-modal--compact relationship-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Relationship calculator"
      >
        <header className="add-modal__header">
          <div>
            <p className="eyebrow">Relationship calculator</p>
            <h2>How are they related?</h2>
          </div>
          <button className="icon-button" type="button" onClick={onClose} aria-label="Close">
            <span aria-hidden="true">×</span>
          </button>
        </header>

        <div className="relationship-picker">
          <label className="field">
            <span>Person A</span>
            <select value={aId ?? ''} onChange={(event) => setAId(Number(event.target.value))}>
              {sortedPeople.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </select>
          </label>

          <button
            className="relationship-swap"
            type="button"
            onClick={swap}
            aria-label="Swap person A and person B"
            title="Swap"
          >
            ⇄
          </button>

          <label className="field">
            <span>Person B</span>
            <select value={bId ?? ''} onChange={(event) => setBId(Number(event.target.value))}>
              {sortedPeople.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        {result && (
          <div className={`relationship-result relationship-result--${result.kind}`}>
            <p className="relationship-result__sentence">{result.sentence}</p>
            {result.relation && result.kind !== 'self' && (
              <span className="relationship-result__relation">{result.relation}</span>
            )}
            {result.detail && <p className="relationship-result__detail">{result.detail}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
