/** The parts of Playwright's internal installer bundle that the standalone executable uses. */
declare module "playwright-core/lib/coreBundle" {
  interface PlaywrightExecutable { readonly name: string }
  export const registry: {
    registry: {
      findExecutable(name: string): PlaywrightExecutable | undefined
      install(executables: readonly PlaywrightExecutable[]): Promise<void>
    }
    runOopDownloadBrowserMain(): void
  }
}
