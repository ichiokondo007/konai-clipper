export type TapKey = 'shift' | 'other'

/** Fires when Shift is tapped twice cleanly. A tap is down+up of Shift with no other key in between;
 *  the gap between the first release and the second press must be within windowMs. Pure: timestamps are injected. */
export class DoubleTapDetector {
  private shiftDown = false
  private clean = false
  private taps = 0
  private lastUp = 0

  constructor(private readonly onTrigger: () => void, private readonly windowMs = 300) {}

  keyDown(key: TapKey, t: number): void {
    if (key === 'other') {
      if (this.shiftDown) this.clean = false
      this.taps = 0
      return
    }
    if (this.shiftDown) return // auto-repeat: same press
    this.shiftDown = true
    this.clean = true
    if (this.taps > 0 && t - this.lastUp > this.windowMs) this.taps = 0
  }

  keyUp(key: TapKey, t: number): void {
    if (key !== 'shift' || !this.shiftDown) return
    this.shiftDown = false
    if (!this.clean) {
      this.taps = 0
      return
    }
    this.taps++
    this.lastUp = t
    if (this.taps >= 2) {
      this.taps = 0
      this.onTrigger()
    }
  }
}
