"use client"

import type { HTMLAttributes } from "react"
import type { MarqueeProps as FastMarqueeProps } from "react-fast-marquee"
import FastMarqueeModule from "react-fast-marquee"

import { cn } from "@/lib/utils"

// react-fast-marquee ships CommonJS only. Vite 8's interop can hand the default import
// back as the whole `exports` object ({ default: Marquee }), so unwrap it when that happens.
const FastMarquee: typeof FastMarqueeModule =
  (FastMarqueeModule as unknown as { default?: typeof FastMarqueeModule }).default ??
  FastMarqueeModule

export type MarqueeProps = HTMLAttributes<HTMLDivElement>

export const Marquee = ({ className, ...props }: MarqueeProps) => (
  <div
    className={cn("relative w-full overflow-hidden", className)}
    {...props}
  />
)

export type MarqueeContentProps = FastMarqueeProps

export const MarqueeContent = ({
  loop = 0,
  autoFill = true,
  pauseOnHover = true,
  ...props
}: MarqueeContentProps) => (
  <FastMarquee
    autoFill={autoFill}
    loop={loop}
    pauseOnHover={pauseOnHover}
    {...props}
  />
)

export type MarqueeFadeProps = HTMLAttributes<HTMLDivElement> & {
  side: "left" | "right"
}

export const MarqueeFade = ({
  className,
  side,
  ...props
}: MarqueeFadeProps) => (
  <div
    data-side={side}
    className={cn(
      "pointer-events-none absolute inset-y-0 z-10 h-full w-16 from-background to-transparent",
      "data-[side=left]:left-0 data-[side=left]:bg-linear-to-r",
      "data-[side=right]:right-0 data-[side=right]:bg-linear-to-l",
      "backdrop-blur-[1px]",
      className
    )}
    {...props}
  />
)

export type MarqueeItemProps = HTMLAttributes<HTMLDivElement>

export const MarqueeItem = ({ className, ...props }: MarqueeItemProps) => (
  <div className={cn("mx-2 shrink-0 object-contain", className)} {...props} />
)
