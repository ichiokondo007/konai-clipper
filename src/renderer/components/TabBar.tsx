export type Tab = 'history' | 'snippets'

const TABS: { id: Tab; label: string }[] = [
  { id: 'history', label: '履歴' },
  { id: 'snippets', label: 'スニペット' }
]

export function TabBar({ tab, onChange }: { tab: Tab; onChange: (t: Tab) => void }): React.JSX.Element {
  return (
    <div role="tablist" className="flex gap-0.5 rounded-md bg-surface p-0.5">
      {TABS.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={tab === t.id}
          onClick={() => onChange(t.id)}
          className={[
            'rounded px-3 py-1 text-[12px] font-medium',
            tab === t.id ? 'bg-tab-on text-text' : 'text-muted hover:text-text'
          ].join(' ')}
        >
          {t.label}
        </button>
      ))}
    </div>
  )
}
