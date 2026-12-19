import { forwardRef } from 'react'

interface SearchBarProps {
  value: string
  onChange: (v: string) => void
}

export const SearchBar = forwardRef<HTMLInputElement, SearchBarProps>(function SearchBar({ value, onChange }, ref) {
  return (
    <input
      ref={ref}
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder="検索"
      aria-label="検索"
      autoFocus
      className="min-w-0 flex-1 rounded-md border border-border bg-surface px-3 py-1.5 text-[13px] text-text placeholder:text-muted outline-none focus:border-accent"
    />
  )
})
