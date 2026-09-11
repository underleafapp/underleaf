import { SlateElement } from "platejs/static"
import type { SlateElementProps } from "platejs/static"

import {
  createMediaNodeAdapter,
  MediaNodeShell,
  type MediaNodeSource,
} from "./media-node-shell"

const embedNodeAdapter = createMediaNodeAdapter<MediaNodeSource>("embed")

/** Portable static form for embeds: HTML keeps the frame and DOCX retains its URL. */
export function MediaEmbedElementStatic(props: SlateElementProps) {
  const { caption, url } = embedNodeAdapter(props.element as MediaNodeSource)

  return (
    <SlateElement {...props} className="py-2.5">
      <MediaNodeShell className="m-0 max-w-full">
        {url && <iframe className="w-full border-0" src={url} title="Embedded media" />}
        {url && (
          <p>
            <a href={url} rel="noopener noreferrer" target="_blank">Open embedded media</a>
            {": "}{url}
          </p>
        )}
        {caption && <figcaption>{caption}</figcaption>}
      </MediaNodeShell>
      {props.children}
    </SlateElement>
  )
}

/** DOCX conversion drops iframe/figure descendants, so use plain paragraphs. */
export function MediaEmbedElementDocx(props: SlateElementProps) {
  const { caption, url } = embedNodeAdapter(props.element as MediaNodeSource)

  return (
    <SlateElement {...props}>
      {url && <p>{url}</p>}
      {caption && <p>{caption}</p>}
      {props.children}
    </SlateElement>
  )
}
