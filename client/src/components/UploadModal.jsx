import { useEffect, useMemo, useRef, useState } from 'react';

const MAX_FILES = 12;

function humanSize(bytes) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / 1024 ** exponent).toFixed(exponent === 0 ? 0 : 1)} ${units[exponent]}`;
}

export default function UploadModal({ person, onClose, onUploaded }) {
  const [files, setFiles] = useState([]);
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState(null);
  const inputRef = useRef(null);

  const previews = useMemo(
    () => files.map((file) => (file.type.startsWith('image/') ? URL.createObjectURL(file) : null)),
    [files]
  );

  useEffect(() => {
    return () => {
      for (const url of previews) {
        if (url) URL.revokeObjectURL(url);
      }
    };
  }, [previews]);

  useEffect(() => {
    const handleKey = (event) => {
      if (event.key === 'Escape' && !uploading) onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose, uploading]);

  function addFiles(incoming) {
    setError(null);
    const accepted = [];
    for (const file of incoming) {
      const isSupported = file.type.startsWith('image/') || file.type.startsWith('video/');
      if (!isSupported) {
        setError('Only image and video files can be uploaded.');
        continue;
      }
      accepted.push(file);
    }

    setFiles((current) => {
      const merged = [...current];
      for (const file of accepted) {
        const duplicate = merged.some(
          (existing) =>
            existing.name === file.name &&
            existing.size === file.size &&
            existing.lastModified === file.lastModified
        );
        if (!duplicate) merged.push(file);
      }
      if (merged.length > MAX_FILES) {
        setError(`You can upload up to ${MAX_FILES} files at a time.`);
      }
      return merged.slice(0, MAX_FILES);
    });
  }

  function removeFile(index) {
    setFiles((current) => current.filter((_, fileIndex) => fileIndex !== index));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (!files.length || uploading) return;

    const formData = new FormData();
    for (const file of files) formData.append('files', file);

    setUploading(true);
    setError(null);

    try {
      const response = await fetch(`/api/people/${person.id}/media`, {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.error || 'Upload failed.');
      }

      onUploaded();
    } catch (uploadError) {
      setError(uploadError.message);
      setUploading(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !uploading) onClose();
      }}
    >
      <div className="upload-modal" role="dialog" aria-modal="true" aria-label="Upload media">
        <header className="upload-modal__header">
          <div>
            <p className="eyebrow">Add a memory</p>
            <h2>{person.name}</h2>
          </div>
          <button
            className="icon-button"
            type="button"
            onClick={onClose}
            disabled={uploading}
            aria-label="Close upload dialog"
          >
            ×
          </button>
        </header>

        <form onSubmit={handleSubmit}>
          <div
            className={`dropzone${isDragging ? ' is-dragging' : ''}`}
            onDragOver={(event) => {
              event.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setIsDragging(false);
              addFiles(event.dataTransfer.files);
            }}
            onClick={() => inputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                inputRef.current?.click();
              }
            }}
          >
            <input
              ref={inputRef}
              type="file"
              accept="image/*,video/*"
              multiple
              hidden
              onChange={(event) => {
                addFiles(event.target.files);
                event.target.value = '';
              }}
            />
            <div className="dropzone__icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="28" height="28">
                <path
                  d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5M4 16v2.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <p>
              <strong>Drop files here</strong> or click to browse
            </p>
            <span>Images and videos, up to 100 MB each · {MAX_FILES} files max</span>
          </div>

          {files.length > 0 && (
            <ul className="file-list">
              {files.map((file, index) => (
                <li key={`${file.name}-${file.lastModified}-${index}`}>
                  <div className="file-list__preview">
                    {previews[index] ? (
                      <img src={previews[index]} alt="" />
                    ) : (
                      <span className="file-list__video">VID</span>
                    )}
                  </div>
                  <div className="file-list__meta">
                    <span title={file.name}>{file.name}</span>
                    <small>
                      {file.type.startsWith('video/') ? 'Video' : 'Image'} · {humanSize(file.size)}
                    </small>
                  </div>
                  <button
                    type="button"
                    className="icon-button icon-button--small"
                    onClick={() => removeFile(index)}
                    disabled={uploading}
                    aria-label={`Remove ${file.name}`}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}

          {error && <p className="form-error">{error}</p>}

          <footer className="upload-modal__footer">
            <button type="button" className="btn btn--ghost" onClick={onClose} disabled={uploading}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn--primary"
              disabled={!files.length || uploading}
            >
              {uploading
                ? 'Uploading…'
                : files.length
                  ? `Upload ${files.length} file${files.length === 1 ? '' : 's'}`
                  : 'Upload files'}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
