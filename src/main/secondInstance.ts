/** 起動直後（ready 前）に届いた second-instance を取りこぼさないためのキュー。attach 後は即時に処理する。 */
export function createLaunchQueue<T>(): { push: (v: T) => void; attach: (handler: (v: T) => void) => void } {
  let handler: ((v: T) => void) | null = null
  const queued: T[] = []
  return {
    push(v) {
      if (handler) handler(v)
      else queued.push(v)
    },
    attach(h) {
      handler = h
      for (const v of queued.splice(0)) h(v)
    }
  }
}
