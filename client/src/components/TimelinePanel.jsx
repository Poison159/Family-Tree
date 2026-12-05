const TYPE_LABELS = {
  birth: 'Born',
  death: 'Died',
  marriage: 'Married',
  'marriage-end': 'Ended',
};

export default function TimelinePanel({
  year,
  bounds,
  events,
  totalPeople,
  aliveCount,
  playing,
  onTogglePlay,
  onChangeYear,
  onShowAll,
  onClose,
  onPickEvent,
}) {
  const showingAll = year == null;
  const sliderValue = showingAll ? bounds.max : year;
  const span = Math.max(bounds.max - bounds.min, 1);
  const percent = ((sliderValue - bounds.min) / span) * 100;

  return (
    <section className="timeline-drawer" data-no-pan aria-label="Family timeline">
      <header className="timeline-drawer__header">
        <div>
          <p className="eyebrow">Family timeline</p>
          <h2>Births, marriages &amp; deaths</h2>
        </div>
        <button className="icon-button" type="button" onClick={onClose} aria-label="Close timeline">
          ×
        </button>
      </header>

      <div className="timeline-scrub">
        <div className="timeline-scrub__row">
          <button
            className={`timeline-play${playing ? ' is-playing' : ''}`}
            type="button"
            onClick={onTogglePlay}
          >
            {playing ? 'Pause' : 'Play'}
          </button>
          <input
            className="timeline-range"
            type="range"
            min={bounds.min}
            max={bounds.max}
            step="1"
            value={sliderValue}
            disabled={bounds.min === bounds.max}
            onChange={(event) => onChangeYear(Number(event.target.value))}
            style={{
              background: `linear-gradient(90deg, var(--moss) ${percent}%, #d8cbb2 ${percent}%)`,
            }}
            aria-label="Select a year"
          />
          <div className="timeline-readout">
            <strong>{showingAll ? 'All' : year}</strong>
            <span>{showingAll ? `${totalPeople} shown` : `${aliveCount} alive`}</span>
          </div>
        </div>
        <div className="timeline-scrub__bounds">
          <span>{bounds.min}</span>
          <button
            className="timeline-show-all"
            type="button"
            onClick={onShowAll}
            disabled={showingAll}
          >
            Show everyone
          </button>
          <span>{bounds.max}</span>
        </div>
      </div>

      <div className="timeline-events" role="list">
        {events.length === 0 ? (
          <p className="timeline-empty">No dated people or marriages yet.</p>
        ) : (
          events.map((event) => {
            const future = !showingAll && event.year > year;
            return (
              <button
                key={event.id}
                type="button"
                role="listitem"
                className={`timeline-event timeline-event--${event.type}${future ? ' is-future' : ''}`}
                onClick={() => onPickEvent(event)}
              >
                <span className="timeline-event__marker" aria-hidden="true" />
                <span className="timeline-event__year">{event.year}</span>
                <span className="timeline-event__body">
                  <span className="timeline-event__title">{event.title}</span>
                  <span className="timeline-event__kind">{TYPE_LABELS[event.type]}</span>
                </span>
              </button>
            );
          })
        )}
      </div>
    </section>
  );
}
