const SITE = "https://underleaf.xyz"

export interface SupportLink { label: string; hint: string; href: string }

/** Where Settings and the Help menu send people. The desktop menu (`apps/desktop/src/menu.ts`) lists the same pages. */
export const SUPPORT_LINKS: { help: SupportLink[]; legal: SupportLink[] } = {
  help: [
    { label: "Help center", hint: "Guides for writing, styling and exporting.", href: `${SITE}/help` },
    { label: "Contact support", hint: "support@underleaf.xyz", href: "mailto:support@underleaf.xyz" },
    { label: "Report an issue", hint: "Open an issue on GitHub.", href: "https://github.com/underleafapp/underleaf/issues" },
    { label: "Release notes", hint: "What is new in each version.", href: "https://github.com/underleafapp/underleaf/releases" },
    { label: "Blog", hint: "Longer posts about Underleaf.", href: `${SITE}/blog` },
  ],
  legal: [
    { label: "Privacy policy", hint: "What Underleaf does and does not collect.", href: `${SITE}/privacy` },
    { label: "Terms of service", hint: "The terms for using Underleaf.", href: `${SITE}/terms` },
  ],
}
