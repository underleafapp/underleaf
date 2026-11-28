import { lazy, type ComponentType, type LazyExoticComponent } from "react"

import { cn } from "@/lib/utils"

/** Keep named-export lazy imports consistent across routes and feature panels. */
export function lazyFeature<TComponent extends ComponentType<any>>(
  loader: () => Promise<{ default: TComponent }>
): LazyExoticComponent<TComponent> {
  return lazy(loader)
}

/** Warm a feature chunk without making prefetch failures user-visible. */
export function prefetchFeature(loader: () => Promise<unknown>) {
  void loader().catch(() => undefined)
}

/** Accessible loading state that can preserve a caller's layout placeholder. */
export function FeatureLoading({
  label = "Loading feature…",
  className,
}: {
  label?: string
  className?: string
}) {
  return (
    <div
      aria-label={label}
      aria-live="polite"
      className={cn(className)}
      role="status"
    />
  )
}

/** Stable error surface for feature-level boundaries to use when a chunk fails. */
export function FeatureError({
  label = "This feature could not be loaded.",
  className,
}: {
  label?: string
  className?: string
}) {
  return (
    <div aria-live="assertive" className={cn(className)} role="alert">
      {label}
    </div>
  )
}
