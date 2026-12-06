import { useEffect, useState } from 'react';

function year(value) {
  return value ? value.slice(0, 4) : null;
}

function initials(name) {
  return (name || '')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');
}

const GRADIENTS = [
  ['#5f7868', '#33503f'],
  ['#7a5a6a', '#4a3040'],
  ['#6b7c9a', '#3a4a66'],
  ['#8a6a4a', '#5a3e2a'],
  ['#5a7a7a', '#2f5252'],
  ['#7a6a8a', '#4a3e5a'],
  ['#6a8a6a', '#3e5a3e'],
  ['#8a6a6a', '#5a3e3e'],
  ['#5f7a8a', '#345062'],
  ['#8a7a5a', '#5c5036'],
];

function gradientFor(name) {
  const s = (name || 'x');
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  const [a, b] = GRADIENTS[h % GRADIENTS.length];
  return `linear-gradient(140deg, ${a}, ${b})`;
}

const MARRIAGE_STATUS_LABELS = {
  married: 'Married',
  divorced: 'Divorced',
  separated: 'Separated',
  widowed: 'Widowed',
};

const PARENT_TYPE_LABELS = {
  biological: 'Biological',
  adoptive: 'Adoptive',
  step: 'Step',
  guardian: 'Guardian',
  foster: 'Foster',
};

function marriageSuffix(marriage) {
  const start = year(marriage.startDate);
  const end = year(marriage.endDate);
  const status = marriage.status || 'married';
  if (status === 'divorced') return end ? `div. ${end}` : 'divorced';
  if (status === 'separated') return end ? `sep. ${end}` : 'separated';
  if (status === 'widowed') return end ? `wid. ${end}` : 'widowed';
  if (end) return start ? `${start}–${end}` : `– ${end}`;
  return start ? `m. ${start}` : null;
}

function parentTypeSuffix(link) {
  const type = link?.relationshipType || 'biological';
  return type === 'biological' ? null : type;
}

function PersonChip({ person, onSelect, suffix }) {
  return (
    <button className="relation-chip" type="button" onClick={() => onSelect(person.id)}>
      <span>{person.name}</span>
      {suffix && <small>{suffix}</small>}
    </button>
  );
}

