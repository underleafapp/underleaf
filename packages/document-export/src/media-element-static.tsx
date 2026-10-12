import type { TCaptionProps, TImageElement, TResizableProps } from "platejs"
import { SlateElement, type SlateElementProps } from "platejs/static"
import { mediaCaptionText } from "./media-caption"

function safeAssetUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  const raw = value.trim()
  if (!raw || raw.includes("\\")) return undefined
  if (/^data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=]+$/i.test(raw)) return raw
  try {
    const parsed = new URL(raw)
    return parsed.protocol === "http:" || parsed.protocol === "https:" || parsed.protocol === "blob:" ? raw : undefined
  } catch {
    try {
      const decoded = decodeURIComponent(raw)
      if (decoded.includes("\\") || decoded.split(/[?#]/, 1)[0]?.split("/").includes("..")) return undefined
    } catch {
      return undefined
    }
    return raw.startsWith("//") ? undefined : raw
  }
}

/** Static image output shared by the browser and headless Node HTML codecs. */
export function ImageElementStatic(props: SlateElementProps<TImageElement & TCaptionProps & TResizableProps>) {
  const { align = "center", width } = props.element
  const caption = mediaCaptionText(props.element.caption)
  const source = safeAssetUrl(props.element.url)
  return (
    <SlateElement {...props} className="py-2.5" style={{ textAlign: align }}>
      <figure className="group relative m-0 inline-block" style={{ width, maxWidth: "100%", display: "inline-block", margin: 0 }}>
        <div className="relative min-w-[92px] max-w-full" style={{ textAlign: align }}>
          <img
            className="w-full max-w-full cursor-default object-cover px-0 rounded-sm"
            alt={typeof props.element.alt === "string" ? props.element.alt : ""}
            src={source}
          />
        </div>
        {caption ? <figcaption className="mx-auto mt-2 h-[24px] max-w-full" style={{ textAlign: "center", whiteSpace: "pre-wrap" }}>{caption}</figcaption> : null}
      </figure>
      {props.children}
    </SlateElement>
  )
}
