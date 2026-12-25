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
      className={className}
      role="status"
    />
  )
}
