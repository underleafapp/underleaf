import type { BlockType } from "@/types/block"

export type { BlockType }

export type TypstRenderer = (data: any, opts?: any) => string

export type DocxRenderer = (...args: any[]) => any

export type TypstRendererMap = {
  [K in BlockType]: TypstRenderer
}

export type DocxRendererMap = {
  [K in BlockType]: DocxRenderer
}
