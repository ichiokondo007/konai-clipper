import type { Settings, SettingsPatch } from '@shared/types'

export const button =
  'rounded-md border border-border px-3 py-1 text-[12.5px] text-text outline-none hover:bg-card focus-visible:ring-1 focus-visible:ring-accent disabled:opacity-50'
/** 主な操作（その場で 1 つだけ押してほしいもの） */
export const primaryButton = `${button} border-accent bg-accent text-white hover:bg-accent hover:opacity-90`
/** 消す操作。ほかの削除の表示（記録停止中のバッジなど）と同じ --danger の色 */
export const dangerButton =
  'rounded-md border border-danger/60 px-3 py-1 text-[12.5px] text-danger outline-none hover:bg-card focus-visible:ring-1 focus-visible:ring-accent disabled:opacity-50'
export const field =
  'rounded-md border border-border bg-bg px-2 py-1 text-[13px] text-text outline-none focus:border-accent focus-visible:ring-1 focus-visible:ring-accent'
export const choice = 'accent-accent focus-visible:outline focus-visible:outline-1 focus-visible:outline-accent'

/** 設定を保存できなかったとき（呼び出し自体が失敗した）の文言 */
export const SAVE_FAILED_TEXT = '保存できませんでした'

/** 件数は 3 桁区切りで出す */
export const count = (n: number): string => n.toLocaleString('ja-JP')

export interface Question {
  message: string
  confirmLabel: string
}
/** 確認ダイアログを出し、押されたほうを返す（true: 実行 / false: キャンセル） */
export type Ask = (q: Question) => Promise<boolean>

export interface SectionProps {
  settings: Settings | null
  /** 保存できたら true */
  update: (p: SettingsPatch) => Promise<boolean>
}

export function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="border-b border-border pb-1 text-[13px] font-semibold">
        {title}
      </h2>
      {children}
    </section>
  )
}
