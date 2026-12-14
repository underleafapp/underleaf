import { GENERAL_SETUP_STEPS } from "@/lib/agent-setup-prompt"

/** How to install Underleaf on a computer, shown on the landing page and in the browser editor. */
export const INSTALL_COMMANDS = [
  { label: "macOS / Linux", command: "curl -fsSL https://underleaf.xyz/install.sh | sh" },
  { label: "Windows", command: 'powershell -c "irm https://underleaf.xyz/install.ps1 | iex"' },
] as const

/** The latest GitHub release: the page where every download lives. */
export const RELEASES_HREF = "https://github.com/underleafapp/underleaf/releases/latest"

/** Direct downloads of the latest release (the install script above is the way that opens without a Gatekeeper warning on macOS). */
export const DOWNLOADS = [
  { label: "macOS, Apple silicon", file: "underleaf-desktop-darwin-arm64.tar.gz" },
  { label: "macOS, Intel", file: "underleaf-desktop-darwin-x64.tar.gz" },
  { label: "Windows", file: "underleaf-desktop-win32-x64.zip" },
  { label: "Linux, x64", file: "underleaf-desktop-linux-x64.tar.gz" },
  { label: "Linux, arm64", file: "underleaf-desktop-linux-arm64.tar.gz" },
].map((item) => ({ ...item, href: `${RELEASES_HREF}/download/${item.file}` }))

/** Clears the quarantine flag a browser puts on a downloaded app, so macOS opens it (the app is ad-hoc signed, not notarized). */
export const MAC_QUARANTINE_COMMAND = "xattr -dr com.apple.quarantine /Applications/Underleaf.app"

/** Where the landing page explains installing. */
export const INSTALL_PAGE_HREF = "/#install"

/** A prompt to paste into your agent: it installs Underleaf, then connects itself (`agent-setup-prompt.ts`). */
export const AGENT_INSTALL_PROMPT =
  `Install Underleaf for me. On macOS or Linux run \`${INSTALL_COMMANDS[0].command}\`; on Windows run \`${INSTALL_COMMANDS[1].command}\`. ` +
  "It installs the Underleaf app and the underleaf command line. " +
  GENERAL_SETUP_STEPS
