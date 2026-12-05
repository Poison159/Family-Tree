import { CARD_HEIGHT, CARD_WIDTH } from '../layout';

function initials(name) {
  return name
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

function year(value) {
  return value ? value.slice(0, 4) : null;
}

export default function PersonCard({
  person,
  position,
  selected,
  moveMode,
  dimmed,
  sectionSelected,
  onSelect,
  onSectionDragStart,
  onSectionDragMove,
  onSectionDragEnd,
  onStartConnect,
  onConnectMove,
  onConnectEnd,
}) {
  const media = person.media ?? [];
  const isPlaceholder = (url) => typeof url === 'string' && /\/uploads\/seed-\d+\.svg$/.test(url);
  const imageCount = media.filter((item) => item.mediaType === 'image').length;
  const videoCount = media.filter((item) => item.mediaType === 'video').length;
  const mostRecentImage = media
    .filter((item) => item.mediaType === 'image' && !isPlaceholder(item.url))
    .slice()
    .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0) || b.id - a.id)[0];
  // explicit profile pic wins; otherwise most recent uploaded image; else initials from name
  const explicitAvatar = person.avatar && !isPlaceholder(person.avatar) ? person.avatar : null;
  const avatar = explicitAvatar || mostRecentImage?.url;
  const born = year(person.birthDate);
  const died = year(person.deathDate);

  function handlePoint(side) {
    if (side === 'left') return { x: position.x, y: position.y + CARD_HEIGHT / 2 };
    if (side === 'right') {
      return { x: position.x + CARD_WIDTH, y: position.y + CARD_HEIGHT / 2 };
    }
    return { x: position.x + CARD_WIDTH / 2, y: position.y };
  }

  function handleProps(side) {
    return {
      'data-no-pan': true,
      onPointerDown: (event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        onStartConnect?.(person, side, event, handlePoint(side));
      },
      onPointerMove: (event) => onConnectMove?.(event),
      onPointerUp: (event) => {
        onConnectEnd?.(event);
        if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
      },
      onPointerCancel: (event) => onConnectEnd?.(event),
      onClick: (event) => event.stopPropagation(),
    };
  }

  const className = [
    'person-card',
    selected ? 'is-selected' : '',
    person.gender === 'female' ? 'is-female' : '',
    moveMode ? 'is-movable' : '',
    dimmed ? 'is-dimmed' : '',
    sectionSelected ? 'is-section-selected' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <article
      className={className}
      style={{
        left: position.x,
        top: position.y,
        width: CARD_WIDTH,
        height: CARD_HEIGHT,
      }}
      onPointerDown={(event) => {
        if (moveMode) {
          if (event.button !== 0) return;
          event.stopPropagation();
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          onSectionDragStart?.(person, event);
          return;
        }
        event.stopPropagation();
      }}
      onPointerMove={(event) => {
        if (moveMode) onSectionDragMove?.(event);
      }}
      onPointerUp={(event) => {
        if (!moveMode) return;
        onSectionDragEnd?.(event);
        if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
      }}
      onPointerCancel={(event) => {
        if (!moveMode) return;
        onSectionDragEnd?.(event);
      }}
      onClick={() => {
        if (moveMode) return;
        onSelect(person.id);
      }}
      onKeyDown={(event) => {
        if (moveMode) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onSelect(person.id);
        }
      }}
      role="button"
      tabIndex={0}
      aria-label={`Open ${person.name}`}
    >
      <div className="person-card__photo" style={avatar ? undefined : { background: gradientFor(person.name) }}>
        {avatar ? (
          <img src={avatar} alt="" draggable="false" />
        ) : (
          <span className="person-card__initials">{initials(person.name)}</span>
        )}
        <span className="person-card__gender" aria-hidden="true" />
      </div>
      <div className="person-card__body">
        <h3>{person.name}</h3>
        <p className="person-card__years">
          {born ?? 'Unknown'} {died ? `– ${died}` : born ? '– present' : ''}
        </p>
        <div className="person-card__media">
          {media.length === 0 ? (
            <span className="muted">No media yet</span>
          ) : (
            <>
              {imageCount > 0 && <span>{imageCount} photo{imageCount === 1 ? '' : 's'}</span>}
              {videoCount > 0 && <span>{videoCount} video{videoCount === 1 ? '' : 's'}</span>}
            </>
          )}
        </div>
      </div>

      {!moveMode && (
        <>
          <span
            className="connect-handle connect-handle--left"
            role="button"
            tabIndex={-1}
            aria-label={`Add a spouse next to ${person.name}`}
            title="Drag to add a spouse"
            {...handleProps('left')}
          />
          <span
            className="connect-handle connect-handle--right"
            role="button"
            tabIndex={-1}
            aria-label={`Add a spouse next to ${person.name}`}
            title="Drag to add a spouse"
            {...handleProps('right')}
          />
          <span
            className="connect-handle connect-handle--top"
            role="button"
            tabIndex={-1}
            aria-label={`Add a child to ${person.name}`}
            title="Drag to add a child"
            {...handleProps('top')}
          />
        </>
      )}
    </article>
  );
}
