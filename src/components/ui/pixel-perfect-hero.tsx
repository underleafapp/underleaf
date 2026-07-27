import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { CursorIcon } from "@phosphor-icons/react"
import { cn } from "@/lib/utils";
import DottedBg2 from "@/components/ui/dotted-bg-2";

/* -----------------------------------------------------------------------------
 * HERO COMPONENT
 * -------------------------------------------------------------------------- */

interface PixelHeroProps {
  word1?: string;
  word2?: string;
  description?: ReactNode;
  badge?: string;
  children?: ReactNode;
}

export function PixelHero({
  word1 = "Silent",
  word2 = "Precision.",
  description = "Minimalist interfaces driven by refined motion. Every calculated detail delivers an elevated digital experience.",
  badge,
  children,
}: PixelHeroProps) {
  const [isLoaded, setIsLoaded] = useState(false);
  const paletteColors = ["#18181b", "#27272a", "#3f3f46", "#52525b", "#71717a"];

  useEffect(() => {
    const loadTimer = setTimeout(() => setIsLoaded(true), 50);
    return () => clearTimeout(loadTimer);
  }, []);

  return (
    <div className="relative w-full min-h-[90dvh] md:min-h-screen bg-background flex flex-col items-center justify-center gap-4 md:gap-6 pt-4 md:pt-8 pb-32 md:pb-44 px-2 sm:px-6 overflow-hidden select-none isolate rounded-3xl md:rounded-[2.5rem] [mask-image:radial-gradient(ellipse_85%_80%_at_50%_50%,black_15%,transparent_100%)]">
      {/* Dither background */}
      <div className="absolute inset-0 -z-10 pointer-events-none">
        <DottedBg2
          frequency={5}
          speed={2}
          cellSize={20}
          gamma={6}
          paletteBias={-1}
          bgColor="transparent"
          colors={paletteColors}
        />
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_0%,var(--background)_100%)] pointer-events-none" />
        <div className="absolute inset-x-0 top-0 h-48 bg-gradient-to-b from-background to-transparent pointer-events-none" />
        <div className="absolute inset-x-0 bottom-0 h-48 bg-gradient-to-t from-background to-transparent pointer-events-none" />
      </div>

      {/* Heading */}
      <div className="flex flex-col items-center justify-center text-center pointer-events-none w-full gap-3">
        {badge && (
          <span className="text-xs sm:text-sm font-medium px-3 py-1 rounded-full bg-orange-500/20 text-orange-600 dark:text-orange-400 dark:bg-orange-500/30 border border-orange-500/35 inline-flex items-center shrink-0 gap-1.5">
            <CursorIcon weight="regular" className="size-4" />
            {badge}
          </span>
        )}
        <h1 className="font-pixel text-4xl leading-tight sm:text-5xl sm:leading-snug md:text-7xl md:leading-tight text-foreground">
          {word1}<br />{word2}
        </h1>
      </div>

      {/* Description */}
      <div className="flex flex-col items-center justify-center text-center px-1 w-full pointer-events-none">
        <div className="text-sm sm:text-lg md:text-xl font-light text-foreground/85 max-w-[95%] sm:max-w-md md:max-w-xl px-1 leading-relaxed">
          {description}
        </div>
      </div>

      {children && (
        <div
          className={cn("pointer-events-auto w-full max-w-sm transition-all duration-1000 transform", isLoaded ? "opacity-100 translate-y-0" : "opacity-0 translate-y-8")}
          style={{ transitionDelay: "450ms" }}
        >
          {children}
        </div>
      )}
    </div>
  );
}
