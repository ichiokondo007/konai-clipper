/** プレビュー画像の表示状態。scale が 'fit' のときは枠に収まる倍率（原寸以上には拡大しない）。 */
export interface View {
  scale: number | 'fit'
  rotation: 0 | 90 | 180 | 270
}

export const ZOOM_STEPS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4]

const EPS = 1e-6

/** 今の倍率より大きい次の段。最大の段で止まる */
export function zoomIn(current: number): number {
  return ZOOM_STEPS.find((s) => s > current + EPS) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1]
}

/** 今の倍率より小さい前の段。最小の段で止まる */
export function zoomOut(current: number): number {
  return [...ZOOM_STEPS].reverse().find((s) => s < current - EPS) ?? ZOOM_STEPS[0]
}

export function rotate(r: View['rotation']): View['rotation'] {
  return ((r + 90) % 360) as View['rotation']
}
