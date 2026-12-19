export function Brand({ small = false }: { small?: boolean }) {
  return (
    <div className={`brand ${small ? 'brand-sm' : ''}`}>
      <span className="crown" aria-hidden>
        <svg viewBox="0 0 32 32">
          <path d="M5 23 8 9l5.5 6.5L16 6l2.5 9.5L24 9l3 14z" />
          <rect x="5" y="24.5" width="22" height="3" />
        </svg>
      </span>
      <span>
        <b>LA CORONA</b>
        {!small && <small>Tablero virtual</small>}
      </span>
    </div>
  );
}
