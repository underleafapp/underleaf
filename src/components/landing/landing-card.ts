import { cva, type VariantProps } from "class-variance-authority"

/** Shared card surface used by the landing feature grids. */
export const landingFeatureCardVariants = cva(
  "rounded-2xl bg-muted/40 p-6",
  {
    variants: {
      size: {
        compact: "space-y-3 transition-colors hover:bg-muted/60",
        spacious: "md:p-8 space-y-3 transition-colors hover:bg-muted/60",
      },
    },
    defaultVariants: {
      size: "compact",
    },
  }
)

export type LandingFeatureCardVariants = VariantProps<
  typeof landingFeatureCardVariants
>
