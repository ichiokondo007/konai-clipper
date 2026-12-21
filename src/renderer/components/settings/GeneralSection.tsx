import { useState } from 'react'
import type { SettingsPatch, ThemeSetting } from '@shared/types'
import { SAVE_FAILED_TEXT, choice, type SectionProps } from './common'

const THEMES: { value: ThemeSetting; label: string }[] = [
  { value: 'system', label: 'OS に従う' },
  { value: 'dark', label: 'ダーク' },
  { value: 'light', label: 'ライト' }
]

/**
 * 一時停止・テーマ・自動起動。押したらすぐ反映する。
 * 表示は保存済みの値に従うので、保存できなければ元の状態のままになり、その旨を出す。
 */
export function GeneralSection({ settings, update }: SectionProps): React.JSX.Element {
  const [failed, setFailed] = useState(false)
  if (!settings) return <p className="text-[12.5px] text-muted">読み込み中…</p>
  const save = (p: SettingsPatch): void => {
    setFailed(false)
    update(p).then((ok) => setFailed(!ok))
  }
  return (
    <div className="flex flex-col gap-2.5 text-[13px]">
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={settings.paused} onChange={(e) => save({ paused: e.target.checked })} className={choice} />
        記録を一時停止（コピーしても履歴に残しません）
      </label>
      <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <legend className="float-left mr-4">テーマ</legend>
        {THEMES.map((t) => (
          <label key={t.value} className="flex items-center gap-2">
            <input type="radio" name="theme" checked={settings.theme === t.value} onChange={() => save({ theme: t.value })} className={choice} />
            {t.label}
          </label>
        ))}
      </fieldset>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={settings.autostart} onChange={(e) => save({ autostart: e.target.checked })} className={choice} />
        ログイン時に起動
      </label>
      {failed && (
        <p role="alert" className="text-[12.5px] text-danger">
          {SAVE_FAILED_TEXT}
        </p>
      )}
    </div>
  )
}
