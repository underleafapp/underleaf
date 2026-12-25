import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import {
  BorderAllIcon,
  BorderBottomIcon,
  BorderLeftIcon,
  BorderNoneIcon,
  BorderRightIcon,
  BorderTopIcon,
} from "./table-icons"

describe("table border icon modules", () => {

  it("preserves accessible titles for each border action", () => {
    render(
      <div>
        <BorderAllIcon />
        <BorderBottomIcon />
        <BorderLeftIcon />
        <BorderNoneIcon />
        <BorderRightIcon />
        <BorderTopIcon />
      </div>
    )

    for (const title of [
      "Border All",
      "Border Bottom",
      "Border Left",
      "Border None",
      "Border Right",
      "Border Top",
    ]) {
      expect(screen.getByTitle(title)).toBeInTheDocument()
    }
  })
})
