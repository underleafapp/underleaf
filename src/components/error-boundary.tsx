import { Component, type ErrorInfo, type ReactNode } from "react"
import { ArrowsClockwiseIcon, BroomIcon } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { reportError } from "@/lib/report-error"
import { captureSentryException } from "@/lib/sentry"

interface ErrorBoundaryProps {
  children: ReactNode
}

interface ErrorBoundaryState {
  hasError: boolean
  error: Error | null
}

interface ErrorBoundaryProps {
  children: ReactNode
  onReset?: () => void
}

interface ErrorBoundaryState {
  hasError: boolean
  error: Error | null
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props)
    this.state = { hasError: false, error: null }
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    reportError(error, errorInfo.componentStack ?? undefined)
    captureSentryException(error, { componentStack: errorInfo.componentStack })
  }

  handleRetry = () => {
    this.setState({ hasError: false, error: null })
  }

  handleClearCache = async () => {
    if ("caches" in window) {
      const keys = await caches.keys()
      await Promise.all(keys.map((k) => caches.delete(k)))
    }
    sessionStorage.removeItem("underleaf_stale_reload")
    window.location.href =
      window.location.pathname + window.location.search + "?_t=" + Date.now()
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex flex-col items-center justify-center min-h-[70vh] p-6">
          <div className="flex flex-col items-center gap-6 max-w-md text-center">
            <div className="flex flex-col items-center gap-1">
              <span className="font-pixel text-[8rem] leading-none tracking-tighter text-foreground/10 select-none">
                500
              </span>
              <span className="text-xs font-pixel uppercase tracking-widest text-muted-foreground">
                Something went wrong
              </span>
            </div>

            <p className="text-sm text-muted-foreground leading-relaxed whitespace-nowrap">
              An unexpected error occurred. Please try reloading the page.
            </p>

            {this.state.error && (
              <details className="w-full text-left">
                <summary className="text-xs text-muted-foreground cursor-pointer hover:text-foreground">
                  Error details
                </summary>
                <pre className="mt-2 p-3 rounded-lg bg-muted text-xs text-muted-foreground overflow-auto max-h-32">
                  {this.state.error.message}
                </pre>
              </details>
            )}

            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  this.handleRetry()
                  this.props.onReset?.()
                }}
              >
                <ArrowsClockwiseIcon data-icon="inline-start" />
                Try again
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => window.location.reload()}
              >
                Reload page
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={this.handleClearCache}
              >
                <BroomIcon data-icon="inline-start" />
                Clear cache
              </Button>
            </div>
          </div>
        </div>
      )
    }

    return this.props.children
  }
}