export default function PersonPanel({
  person,
  family,
  onClose,
  onUpload,
  onAddBranch,
  onSelectPerson,
  onDelete,
  onUpdated,
}) {
  const born = year(person.birthDate);
  const died = year(person.deathDate);
  const media = person.media ?? [];
  const isPlaceholder = (url) => typeof url === 'string' && /\/uploads\/seed-\d+\.svg$/.test(url);
  const mostRecentImage = media
    .filter((item) => item.mediaType === 'image' && !isPlaceholder(item.url))
    .slice()
    .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0) || b.id - a.id)[0];
  const explicitAvatar = person.avatar && !isPlaceholder(person.avatar) ? person.avatar : null;
  const avatar = explicitAvatar || mostRecentImage?.url;
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [form, setForm] = useState({ name: '', gender: 'other', birthDate: '', deathDate: '', bio: '' });
  const [editingMediaId, setEditingMediaId] = useState(null);
  const [editingMediaName, setEditingMediaName] = useState('');
  const [mediaBusyId, setMediaBusyId] = useState(null);
  const [activeMediaId, setActiveMediaId] = useState(null);
  const [editingMarriageId, setEditingMarriageId] = useState(null);
  const [marriageDraft, setMarriageDraft] = useState({
    status: 'married',
    startDate: '',
    endDate: '',
  });
  const [marriageBusy, setMarriageBusy] = useState(false);
  const [editingParentLinkId, setEditingParentLinkId] = useState(null);
  const [parentLinkDraft, setParentLinkDraft] = useState('biological');
  const [parentLinkBusy, setParentLinkBusy] = useState(false);
  const [relationError, setRelationError] = useState(null);

  useEffect(() => {
    setEditing(false);
    setError(null);
    setEditingMediaId(null);
    setMediaBusyId(null);
    setActiveMediaId(null);
    setEditingMarriageId(null);
    setMarriageBusy(false);
    setEditingParentLinkId(null);
    setParentLinkBusy(false);
    setRelationError(null);
  }, [person.id]);

  function startEdit() {
    setForm({
      name: person.name || '',
      gender: person.gender || 'other',
      birthDate: person.birthDate || '',
      deathDate: person.deathDate || '',
      bio: person.bio || '',
    });
    setError(null);
    setEditing(true);
  }

  function update(field, value) { setForm((c) => ({ ...c, [field]: value })); }

  async function saveEdit(event) {
    event.preventDefault();
    if (saving) return;
    if (!form.name.trim()) { setError('A name is required.'); return; }
    setSaving(true); setError(null);
    try {
      const response = await fetch(`/api/people/${person.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: form.name,
          gender: form.gender,
          birthDate: form.birthDate || null,
          deathDate: form.deathDate || null,
          bio: form.bio || null,
          avatar: person.avatar || null,
        }),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.error || 'Could not save changes.');
      }
      setEditing(false);
      onUpdated?.();
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  }

  async function saveMediaName(item) {
    const name = editingMediaName.trim();
    if (!name) return;
    setMediaBusyId(item.id);
    try {
      const response = await fetch(`/api/media/${item.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ originalName: name }),
      });
      if (!response.ok) throw new Error('Could not update media.');
      setEditingMediaId(null);
      setActiveMediaId(null);
      onUpdated?.();
    } finally {
      setMediaBusyId(null);
    }
  }

  async function deleteMedia(item) {
    if (!window.confirm('Delete this media item?')) return;
    setMediaBusyId(item.id);
    try {
      const response = await fetch(`/api/media/${item.id}`, { method: 'DELETE' });
      if (!response.ok) throw new Error('Could not delete media.');
      setActiveMediaId(null);
      onUpdated?.();
    } finally {
      setMediaBusyId(null);
    }
  }

  async function setProfilePic(item) {
    setMediaBusyId(item.id);
    try {
      const response = await fetch(`/api/people/${person.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: person.name,
          gender: person.gender || 'other',
          birthDate: person.birthDate || null,
          deathDate: person.deathDate || null,
          bio: person.bio || null,
          avatar: item.url,
        }),
      });
      if (!response.ok) throw new Error('Could not set profile picture.');
      onUpdated?.();
    } finally {
      setMediaBusyId(null);
    }
  }

  async function clearProfilePic() {
    setMediaBusyId('avatar');
    try {
      const response = await fetch(`/api/people/${person.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: person.name,
          gender: person.gender || 'other',
          birthDate: person.birthDate || null,
          deathDate: person.deathDate || null,
          bio: person.bio || null,
          avatar: null,
        }),
      });
      if (!response.ok) throw new Error('Could not clear profile picture.');
      onUpdated?.();
    } finally {
      setMediaBusyId(null);
    }
  }

  function startMarriageEdit(marriage) {
    setRelationError(null);
    setEditingParentLinkId(null);
    setEditingMarriageId(marriage.id);
    setMarriageDraft({
      status: marriage.status || 'married',
      startDate: marriage.startDate || '',
      endDate: marriage.endDate || '',
    });
  }

  function updateMarriageDraft(field, value) {
    setMarriageDraft((current) => ({ ...current, [field]: value }));
  }

  async function saveMarriage(marriageId) {
    if (marriageBusy) return;
    setMarriageBusy(true);
    setRelationError(null);
    try {
      const response = await fetch(`/api/marriages/${marriageId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          startDate: marriageDraft.startDate || null,
          endDate: marriageDraft.endDate || null,
          status: marriageDraft.status,
        }),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.error || 'Could not save marriage.');
      }
      setEditingMarriageId(null);
      onUpdated?.();
    } catch (e) {
      setRelationError(e.message);
    } finally {
      setMarriageBusy(false);
    }
  }

  function startParentLinkEdit(link) {
    setRelationError(null);
    setEditingMarriageId(null);
    setEditingParentLinkId(link.id);
    setParentLinkDraft(link.relationshipType || 'biological');
  }

  async function saveParentLink(linkId) {
    if (parentLinkBusy) return;
    setParentLinkBusy(true);
    setRelationError(null);
    try {
      const response = await fetch(`/api/parent-child/${linkId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ relationshipType: parentLinkDraft }),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.error || 'Could not save relationship.');
      }
      setEditingParentLinkId(null);
      onUpdated?.();
    } catch (e) {
      setRelationError(e.message);
    } finally {
      setParentLinkBusy(false);
    }
  }

  function renderParentLinkEntry({ person: relative, link }) {
    const isEditing = editingParentLinkId === link.id;
    return (
      <div key={link.id} className="relation-entry">
        <div className="relation-entry__row">
          <PersonChip
            person={relative}
            onSelect={onSelectPerson}
            suffix={parentTypeSuffix(link)}
          />
          <button
            className="relation-edit"
            type="button"
            onClick={() => (isEditing ? setEditingParentLinkId(null) : startParentLinkEdit(link))}
          >
            {isEditing ? 'Cancel' : 'Edit'}
          </button>
        </div>
        {isEditing && (
          <div className="relation-editor">
            <label className="field">
              <span>Relationship type</span>
              <select
                value={parentLinkDraft}
                onChange={(event) => setParentLinkDraft(event.target.value)}
                disabled={parentLinkBusy}
              >
                {Object.entries(PARENT_TYPE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <div className="relation-editor__actions">
              <button
                className="btn btn--ghost btn--tiny"
                type="button"
                onClick={() => setEditingParentLinkId(null)}
                disabled={parentLinkBusy}
              >
                Cancel
              </button>
              <button
                className="btn btn--primary btn--tiny"
                type="button"
                onClick={() => saveParentLink(link.id)}
                disabled={parentLinkBusy}
              >
                {parentLinkBusy ? 'Saving…' : 'Save'}
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <aside className="person-panel" data-no-pan>
      <button className="person-panel__close" onClick={onClose} aria-label="Close details">
        <span aria-hidden="true">×</span>
      </button>

      <div className="person-panel__hero">
        {avatar ? (
          <img src={avatar} alt={person.name} />
        ) : (
          <div className="person-panel__hero-fallback" style={{ background: gradientFor(person.name) }}>{initials(person.name)}</div>
        )}
        <div className="person-panel__identity">
          <p className="eyebrow">Family member</p>
          <h2>{person.name}</h2>
          <p className="person-panel__years">
            {born ?? 'Unknown'} {died ? `– ${died}` : born ? '– present' : ''}
          </p>
        </div>
      </div>

      {!editing ? (
        <>
          {person.bio && <p className="person-panel__bio">{person.bio}</p>}
          <div className="person-panel__actions">
            <button className="btn btn--primary" type="button" onClick={() => onUpload(person.id)}>
              Add photos or video
            </button>
            <button className="btn btn--ghost" type="button" onClick={startEdit}>
              Edit details
            </button>
            <button className="btn btn--ghost" type="button" onClick={() => onAddBranch(person.id)}>
              Add a family branch
            </button>
          </div>
        </>
      ) : (
        <form className="person-edit" onSubmit={saveEdit}>
          <label className="field">
            <span>Full name</span>
            <input type="text" value={form.name} onChange={(e) => update('name', e.target.value)} disabled={saving} />
          </label>
          <label className="field">
            <span>Gender</span>
            <select value={form.gender} onChange={(e) => update('gender', e.target.value)} disabled={saving}>
              <option value="female">Female</option>
              <option value="male">Male</option>
              <option value="other">Other</option>
            </select>
          </label>
          <div className="form-grid">
            <label className="field">
              <span>Birth date</span>
              <input type="date" value={form.birthDate} onChange={(e) => update('birthDate', e.target.value)} disabled={saving} />
            </label>
            <label className="field">
              <span>Death date</span>
              <input type="date" value={form.deathDate} onChange={(e) => update('deathDate', e.target.value)} disabled={saving} />
            </label>
          </div>
          <label className="field">
            <span>Bio</span>
            <textarea rows={3} value={form.bio} onChange={(e) => update('bio', e.target.value)} disabled={saving} />
          </label>
          {error && <p className="form-error">{error}</p>}
          <div className="person-edit__actions">
            <button type="button" className="btn btn--ghost" onClick={() => setEditing(false)} disabled={saving}>Cancel</button>
            <button type="submit" className="btn btn--primary" disabled={saving}>{saving ? 'Saving…' : 'Save changes'}</button>
          </div>
        </form>
      )}

      <section className="relation-section">
        <h4>Relationships</h4>
        {family.spouses.length === 0 && family.parents.length === 0 && family.children.length === 0 ? (
          <p className="muted">No recorded relationships yet.</p>
        ) : (
          <div className="relation-groups">
            {family.spouses.length > 0 && (
              <div className="relation-group">
                <span className="relation-label">Spouse / partner</span>
                <div className="relation-list">
                  {family.spouses.map(({ person: spouse, marriage }) => {
                    const isEditing = editingMarriageId === marriage.id;
                    return (
                      <div key={marriage.id} className="relation-entry">
                        <div className="relation-entry__row">
                          <PersonChip
                            person={spouse}
                            onSelect={onSelectPerson}
                            suffix={marriageSuffix(marriage)}
                          />
                          <button
                            className="relation-edit"
                            type="button"
                            onClick={() =>
                              isEditing ? setEditingMarriageId(null) : startMarriageEdit(marriage)
                            }
                          >
                            {isEditing ? 'Cancel' : 'Edit'}
                          </button>
                        </div>
                        {isEditing && (
                          <div className="relation-editor">
                            <div className="form-grid">
                              <label className="field">
                                <span>Status</span>
                                <select
                                  value={marriageDraft.status}
                                  onChange={(event) =>
                                    updateMarriageDraft('status', event.target.value)
                                  }
                                  disabled={marriageBusy}
                                >
                                  {Object.entries(MARRIAGE_STATUS_LABELS).map(([value, label]) => (
                                    <option key={value} value={value}>
                                      {label}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <label className="field">
                                <span>Start date</span>
                                <input
                                  type="date"
                                  value={marriageDraft.startDate}
                                  onChange={(event) =>
                                    updateMarriageDraft('startDate', event.target.value)
                                  }
                                  disabled={marriageBusy}
                                />
                              </label>
                              <label className="field">
                                <span>End date</span>
                                <input
                                  type="date"
                                  value={marriageDraft.endDate}
                                  onChange={(event) =>
                                    updateMarriageDraft('endDate', event.target.value)
                                  }
                                  disabled={marriageBusy}
                                />
                              </label>
                            </div>
                            <div className="relation-editor__actions">
                              <button
                                className="btn btn--ghost btn--tiny"
                                type="button"
                                onClick={() => setEditingMarriageId(null)}
                                disabled={marriageBusy}
                              >
                                Cancel
                              </button>
                              <button
                                className="btn btn--primary btn--tiny"
                                type="button"
                                onClick={() => saveMarriage(marriage.id)}
                                disabled={marriageBusy}
                              >
                                {marriageBusy ? 'Saving…' : 'Save'}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {family.parents.length > 0 && (
              <div className="relation-group">
                <span className="relation-label">Parents</span>
                <div className="relation-list">{family.parents.map(renderParentLinkEntry)}</div>
              </div>
            )}

            {family.children.length > 0 && (
              <div className="relation-group">
                <span className="relation-label">Children</span>
                <div className="relation-list">{family.children.map(renderParentLinkEntry)}</div>
              </div>
            )}
          </div>
        )}
        {relationError && <p className="form-error">{relationError}</p>}
      </section>

      <section className="media-section">
        <div className="section-heading">
          <h4>Photos and videos</h4>
          <span className="count-pill">{media.length}</span>
        </div>

        {media.length === 0 ? (
          <div className="media-empty">
            <p>This branch has no media yet.</p>
            <button className="btn btn--ghost" type="button" onClick={() => onUpload(person.id)}>
              Upload the first memory
            </button>
          </div>
        ) : (
          <div className="media-grid">
            {media.map((item) => {
              const isImage = item.mediaType === 'image';
              const isActive = activeMediaId === item.id;
              const isEditing = editingMediaId === item.id;
              const isProfile = isImage && person.avatar === item.url;
              const busy = mediaBusyId === item.id;
              const label = item.originalName || (item.mediaType === 'video' ? 'Video' : 'Photo');

              return (
                <figure key={item.id} className={`media-tile${isActive ? ' is-active' : ''}`}>
                  {isImage ? (
                    <div
                      className="media-tile__preview"
                      role="button"
                      tabIndex={0}
                      aria-label={`Show options for ${label}`}
                      aria-pressed={isActive}
                      onClick={() => {
                        if (isEditing) return;
                        setActiveMediaId((current) => (current === item.id ? null : item.id));
                      }}
                      onKeyDown={(event) => {
                        if (isEditing) return;
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          setActiveMediaId((current) => (current === item.id ? null : item.id));
                        }
                      }}
                    >
                      <img src={item.url} alt={item.originalName || person.name} loading="lazy" />
                    </div>
                  ) : (
                    <div className="media-tile__preview">
                      <video src={item.url} controls preload="metadata" />
                      <button
                        className="media-tile__menu"
                        type="button"
                        aria-label={`Show options for ${label}`}
                        onClick={() => setActiveMediaId((current) => (current === item.id ? null : item.id))}
                      >
                        •••
                      </button>
                    </div>
                  )}

                  <figcaption>{label}</figcaption>

                  {isEditing ? (
                    <div className="media-tile__overlay media-tile__overlay--editor">
                      <div className="media-tile__editor">
                        <input
                          type="text"
                          value={editingMediaName}
                          autoFocus
                          onChange={(e) => setEditingMediaName(e.target.value)}
                          disabled={busy}
                        />
                        <div className="media-edit__actions">
                          <button
                            className="btn btn--ghost btn--tiny"
                            type="button"
                            onClick={() => {
                              setEditingMediaId(null);
                              setActiveMediaId(null);
                            }}
                            disabled={busy}
                          >
                            Cancel
                          </button>
                          <button className="btn btn--primary btn--tiny" type="button" onClick={() => saveMediaName(item)} disabled={busy}>
                            Save
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : isActive ? (
                    <div
                      className="media-tile__overlay"
                      onClick={(event) => {
                        if (event.target === event.currentTarget) setActiveMediaId(null);
                      }}
                    >
                      <button
                        className="media-tile__dismiss"
                        type="button"
                        onClick={() => setActiveMediaId(null)}
                        aria-label="Close options"
                      >
                        ×
                      </button>
                      <div className="media-tile__overlay-actions">
                        {isImage && (
                          <button
                            className="media-action media-action--accent"
                            type="button"
                            onClick={() => (isProfile ? clearProfilePic() : setProfilePic(item))}
                            disabled={busy}
                          >
                            {isProfile ? 'Remove profile' : 'Set as profile'}
                          </button>
                        )}
                        <button
                          className="media-action"
                          type="button"
                          onClick={() => {
                            setEditingMediaId(item.id);
                            setEditingMediaName(item.originalName || '');
                          }}
                          disabled={busy}
                        >
                          Rename
                        </button>
                        <button
                          className="media-action media-action--danger"
                          type="button"
                          onClick={() => deleteMedia(item)}
                          disabled={busy}
                        >
                          {busy ? 'Deleting…' : 'Delete'}
                        </button>
                      </div>
                    </div>
                  ) : null}
                </figure>
              );
            })}
          </div>
        )}
      </section>

      <div className="person-panel__danger">
        <button className="btn btn--danger" type="button" onClick={() => onDelete(person)}>
          Delete this person
        </button>
      </div>
    </aside>
  );
}
