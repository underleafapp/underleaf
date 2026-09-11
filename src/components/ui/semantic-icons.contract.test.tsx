import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowClockwiseIcon,
  ArrowCounterClockwiseIcon,
  CheckIcon,
  DownloadIcon,
  EraserIcon,
  FileArrowUpIcon,
  FilmStripIcon,
  ImageIcon,
  LinkIcon,
  ListIcon,
  MinusIcon,
  PaintBucketIcon,
  PlusIcon,
  SpeakerHighIcon,
  SpinnerIcon,
  TrashIcon,
  XIcon,
} from "@phosphor-icons/react"

import {
  AudioIcon,
  CheckmarkIcon,
  ClearFormattingIcon,
  CloseIcon,
  DecreaseIcon,
  DeleteIcon,
  DownloadFileIcon,
  FillColorIcon,
  ImagePlaceholderIcon,
  IncreaseIcon,
  LoadingIcon,
  NextIcon,
  OpenLinkIcon,
  PreviousIcon,
  RedoIcon,
  ToggleIcon,
  UndoIcon,
  UploadFileIcon,
  VideoIcon,
} from "./semantic-icons"

describe("semantic icon aliases", () => {
  it("map product meanings to the canonical Phosphor icons", () => {
    expect(RedoIcon).toBe(ArrowClockwiseIcon)
    expect(UndoIcon).toBe(ArrowCounterClockwiseIcon)
    expect(ToggleIcon).toBe(ListIcon)
    expect(CheckmarkIcon).toBe(CheckIcon)
    expect(PreviousIcon).toBe(ArrowLeftIcon)
    expect(NextIcon).toBe(ArrowRightIcon)
    expect(DownloadFileIcon).toBe(DownloadIcon)
    expect(ClearFormattingIcon).toBe(EraserIcon)
    expect(UploadFileIcon).toBe(FileArrowUpIcon)
    expect(VideoIcon).toBe(FilmStripIcon)
    expect(ImagePlaceholderIcon).toBe(ImageIcon)
    expect(OpenLinkIcon).toBe(LinkIcon)
    expect(DecreaseIcon).toBe(MinusIcon)
    expect(FillColorIcon).toBe(PaintBucketIcon)
    expect(IncreaseIcon).toBe(PlusIcon)
    expect(AudioIcon).toBe(SpeakerHighIcon)
    expect(LoadingIcon).toBe(SpinnerIcon)
    expect(DeleteIcon).toBe(TrashIcon)
    expect(CloseIcon).toBe(XIcon)
  })

  it("preserve labelled control accessibility when icons are rendered", () => {
    render(
      <div>
        <button aria-label="Redo" type="button"><RedoIcon /></button>
        <button aria-label="Undo" type="button"><UndoIcon /></button>
        <button aria-label="Toggle" type="button"><ToggleIcon /></button>
        <button aria-label="Checked" type="button"><CheckmarkIcon /></button>
      </div>
    )

    expect(screen.getByRole("button", { name: "Redo" }).querySelector("svg")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Undo" }).querySelector("svg")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Toggle" }).querySelector("svg")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Checked" }).querySelector("svg")).toBeTruthy()
  })
})
