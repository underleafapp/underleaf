import { SlateElement } from "platejs/static"
import type { SlateElementProps } from "platejs/static"

import { mediaCaptionText } from "./media-caption-text"

/** Portable static form for embeds: HTML keeps the frame and DOCX retains its URL. */
export function MediaEmbedElementStatic(props: SlateElementProps) {
  const rawUrl = typeof props.element.url === "string" ? props.element.url : ""
  const url = /^https?:\/\//i.test(rawUrl) ? rawUrl : ""
  const captionText = mediaCaptionText((props.element as { caption?: unknown }).caption)

  return (
    <SlateElement {...props} className="py-2.5">
      <figure className="m-0 max-w-full">
        {url && <iframe className="w-full border-0" src={url} title="Embedded media" />}
        {url && (
          <p>
            <a href={url} rel="noopener noreferrer" target="_blank">Open embedded media</a>
            {": "}{url}
          </p>
        )}
        {captionText && <figcaption>{captionText}</figcaption>}
      </figure>
      {props.children}
    </SlateElement>
  )
}

/** DOCX conversion drops iframe/figure descendants, so use plain paragraphs. */
export function MediaEmbedElementDocx(props: SlateElementProps) {
  const rawUrl = typeof props.element.url === "string" ? props.element.url : ""
  const url = /^https?:\/\//i.test(rawUrl) ? rawUrl : ""
  const captionText = mediaCaptionText((props.element as { caption?: unknown }).caption)

  return (
    <SlateElement {...props}>
      {url && <p>{url}</p>}
      {captionText && <p>{captionText}</p>}
      {props.children}
    </SlateElement>
  )
}
