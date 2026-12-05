/** A tray click blurs (and so hides) the window just before the click is delivered; without this the click re-opens it. */
export class ToggleGuard {
  private lastBlurHide = -Infinity
  constructor(private readonly now: () => number = Date.now, private readonly windowMs = 200) {}
  markBlurHide(): void {
    this.lastBlurHide = this.now()
  }
  /** true when a toggle right after a blur-hide should be ignored */
  shouldIgnore(): boolean {
    return this.now() - this.lastBlurHide < this.windowMs
  }
}
