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

/**
 * Product-level icon names keep meaning at call sites and leave the icon
 * library choice in one place. Keep aliases as direct exports so their SVG
 * output and inherited IconContext behavior remain unchanged.
 */
export {
  ArrowClockwiseIcon as RedoIcon,
  ArrowCounterClockwiseIcon as UndoIcon,
  CheckIcon as CheckmarkIcon,
  ListIcon as ToggleIcon,
  ArrowLeftIcon as PreviousIcon,
  ArrowRightIcon as NextIcon,
  DownloadIcon as DownloadFileIcon,
  EraserIcon as ClearFormattingIcon,
  FileArrowUpIcon as UploadFileIcon,
  FilmStripIcon as VideoIcon,
  ImageIcon as ImagePlaceholderIcon,
  LinkIcon as OpenLinkIcon,
  MinusIcon as DecreaseIcon,
  PaintBucketIcon as FillColorIcon,
  PlusIcon as IncreaseIcon,
  SpeakerHighIcon as AudioIcon,
  SpinnerIcon as LoadingIcon,
  TrashIcon as DeleteIcon,
  XIcon as CloseIcon,
}
