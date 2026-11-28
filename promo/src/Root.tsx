import { Composition } from "remotion"
import { Teaser } from "./Teaser"
import { DURATION, FPS, HEIGHT, WIDTH } from "./timing"

export function Root() {
  return <Composition id="Teaser" component={Teaser} durationInFrames={DURATION} fps={FPS} width={WIDTH} height={HEIGHT} />
}
