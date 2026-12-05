import { useEffect, useState } from 'react';

export default function ConfirmDeleteModal({
  title,
  message,
  confirmLabel = 'Delete',
  onCancel,
  onClose,
  onConfirm,
}) {
  const close = onCancel || onClose || (() => {});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    const handleKey = (event) => {
      if (event.key === 'Escape' && !busy) close();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [close, busy]);

  async function handleConfirm() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      close();
    } catch (confirmError) {
      setError(confirmError.message);
      setBusy(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) close();
      }}
    >
      <div
        className="add-modal confirm-modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <header className="add-modal__header">
          <div>
            <p className="eyebrow">Remove from tree</p>
            <h2>{title}</h2>
          </div>
          <button
            className="icon-button"
            type="button"
            onClick={close}
            disabled={busy}
            aria-label="Close delete dialog"
          >
            ×
          </button>
        </header>

        <p className="confirm-modal__message">{message}</p>
        {error && <p className="form-error">{error}</p>}

        <footer className="add-modal__footer">
          <button className="btn btn--ghost" type="button" onClick={close} disabled={busy}>
            Cancel
          </button>
          <button className="btn btn--danger" type="button" onClick={handleConfirm} disabled={busy}>
            {busy ? 'Deleting…' : confirmLabel}
          </button>
        </footer>
      </div>
    </div>
  );
}
