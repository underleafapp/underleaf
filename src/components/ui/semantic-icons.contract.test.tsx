import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowClockwiseIcon,
  ArrowCounterClockwiseIcon,
  ArrowsOutLineVerticalIcon,
  CheckIcon,
  CodeIcon,
  DownloadIcon,
  DotsThreeIcon,
  EraserIcon,
  FileArrowUpIcon,
  FilmStripIcon,
  HighlighterIcon,
  ImageIcon,
  KeyboardIcon,
  LinkIcon,
  ListBulletsIcon,
  ListChecksIcon,
  ListIcon,
  ListNumbersIcon,
  MinusIcon,
  PaintBucketIcon,
  PlusIcon,
  SpeakerHighIcon,
  SpinnerIcon,
  TextAlignCenterIcon,
  TextAlignJustifyIcon,
  TextAlignLeftIcon,
  TextAlignRightIcon,
  TextIndentIcon,
  TextOutdentIcon,
  TextStrikethroughIcon,
  TextSubscriptIcon,
  TextSuperscriptIcon,
  TextUnderlineIcon,
  TrashIcon,
  XIcon,
} from "@underleaf/document-export/product-icons"

import {
  AudioIcon,
  AlignTextCenterIcon,
  AlignTextJustifyIcon,
  AlignTextLeftIcon,
  AlignTextRightIcon,
  BulletedListIcon,
  CheckmarkIcon,
  ClearFormattingIcon,
  CloseIcon,
  DecreaseIcon,
  DeleteIcon,
  DownloadFileIcon,
  FillColorIcon,
  HighlightIcon,
  ImagePlaceholderIcon,
  IncreaseIcon,
  IncreaseIndentIcon,
  DecreaseIndentIcon,
  InlineCodeIcon,
  KeyboardShortcutIcon,
  LineHeightIcon,
  LoadingIcon,
  NextIcon,
  MoreOptionsIcon,
  NumberedListIcon,
  OpenLinkIcon,
  PreviousIcon,
  RedoIcon,
  ToggleIcon,
  TodoListIcon,
  UndoIcon,
  UploadFileIcon,
  StrikethroughIcon,
  SubscriptIcon,
  SuperscriptIcon,
  UnderlineIcon,
  VideoIcon,
} from "./semantic-icons"

describe("semantic icon aliases", () => {
  it("map product meanings to the canonical Hugeicons icons", () => {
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
    expect(AlignTextLeftIcon).toBe(TextAlignLeftIcon)
    expect(AlignTextCenterIcon).toBe(TextAlignCenterIcon)
    expect(AlignTextRightIcon).toBe(TextAlignRightIcon)
    expect(AlignTextJustifyIcon).toBe(TextAlignJustifyIcon)
    expect(IncreaseIndentIcon).toBe(TextIndentIcon)
    expect(DecreaseIndentIcon).toBe(TextOutdentIcon)
    expect(BulletedListIcon).toBe(ListBulletsIcon)
    expect(NumberedListIcon).toBe(ListNumbersIcon)
    expect(TodoListIcon).toBe(ListChecksIcon)
    expect(InlineCodeIcon).toBe(CodeIcon)
    expect(HighlightIcon).toBe(HighlighterIcon)
    expect(StrikethroughIcon).toBe(TextStrikethroughIcon)
    expect(SubscriptIcon).toBe(TextSubscriptIcon)
    expect(SuperscriptIcon).toBe(TextSuperscriptIcon)
    expect(UnderlineIcon).toBe(TextUnderlineIcon)
    expect(LineHeightIcon).toBe(ArrowsOutLineVerticalIcon)
    expect(MoreOptionsIcon).toBe(DotsThreeIcon)
    expect(KeyboardShortcutIcon).toBe(KeyboardIcon)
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
