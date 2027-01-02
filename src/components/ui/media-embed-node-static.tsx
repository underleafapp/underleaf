import { SlateElement } from "platejs/static"
import type { SlateElementProps } from "platejs/static"

import { mediaCaptionText, safeMediaUrl } from "@/lib/media-policy"

/** Portable static form for embeds: HTML keeps the frame and DOCX retains its URL. */
export function MediaEmbedElementStatic(props: SlateElementProps) {
  const caption = mediaCaptionText(props.element.caption)
  const url = safeMediaUrl(props.element.url, "embed")

  return (
    <SlateElement {...props} className="py-2.5">
      <figure className="m-0 max-w-full">
        {url && <iframe className="w-full border-0" src={url} title="Embedded media" />}
        {url && (
          <p className="ul-embed-link">
            <a href={url} rel="noopener noreferrer" target="_blank">Open embedded media</a>
            {": "}{url}
          </p>
        )}
        {caption && <figcaption>{caption}</figcaption>}
      </figure>
      {props.children}
    </SlateElement>
  )
}
