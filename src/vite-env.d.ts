/// <reference types="vite/client" />

declare module "*.css" {
  const content: string
  export default content
}

declare module "pagedjs-browser-bundle?raw" {
  const source: string
  export default source
}
