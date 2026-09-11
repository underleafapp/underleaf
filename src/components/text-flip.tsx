"use client"

import { Children, useEffect, useState } from "react"
import type { Transition, Variants } from "motion/react"
import { AnimatePresence, motion } from "motion/react"

import { motionTokens, useReducedMotion } from "@/lib/motion"
import { cn } from "@/lib/utils"

const defaultVariants: Variants = {
  initial: { y: "-20%", opacity: 0, filter: "blur(1px)" },
  animate: {
    y: "0%",
    opacity: 1,
    filter: "blur(0px)",
  },
  exit: {
    y: "40%",
    opacity: 0,
    filter: "blur(1px)",
    transition: { ease: "easeOut" },
  },
}

type MotionElement = typeof motion.p | typeof motion.span | typeof motion.code

export type TextFlipProps = {
  as?: MotionElement
  className?: string
  children: React.ReactNode[]
  interval?: number
  transition?: Transition
  variants?: Variants
  play?: boolean
  onIndexChange?: (index: number) => void
}

export function TextFlip({
  as: Component = motion.p,
  className,
  children,
  interval = 2,
  transition = { duration: 0.3 },
  variants = defaultVariants,
  play = true,
  onIndexChange,
}: TextFlipProps) {
  const [currentIndex, setCurrentIndex] = useState(0)
  const reducedMotion = useReducedMotion()
  const items = Children.toArray(children)
  const effectiveVariants = reducedMotion
    ? {
        ...variants,
        initial: variants.animate,
        exit: variants.animate,
      }
    : variants

  useEffect(() => {
    if (!play) return

    const timer = setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % items.length)
    }, interval * 1000)

    return () => clearInterval(timer)
  }, [play, interval, items.length])

  useEffect(() => {
    onIndexChange?.(currentIndex)
  }, [currentIndex, onIndexChange])

  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <Component
        key={currentIndex}
        className={cn("inline-block", className)}
        initial={reducedMotion ? false : "initial"}
        animate="animate"
        exit={reducedMotion ? "animate" : "exit"}
        transition={reducedMotion ? { duration: motionTokens.duration.instant } : transition}
        variants={effectiveVariants}
      >
        {items[currentIndex]}
      </Component>
    </AnimatePresence>
  )
}
