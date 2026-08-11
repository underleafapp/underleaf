import { useMediaQuery } from "usehooks-ts"

const breakpoints = {
  sm: "(min-width: 640px)",
  md: "(min-width: 768px)",
  lg: "(min-width: 1024px)",
  xl: "(min-width: 1280px)",
  "2xl": "(min-width: 1536px)",
  mobile: "(max-width: 767px)",
  tablet: "(min-width: 768px) and (max-width: 1279px)",
  desktop: "(min-width: 1280px)",
  wide: "(min-width: 1200px)",
  landscape: "(orientation: landscape)",
  portrait: "(orientation: portrait)",
} as const

type Breakpoint = keyof typeof breakpoints

export { useMediaQuery }

export function useBreakpoint(breakpoint: Breakpoint): boolean {
  return useMediaQuery(breakpoints[breakpoint])
}
