import { MoonIcon, SunIcon, MonitorIcon } from "@phosphor-icons/react"
import { useTheme } from "@/lib/theme-provider"
import { Button } from "@/components/ui/button"

const icons = {
  light: SunIcon,
  dark: MoonIcon,
  system: MonitorIcon,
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
      variant="ghost"
      size="icon-sm"
      onClick={() => setTheme(next[theme])}
      title={`${labels[theme]} mode`}
    >
      <Icon className="size-4" />
    </Button>
  )
}
