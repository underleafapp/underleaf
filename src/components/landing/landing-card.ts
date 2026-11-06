import { cva, type VariantProps } from "class-variance-authority"

/**
 * The landing's one card surface: a warm sheet of paper with a second sheet
 * peeking out behind it. No sketched edge, no plain gray box.
 */
export const landingPaperCard =
  "rounded-[18px] bg-[#fffdf8] ring-1 ring-[rgb(70_50_20/0.09)] shadow-[0_1px_2px_rgb(70_50_20/0.05),0_16px_30px_-20px_rgb(70_50_20/0.28),6px_6px_0_-1px_#f2eee4,6px_6px_0_0_rgb(70_50_20/0.09)]"

/** Shared card surface used by the landing feature grids. */
export const landingFeatureCardVariants = cva(
  `${landingPaperCard} p-6`,
  {
    variants: {
      size: {
        compact: "space-y-3 transition-transform hover:-translate-y-0.5",
        spacious: "md:p-8 space-y-3 transition-transform hover:-translate-y-0.5",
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
