export function Rail(): React.JSX.Element {
  return (
    <nav className="flex w-10 shrink-0 flex-col items-center border-r border-border pt-3">
      <button aria-label="すべて" title="すべて" className="rounded-md bg-surface p-1.5 text-text">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
          <rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1" />
          <rect x="9" y="2.5" width="4.5" height="4.5" rx="1" />
          <rect x="2.5" y="9" width="4.5" height="4.5" rx="1" />
          <rect x="9" y="9" width="4.5" height="4.5" rx="1" />
        </svg>
      </button>
    </nav>
  )
}
