import { Moon, Sun, Monitor } from "lucide-react"
import { useTheme } from "@/lib/theme-provider"
import { Button } from "@/components/ui/button"

const icons = {
  light: Sun,
  dark: Moon,
  system: Monitor,
}

const labels: Record<string, string> = {
  light: "Light",
  dark: "Dark",
  system: "System",
}

const next: Record<string, "light" | "dark" | "system"> = {
  light: "dark",
  dark: "system",
  system: "light",
}

export function ModeToggle() {
  const { theme, setTheme } = useTheme()
  const Icon = icons[theme]

  return (
    <Button
      variant="outline"
      size="icon-sm"
      onClick={() => setTheme(next[theme])}
      title={`${labels[theme]} mode`}
    >
      <Icon className="size-4" />
    </Button>
  )
}
