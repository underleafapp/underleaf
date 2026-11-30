import { SlateElement, type SlateElementProps } from "platejs/static"
import { renderPlotSvg } from "./function-plot-svg"
import { mediaCaptionText } from "./media-caption"

/** HTML and web exports: the graph as inline vector SVG, the same drawing the editor and PDF show. */
export function PlotElementStatic(props: SlateElementProps) {
  const element = props.element as Record<string, unknown>
  const { svg, description } = renderPlotSvg(element)
  const caption = mediaCaptionText(element.caption)
  return (
    <SlateElement {...props}>
      <figure style={{ margin: "1rem auto", maxWidth: "100%", textAlign: "center" }}>
        <div role="img" aria-label={description} style={{ maxWidth: 640, margin: "0 auto" }} dangerouslySetInnerHTML={{ __html: svg.replace(/ width="\d+" height="\d+"/, ' width="100%" height="auto"').replace(/ role="img"/, ' aria-hidden="true"') }} />
        {caption ? <figcaption style={{ marginTop: 8, fontStyle: "italic" }}>{caption}</figcaption> : null}
      </figure>
      {props.children}
    </SlateElement>
  )
}
