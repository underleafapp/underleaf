"use client"

import { useState, type DragEvent, type FormEvent } from "react"
import {
  CaretDownIcon,
  CaretUpIcon,
  CheckIcon,
  DotsSixVerticalIcon,
  DotsThreeIcon,
  EyeIcon,
  EyeSlashIcon,
  PencilSimpleIcon,
  TrashIcon,
  XIcon,
} from "@phosphor-icons/react"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import type { BlockCardData } from "./blocks-panel"

function getIconColorStyle(colorStyle: string): string {
  return colorStyle
    .split(/\s+/)
    .filter((className) => (
      !className.startsWith("bg-")
      && !className.startsWith("dark:bg-")
      && className !== "border"
      && !className.startsWith("border-")
    ))
    .join(" ")
}

function formatBlockTypeLabel(typeLabel: string): string {
  return typeLabel
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase())
}

export function BlockCardIcon({ card }: { card: BlockCardData }) {
  const [imageError, setImageError] = useState(false)
  const Icon = card.icon

  if (card.imageUrl && !imageError) {
    return (
      <div className="relative size-7 shrink-0 overflow-hidden rounded-md bg-muted">
        <img
          src={card.imageUrl}
          alt={card.name}
          onError={() => setImageError(true)}
          className="size-full object-cover"
          loading="lazy"
        />
      </div>
    )
  }

  return (
    <Icon
      aria-hidden="true"
      className={cn("size-5 shrink-0 transition-colors", getIconColorStyle(card.colorStyle))}
      weight="regular"
    />
  )
}

export interface BlockCardRowProps {
  card: BlockCardData
  cardCount: number
  isActive: boolean
  isDragging: boolean
  showDropBefore: boolean
  showDropAfter: boolean
  isMutationLocked: boolean
  isRenaming: boolean
  renameValue: string
  onCardClick: () => void
  onDragStart: (event: DragEvent<HTMLDivElement>) => void
  onDragOver: (event: DragEvent<HTMLDivElement>) => void
  onDragLeave: () => void
  onDragEnd: () => void
  onMoveBlock: (direction: "up" | "down") => void
  onRenameBlock: () => void
  onRenameValueChange: (value: string) => void
  onCommitRename: (event: FormEvent<HTMLFormElement>) => void
  onCancelRename: () => void
  onToggleDisabled: () => void
  onDeleteBlock: () => void
}

