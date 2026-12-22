import { mkdirSync } from "node:fs"
import path from "node:path"
import type { Page } from "@playwright/test"

/** With `E2E_SHOTS=<folder>`, saves a picture of the window, light and dark, to look at; otherwise does nothing. */
export async function look(page: Page, name: string): Promise<void> {
  const folder = process.env.E2E_SHOTS
  if (!folder) return
  mkdirSync(folder, { recursive: true })
  await page.screenshot({ path: path.join(folder, `${name}.png`) })
  await page.evaluate(() => document.documentElement.classList.add("dark"))
  await page.waitForTimeout(150)
  await page.screenshot({ path: path.join(folder, `${name}-dark.png`) })
  await page.evaluate(() => document.documentElement.classList.remove("dark"))
}
