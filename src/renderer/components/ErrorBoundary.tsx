import { Component, type ReactNode } from 'react'

interface Props { fallback: ReactNode; children: ReactNode }

/** 子の描画が例外を投げても、他の UI を巻き込まないための境界。 */
export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }
  componentDidCatch(err: unknown): void {
    console.error('render failed', err)
  }
  render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}
