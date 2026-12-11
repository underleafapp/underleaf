# Chipi

Chipi is the assistant's face in Underleaf. It is one character everywhere: it
hosts the welcome flow, coaches the tour, waits in the Agent panel when a
conversation is empty, and shows while a turn runs (thinking) and when it ends
(happy). Earlier builds had two mascots (Pip the leaf in onboarding, Buddy in
the editor). Both are gone.

The web build draws it in `src/features/chipi/chipi.tsx`. Every number that
decides how it looks and moves is in `src/features/chipi/chipi-spec.ts`, so a
native renderer (the GPUI app) can draw the same Chipi from the same table.
Keep the two in step: change the spec, not the drawing.

## Drawing

All sizes are fractions of `s`, the side of the body, in logical pixels.

1. **Body**: a square `s × s` with corner radius `0.32 s`, filled with the tone's
   face color (`ink`: the theme's foreground, so black in light mode and near
   white in dark; `paper`: inverted; `brand`: the accent). A 1 px
   `line-strong` ring and the `xs` shadow.
2. **Top light** (from 32 px up, not on `brand`): a radial gradient over the
   body, centered at 30 % across and 12 % down, 120 % × 90 % wide, from the
   face color mixed 16 % toward white, to the plain face color at 55 %.
3. **Eyes**: two capsules side by side, centered, `0.14 s` apart. Width
   `e = max(2, 0.13 s)`, open height `1.75 e`, fully rounded, in the tone's eye
   color. The lid value (0 to 1) multiplies the height.
   - `round` eyes (surprised): width `× 1.45` and both sides `× 1.35`.
   - `arc` eyes (happy, wave): a stroked arc instead of the capsule, drawn in a
     `1.7 e × 1.4 e` box: `M1.5 6.5 Q5 0.5 8.5 6.5` in a 10 × 8 view box, stroke
     2.2 units, round caps.
4. **Cheeks** (only with `arc` eyes, from 32 px up): two brand-colored ovals,
   `0.12 s × 0.07 s`, at `±0.27 s` across from the middle and `0.14 s` below
   it, at 50 % opacity, popping in.
5. **Ground shadow** (stages only): an ellipse `0.86 s × 0.14 s`, `0.13 s` below
   the body, foreground at 15 % with a 2 px blur. It shrinks and fades as Chipi
   rises: scale and opacity `max(0.35, 1 + y / 0.9 s)` with `y` the (negative)
   hop offset.

The body transforms (hop, squash, tilt) pivot on the bottom middle.

## Moods

`CHIPI_MOODS` gives, per mood, the eye shape, lid, where the eyes look (in
units of `reach = 0.085 s`) and a head tilt.

| Mood | Eyes | Look | Body |
|---|---|---|---|
| idle | open | follows the pointer | breathes |
| listening | open | down right (0.45, 0.75) | breathes |
| thinking | open | sweeps side to side, up 0.35 | breathes |
| happy | arc + cheeks | up 0.3 | hops |
| sleepy | lids at 0.32 | down 0.6 | still |
| wave | arc + cheeks | up 0.3 | rocks through −10°, 10°, −6° |
| curious | open | follows the target | tilts 8° |
| surprised | round | up 0.2 | half hop |

- **Follow**: aim at the pointer (or the center of the element named by
  `lookAt`, re-read every 250 ms). Direction from Chipi's center, length
  `reach × min(1, distance / 240 px)`. The eyes ride a spring
  (stiffness 220, damping 22).
- **Blink**: every 3.2 to 7 s at random, the lid goes 1 → 0.1 → 1 over 0.18 s.
  Not while sleepy or with arc eyes.
- **Breathe** (from 32 px up, not sleepy): height × 1 → 1.025 → 1 over 3.2 s,
  forever.
- **Hop**: up `0.18 s` and back over 0.55 s (45 % of the time going up, ease
  out then in), then a landing squash: width `1.12 → 1`, height `0.88 → 1` on
  a bouncy spring (bounce 0.5, 0.45 s).
- **Entrances**: `drop` starts `1.6 s` above, falls in 0.5 s (ease in), then
  squashes; `pop` grows from 0.6 on a spring (bounce 0.45, 0.5 s). Both fade in
  over 0.18 s.
- **Reduced motion**: no follow, blink, breath, hop, tilt or entrance; moods
  only change the eyes.

## Where Chipi appears, and how big

| Place | Size | Moods |
|---|---|---|
| Welcome flow stage | 104, with ground | drop in, wave, listening while the name is typed, curious toward a hovered choice, happy on each pick |
| Welcome flow, last step | 34 | hops into the drawn editor's Agent panel |
| Agent panel, empty | 52, with ground and glow | pop in; listening while the person types |
| Agent panel, no agent | 48, with ground and glow | sleepy |
| Running turn | 20 | thinking |
| Finished turn | 16 | happy |
| Tour card | 44 | wave to offer; curious and looking at the spotlit control; happy on each quest |
| Tour finale | 56 | happy |
| Tour paused pill | 28 | idle |
| Home welcome (no launcher) | 52, with ground and glow | wave |

The **glow** (`chipi-glow` in `src/index.css`) is the warm light Chipi stands
in, the same in every place: a circle filled with a radial gradient from the
brand color at 16 % to clear.

## The name

The welcome flow asks what to call the person and keeps it on this computer
only (`underleaf-chipi` in `localStorage`, `chipi-store.ts`). Chipi uses the
first word of it: "What should we work on, Sam?" in the Agent panel, "Hi
Sam, it's Chipi!" when the tour starts, "You're a natural, Sam!" at its end.

## Welcome flow scene (for a native port)

The launcher window (880 × 540). Two columns: a 300 px stage on the left,
the dialogue on the right (56 px right margin).

- Backdrop: the brand glow centered on the stage, a 20 px dot grid that fades
  out from the stage, and three small drawn pages drifting slowly (6 s up and
  down) that lean away from the pointer (parallax 14 to 26 px).
- Chipi stands on the stage. Its line is a speech bubble with a tail toward
  it: the title in the title face, the line typed out at 14 ms a letter, with
  the full line's space held so the bubble never grows.
- Steps: hello, name, theme, window (macOS only), agents, ready. Enter moves on.
  Picks apply live (the room changes theme as you pick).
- On the ready step Chipi leaves the stage and hops into a drawing of the
  editor: the page, and the Agent panel saying "What should we work on, Sam?",
  which is what the person sees when they open their first document.
