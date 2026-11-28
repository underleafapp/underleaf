/** How to install Underleaf on a computer, shown on the landing page and in the browser editor. */
export const INSTALL_COMMANDS = [
  { label: "macOS / Linux", command: "curl -fsSL https://underleaf.xyz/install.sh | sh" },
  { label: "Windows", command: 'powershell -c "irm https://underleaf.xyz/install.ps1 | iex"' },
  { label: "npm", command: "npm install -g underleaf && underleaf setup" },
] as const

/** Where the landing page explains installing. */
export const INSTALL_PAGE_HREF = "/#install"

