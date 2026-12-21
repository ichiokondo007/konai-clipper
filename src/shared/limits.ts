/** 履歴の上限（件数・日数）の範囲。本体の丸めと設定画面の表示で共用する */
export const LIMITS = { maxItems: [100, 100000], maxDays: [1, 3650] } as const

/** 論理削除から物理削除までの時間。この間なら消した履歴を戻せる */
export const UNDO_WINDOW_MS = 60_000
