import { cn } from "@/lib/utils"
import { Doodle } from "@/components/landing/doodles"

interface SectionHeadingProps {
  title: string
  description?: string
  className?: string
}

export function SectionHeading({ title, description, className }: SectionHeadingProps) {
  return (
    <div className={cn("flex flex-col items-center text-center gap-3", className)}>
      <h2 className="font-display text-3xl sm:text-4xl md:text-5xl font-medium text-foreground text-balance">
        {title}
      </h2>
      <Doodle kind="wave" className="-mt-1 h-3 w-28 text-foreground/40" />
      {description && (
        <p className="text-sm sm:text-base md:text-lg text-muted-foreground max-w-2xl leading-relaxed">
          {description}
        </p>
      )}
    </div>
  )
}
