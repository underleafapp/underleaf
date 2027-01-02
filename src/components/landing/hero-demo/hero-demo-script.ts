import type { Act } from "@/vendor/stageshow/kit/act"

// The landing hero's scripted story, shown until the visitor takes over.
// You ask Chipi (your own agent) for a section, it reads the paper, writes
// the section onto the page, checks it, and says what it did. The loop resets
// with a visible cause: restoring the earlier version from History puts the
// paper back.

export type Step = "off" | "running" | "done"

export type S = {
  typed: string
  asked: string
  answer: string
  sent: boolean
  read: Step
  edit: Step
  check: Step
  section: boolean
  words: number
  chart: boolean
  reply: number
  restored: boolean
}

export const PROMPT = "Add a Results section with a plot of cost against noise"
export const PARAGRAPH = "Comparisons per key grow slowly until p nears ½, then climb sharply, as the analysis predicts. Figure 2 plots both regimes."
export const WORDS = PARAGRAPH.split(" ").length
export const REPLY = "Added section 3 with Figure 2. Every reference resolves."
export const REPLY_WORDS = REPLY.split(" ").length
export const NOISE = [8, 9, 10, 12, 14, 18, 24, 33, 47]

export const initial: S = {
  typed: "",
  asked: PROMPT,
  answer: REPLY,
  sent: false,
  read: "off",
  edit: "off",
  check: "off",
  section: false,
  words: 0,
  chart: false,
  reply: 0,
  restored: false,
}

export const POSTER: S = {
  ...initial,
  typed: PROMPT,
  sent: true,
  read: "done",
  edit: "done",
  check: "done",
  section: true,
  words: WORDS,
  chart: true,
  reply: REPLY_WORDS,
}

/** From the finished page (shown until the visitor scrolls): roll back, then the agent writes the section again, ending where it began. */
export async function script(a: Act<S>) {
  await a.wait(900)

  // Reset with a cause: restore the earlier version from History
  a.mark("restore")
  await a.set({ restored: true })
  await a.wait(400)
  await a.set({ section: false })
  await a.wait(700)
  await a.snap({ chart: false, words: 0 })
  await a.set({ typed: "", sent: false, read: "off", edit: "off", check: "off", reply: 0 })
  await a.wait(1100)
  await a.set({ restored: false })
  await a.wait(600)

  // You ask the agent beside the page
  a.mark("ask")
  await a.type("typed", PROMPT, { interval: 32 })
  await a.wait(250)
  await a.key("enter")
  await a.set({ sent: true, read: "running" })
  await a.wait(900)

  // It reads the paper, then writes the section onto the page
  a.mark("write")
  await a.set({ read: "done", edit: "running" })
  await a.wait(400)
  await a.set({ section: true })
  await a.wait(350)
  for (let count = 1; count <= WORDS; count += 1) {
    a.put({ words: count })
    await a.wait(55)
  }
  await a.wait(200)
  await a.set({ chart: true })
  await a.wait(600)

  // It checks its work and says what it did
  a.mark("check")
  await a.set({ edit: "done", check: "running" })
  await a.wait(900)
  await a.set({ check: "done" })
  for (let count = 1; count <= REPLY_WORDS; count += 1) {
    a.put({ reply: count })
    await a.wait(70)
  }
  await a.wait(2600)
}
