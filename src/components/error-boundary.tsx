import { Component, type ErrorInfo, type ReactNode } from "react"
import { ArrowsClockwiseIcon, BroomIcon } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { reportError } from "@/lib/report-error"

interface ErrorBoundaryProps {
  children: ReactNode
  onReset?: () => void
}

interface ErrorBoundaryState {
  hasError: boolean
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props)
    this.state = { hasError: false }
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true }
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    reportError(error, errorInfo.componentStack ?? undefined)
  }

  handleRetry = () => {
    this.setState({ hasError: false })
  }

  handleClearCache = async () => {
    try {
      if ("caches" in window) {
        const keys = await caches.keys()
        await Promise.all(keys.map((key) => caches.delete(key)))
      }
      sessionStorage.removeItem("underleaf_stale_reload")
    } catch {
      // A disabled or failed Cache Storage API must not block recovery.
    }
    const url = new URL(window.location.href)
    url.searchParams.set("_t", String(Date.now()))
    window.location.assign(url.href)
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
