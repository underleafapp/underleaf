import { useNavigate } from "@tanstack/react-router"
import { ArrowLeftIcon } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"

export function NotFoundPage() {
  const navigate = useNavigate()

  return (
    <div className="flex flex-col items-center justify-center min-h-[70vh] p-6">
      <div className="flex flex-col items-center gap-6 max-w-md text-center">
        <div className="flex flex-col items-center gap-1">
          <span className="font-pixel text-[8rem] leading-none tracking-tighter text-foreground/10 select-none">
            404
          </span>
          <span className="text-xs font-pixel uppercase tracking-widest text-muted-foreground">
            Page not found
          </span>
        </div>

        <p className="text-sm text-muted-foreground leading-relaxed whitespace-nowrap">
          The page you're looking for doesn't exist or has been moved.
        </p>

        <Button variant="outline" size="sm" onClick={() => navigate({ to: "/" })}>
          <ArrowLeftIcon data-icon="inline-start" />
          Go home
        </Button>
      </div>
    </div>
  )
}
