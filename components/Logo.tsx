/**
 * The Collections Desk mark: a sorted list on a navy tile, with a green tick for "dealt with".
 * Same drawing as public/logo-mark.svg (built by scripts/make-logo.py).
 */
export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width={size} height={size} aria-hidden className="shrink-0">
      <rect width="64" height="64" rx="14" fill="#1b2231" />
      <rect x="14" y="17" width="36" height="6.5" rx="3.25" fill="#ffffff" />
      <rect x="14" y="28.75" width="24" height="6.5" rx="3.25" fill="#ffffff" opacity="0.82" />
      <rect x="14" y="40.5" width="13" height="6.5" rx="3.25" fill="#ffffff" opacity="0.6" />
      <circle cx="43.5" cy="42.5" r="9.5" fill="#35c98a" />
      <path d="M39.2 42.7 l3.1 3.1 l5.4 -6.1" fill="none" stroke="#1b2231" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
