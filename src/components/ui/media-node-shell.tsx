import type { CSSProperties, ReactNode } from "react"

import { cn } from "@/lib/utils"
import {
  mediaCaptionText,
  safeMediaUrl,
  type MediaUrlPolicy,
} from "@/lib/media-policy"

export type MediaNodeSource = {
  caption?: unknown
  url?: unknown
}

export type MediaNodePresentation = {
  caption: string
  url?: string
}

export type MediaNodeAdapter<TNode extends MediaNodeSource> = (
  node: TNode
) => MediaNodePresentation

export function createMediaNodeAdapter<TNode extends MediaNodeSource>(
  policy: MediaUrlPolicy = "asset"
): MediaNodeAdapter<TNode> {
  return (node) => ({
    caption: mediaCaptionText(node.caption),
    url: safeMediaUrl(node.url, policy),
  })
}

export function MediaNodeShell({
  children,
  caption,
  className,
  contentEditable,
  style,
}: {
  children: ReactNode
  caption?: ReactNode
  className?: string
  contentEditable?: boolean
  style?: CSSProperties
}) {
  return (
    <figure
      className={cn(className)}
      contentEditable={contentEditable}
      style={style}
    >
      {children}
      {caption}
    </figure>
  )
}