export function BlockCardRow({
  card,
  cardCount,
  isActive,
  isDragging,
  showDropBefore,
  showDropAfter,
  isMutationLocked,
  isRenaming,
  renameValue,
  onCardClick,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDragEnd,
  onMoveBlock,
  onRenameBlock,
  onRenameValueChange,
  onCommitRename,
  onCancelRename,
  onToggleDisabled,
  onDeleteBlock,
}: BlockCardRowProps) {
  return (
    <div className="relative">
      {showDropBefore && (
        <div
          data-testid="drop-indicator-before"
          className="absolute -top-1 left-0 right-0 z-10 h-0.5 rounded-full bg-primary shadow-xs"
        />
      )}

      <div
        role="listitem"
        aria-label={`${card.name}: ${card.description}`}
        aria-disabled={card.isDisabled || undefined}
        draggable={!isMutationLocked}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDragEnd={onDragEnd}
        onClick={onCardClick}
        className={cn(
          "group relative flex w-full min-w-0 items-center gap-2.5 rounded-xl border px-2.5 py-2.5 transition-[background-color,border-color,transform,opacity] duration-150 cursor-pointer",
          "border-neutral-300/80 bg-neutral-100 hover:border-neutral-400 hover:bg-neutral-200 dark:border-neutral-700 dark:bg-neutral-800 dark:hover:border-neutral-600 dark:hover:bg-neutral-700",
          isActive && "border-neutral-500 bg-neutral-200/70 ring-1 ring-neutral-400/50 dark:border-neutral-500 dark:bg-neutral-700/70 dark:ring-neutral-500/50",
          isDragging && "scale-[0.985] border-dashed opacity-40",
          isMutationLocked && "cursor-default opacity-75",
          card.isDisabled && "border-dashed border-neutral-300/70 bg-neutral-100/60 dark:border-neutral-700/70 dark:bg-neutral-800/60 opacity-65",
        )}
      >
        <div
          title={isMutationLocked ? "Editing locked" : "Drag to reorder"}
          className={cn(
            "flex size-4 shrink-0 items-center justify-center text-muted-foreground/55 transition-colors",
            !isMutationLocked && "cursor-grab active:cursor-grabbing group-hover:text-muted-foreground",
          )}
        >
          <DotsSixVerticalIcon className="size-4" weight="regular" />
        </div>

        <BlockCardIcon card={card} />

        <div className="flex min-w-0 flex-1 flex-col gap-0.5 overflow-hidden">
          {isRenaming ? (
            <form
              className="flex min-w-0 items-center gap-1"
              onSubmit={onCommitRename}
              onClick={(event) => event.stopPropagation()}
            >
              <Input
                autoFocus
                aria-label={`Rename ${card.name}`}
                value={renameValue}
                onChange={(event) => onRenameValueChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault()
                    onCancelRename()
                  }
                  event.stopPropagation()
                }}
                className="h-7 min-w-0 flex-1 rounded-md px-2 text-xs"
              />
              <button
                type="submit"
                aria-label={`Save name for ${card.name}`}
                className="flex size-6 shrink-0 items-center justify-center rounded-md text-emerald-600 transition-colors hover:bg-emerald-500/10 dark:text-emerald-400"
              >
                <CheckIcon className="size-4" weight="bold" />
              </button>
              <button
                type="button"
                aria-label={`Cancel renaming ${card.name}`}
                onClick={onCancelRename}
                className="flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <XIcon className="size-4" />
              </button>
            </form>
          ) : (
            <>
              <div className="flex items-center gap-1 overflow-hidden">
                <span className={cn(
                  "truncate text-[13px] font-medium leading-tight text-foreground",
                  card.isDisabled && "text-muted-foreground line-through",
                )}>
                  {card.name}
                </span>
                {card.isDisabled && (
                  <span className="shrink-0 text-[10px] font-medium uppercase tracking-wide text-muted-foreground/75">
                    Disabled
                  </span>
                )}
              </div>
              <p className="truncate text-[11px] leading-tight text-muted-foreground/85">
                {formatBlockTypeLabel(card.typeLabel)}
                <span className="px-0.5 text-muted-foreground/55">·</span>
                {card.description}
              </p>
            </>
          )}
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={`Actions for ${card.name}`}
            onClick={(event) => event.stopPropagation()}
            className="flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground/60 transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
          >
            <DotsThreeIcon className="size-4" weight="bold" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-40">
            <DropdownMenuItem
              disabled={card.index === 0 || isMutationLocked}
              onClick={() => onMoveBlock("up")}
              className="gap-2 text-xs"
            >
              <CaretUpIcon className="size-3.5" />
              Move up
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={card.index === cardCount - 1 || isMutationLocked}
              onClick={() => onMoveBlock("down")}
              className="gap-2 text-xs"
            >
              <CaretDownIcon className="size-3.5" />
              Move down
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={isMutationLocked}
              onClick={onRenameBlock}
              className="gap-2 text-xs"
            >
              <PencilSimpleIcon className="size-3.5" />
              Rename block
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={isMutationLocked}
              onClick={onToggleDisabled}
              className="gap-2 text-xs"
            >
              {card.isDisabled ? <EyeIcon className="size-3.5" /> : <EyeSlashIcon className="size-3.5" />}
              {card.isDisabled ? "Enable block" : "Disable block"}
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={isMutationLocked}
              variant="destructive"
              onClick={onDeleteBlock}
              className="gap-2 text-xs"
            >
              <TrashIcon className="size-3.5" />
              Delete block
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {showDropAfter && (
        <div
          data-testid="drop-indicator-after"
          className="absolute -bottom-1 left-0 right-0 z-10 h-0.5 rounded-full bg-primary shadow-xs"
        />
      )}
    </div>
  )
}
