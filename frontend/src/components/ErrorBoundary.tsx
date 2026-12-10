import { Component, type ErrorInfo, type ReactNode } from 'react'
import { ERROR_TEXT } from '../config/errorText'

interface Props {
  children: ReactNode
  /** Leaves the crashed route; defaults to a full load of `/`. */
  onHome?: () => void
  onReload?: () => void
}

/** Top-level render-crash guard (React only supports error boundaries as classes). */
export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Render crash', error, info.componentStack)
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children
    const reload = this.props.onReload ?? (() => window.location.reload())
    const home = this.props.onHome ?? (() => window.location.assign('/'))
    return (
      <div data-testid="error-boundary" className="min-h-screen bg-blue-950 flex flex-col items-center justify-center gap-4 text-white text-center px-8">
        <p className="text-xl font-semibold">{ERROR_TEXT.title}</p>
        <div className="flex gap-3">
          <button data-testid="error-reload" onClick={reload} className="bg-green-600 hover:bg-green-500 text-white px-6 py-3 rounded-xl">{ERROR_TEXT.reload}</button>
          <button data-testid="error-home" onClick={home} className="bg-gray-700 hover:bg-gray-600 text-white px-6 py-3 rounded-xl">{ERROR_TEXT.home}</button>
        </div>
      </div>
    )
  }
}
