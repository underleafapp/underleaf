/** Small drawn icons that sit beside the hero's colored words, like app icons beside their names. */

/** Chipi, the assistant: a dark rounded square with two eyes glancing toward the words. */
export function ChipiGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      <defs>
        <linearGradient id="hero-chipi-body" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3a3835" />
          <stop offset="1" stopColor="#141312" />
        </linearGradient>
      </defs>
      <rect x="4" y="6" width="56" height="54" rx="18" fill="#000" opacity="0.14" />
      <rect x="4" y="3" width="56" height="54" rx="18" fill="url(#hero-chipi-body)" />
      <rect x="9" y="6" width="46" height="14" rx="7" fill="#fff" opacity="0.08" />
      <rect x="23" y="17" width="9" height="17" rx="4.5" fill="#fff" />
      <rect x="37" y="17" width="9" height="17" rx="4.5" fill="#fff" />
      <ellipse cx="19" cy="39" rx="4.5" ry="2.6" fill="#f28b74" opacity="0.55" />
      <ellipse cx="51" cy="39" rx="4.5" ry="2.6" fill="#f28b74" opacity="0.55" />
    </svg>
  )
}

/** A printed page: folded corner, an accent heading, lines of text and a small chart. */
export function PageGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 56 64" className={className} aria-hidden>
      <path d="M8 6h28l14 14v38a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V10a4 4 0 0 1 4-4z" fill="#000" opacity="0.12" transform="translate(0 2)" />
      <path d="M8 3h28l14 14v38a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4z" fill="#fff" stroke="#e4e1dc" strokeWidth="1.2" />
      <path d="M36 3v10a4 4 0 0 0 4 4h10z" fill="#e8772f" />
      <rect x="10" y="12" width="16" height="3.4" rx="1.7" fill="#d96a2b" />
      <rect x="10" y="20" width="30" height="2.2" rx="1.1" fill="#cfcac3" />
      <rect x="10" y="25" width="26" height="2.2" rx="1.1" fill="#cfcac3" />
      <rect x="11" y="43" width="5" height="8" rx="1" fill="#d8d3cc" />
      <rect x="19" y="39" width="5" height="12" rx="1" fill="#d8d3cc" />
      <rect x="27" y="41" width="5" height="10" rx="1" fill="#d8d3cc" />
      <rect x="35" y="33" width="5" height="18" rx="1" fill="#e8772f" />
      <rect x="10" y="52.5" width="32" height="1.2" rx="0.6" fill="#bdb7af" />
    </svg>
  )
}
