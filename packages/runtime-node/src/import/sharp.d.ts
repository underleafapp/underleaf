declare module "sharp" {
  interface SharpMetadata {
    format?: string
    compression?: string
    width?: number
    height?: number
    autoOrient?: { width: number; height: number }
  }

  interface SharpOutputInfo {
    width: number
    height: number
  }

  interface SharpPipeline {
    metadata(): Promise<SharpMetadata>
    rotate(): SharpPipeline
    resize(options: { width: number; height: number; fit: "fill" }): SharpPipeline
    png(): SharpPipeline
    toBuffer(options: { resolveWithObject: true }): Promise<{ data: Buffer; info: SharpOutputInfo }>
  }

  interface SharpOptions {
    limitInputPixels: number
    failOn: "error"
    sequentialRead: boolean
  }

  export default function sharp(input: Buffer, options: SharpOptions): SharpPipeline
}
