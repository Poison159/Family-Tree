import { useEffect, useState } from 'react';

const RELATIONSHIPS = [
  { value: 'child', label: 'Child' },
  { value: 'spouse', label: 'Spouse' },
  { value: 'parent', label: 'Parent' },
];

const PARENT_TYPES = [
  { value: 'biological', label: 'Biological' },
  { value: 'adoptive', label: 'Adoptive' },
  { value: 'step', label: 'Step' },
  { value: 'guardian', label: 'Guardian' },
  { value: 'foster', label: 'Foster' },
];

export default function AddPersonModal({
  relative,
  initialRelationship = null,
  onClose,
  onCreated,
}) {
  const [relationship, setRelationship] = useState(
    relative ? initialRelationship ?? 'child' : 'root'
  );
  const [form, setForm] = useState({
    name: '',
    gender: 'female',
    birthDate: '',
    deathDate: '',
    bio: '',
    startDate: '',
    relationshipType: 'biological',
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    const handleKey = (event) => {
      if (event.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose, submitting]);

  function update(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return;

    if (!form.name.trim()) {
      setError('A name is required.');
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const response = await fetch('/api/people', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: form.name,
          gender: form.gender,
          birthDate: form.birthDate || null,
          deathDate: form.deathDate || null,
          bio: form.bio || null,
          relativeId: relative ? relative.id : null,
          relationship: relative ? relationship : null,
          relationshipType: form.relationshipType,
          startDate: relationship === 'spouse' ? form.startDate || null : null,
        }),
      });

      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.error || 'Could not add the family member.');
      }

      const person = await response.json();
      onCreated(person);
    } catch (submitError) {
      setError(submitError.message);
      setSubmitting(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !submitting) onClose();
      }}
    >
      <div className="add-modal" role="dialog" aria-modal="true" aria-label="Add a family member">
        <header className="add-modal__header">
          <div>
            <p className="eyebrow">Grow the tree</p>
            <h2>{relative ? `Add to ${relative.name}` : 'Add a family branch'}</h2>
          </div>
          <button
            className="icon-button"
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close add member dialog"
          >
            ×
          </button>
        </header>

        <form onSubmit={handleSubmit}>
          {relative ? (
            <div className="relationship-choice">
              <span className="field__label">Relationship to {relative.name}</span>
              <div className="segmented" role="group" aria-label="Relationship">
                {RELATIONSHIPS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={`segmented__option${relationship === option.value ? ' is-active' : ''}`}
                    onClick={() => setRelationship(option.value)}
                    disabled={submitting}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <p className="add-modal__note">
              This starts a new, unconnected branch. You can connect it to the rest of the
              family later by adding a spouse, child or parent.
            </p>
          )}

          <div className="form-grid">
            <label className="field field--full">
              <span>Full name</span>
              <input
                autoFocus
                type="text"
                value={form.name}
                onChange={(event) => update('name', event.target.value)}
                placeholder="e.g. Naledi Mokoena"
                disabled={submitting}
              />
            </label>

            <label className="field">
              <span>Gender</span>
              <select
                value={form.gender}
                onChange={(event) => update('gender', event.target.value)}
                disabled={submitting}
              >
                <option value="female">Female</option>
                <option value="male">Male</option>
                <option value="other">Other</option>
              </select>
            </label>

            <label className="field">
              <span>Birth date</span>
              <input
                type="date"
                value={form.birthDate}
                onChange={(event) => update('birthDate', event.target.value)}
                disabled={submitting}
              />
            </label>

            <label className="field">
              <span>Death date</span>
              <input
                type="date"
                value={form.deathDate}
                onChange={(event) => update('deathDate', event.target.value)}
                disabled={submitting}
              />
            </label>

            {(relationship === 'child' || relationship === 'parent') && (
              <label className="field">
                <span>Relationship type</span>
                <select
                  value={form.relationshipType}
                  onChange={(event) => update('relationshipType', event.target.value)}
                  disabled={submitting}
                >
                  {PARENT_TYPES.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {relationship === 'spouse' && (
              <label className="field">
                <span>Marriage date</span>
                <input
                  type="date"
                  value={form.startDate}
                  onChange={(event) => update('startDate', event.target.value)}
                  disabled={submitting}
                />
              </label>
            )}

            <label className="field field--full">
              <span>Bio</span>
              <textarea
                rows={3}
                value={form.bio}
                onChange={(event) => update('bio', event.target.value)}
                placeholder="A short story or note about this person"
                disabled={submitting}
              />
            </label>
          </div>

          {error && <p className="form-error">{error}</p>}

          <footer className="add-modal__footer">
            <button type="button" className="btn btn--ghost" onClick={onClose} disabled={submitting}>
              Cancel
            </button>
            <button type="submit" className="btn btn--primary" disabled={submitting}>
              {submitting ? 'Adding…' : 'Add to family'}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
