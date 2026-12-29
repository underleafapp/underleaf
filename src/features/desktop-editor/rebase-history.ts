import { Operation, Path, Point, type BaseOperation, type BaseRange } from "slate"

/**
 * A change another program made to the file (an agent, git, the command line) is not the person's to undo with
 * Ctrl+Z: Undo steps back through their own edits, as in a shared document, and an agent's turn has its own Undo.
 * So the outside change is applied without an undo step, and the person's undo steps are moved past it here.
 *
 * Each step's inverse and the outside operations both start from the state the step left, so they are transformed
 * against each other (paths only: the outside change adds, removes and replaces whole blocks). Where a step touches a
 * block the outside change replaced, it can't be undone faithfully any more, and that step and every older one are
 * dropped rather than undone into the wrong text.
 */

type Batch = { operations: BaseOperation[]; selectionBefore: BaseRange | null }
type History = { undos: Batch[]; redos: Batch[] }

function pathsOf(op: BaseOperation): Path[] {
  if (op.type === "set_selection") return []
  if (op.type === "move_node") return [op.path, op.newPath]
  return [op.path]
}

/** `op`'s paths after `by` (both made from the same state), or null when they no longer name the same nodes. */
function transform(op: BaseOperation, by: BaseOperation): BaseOperation | null {
  if (op.type === "set_selection") return op
  if (by.type === "set_selection") return op
  // A move's paths are too easy to misplace; two changes at one place have no right order.
  if (op.type === "move_node" || by.type === "move_node") return null
  if (pathsOf(op).some((path) => pathsOf(by).some((other) => Path.equals(path, other)))) return null
  const path = Path.transform(op.path, by)
  if (!path) return null
  if (op.type === "merge_node") {
    // A merge also names the node before it, which takes in its content.
    if (!Path.hasPrevious(op.path)) return null
    const previous = Path.transform(Path.previous(op.path), by)
    if (!previous || !Path.hasPrevious(path) || !Path.equals(previous, Path.previous(path))) return null
  }
  return { ...op, path } as BaseOperation
}

/** Transforms two runs of operations made from the same state past each other. */
export function transformRuns(left: BaseOperation[], right: BaseOperation[]): [BaseOperation[], BaseOperation[]] | null {
  let rest = right
  const moved: BaseOperation[] = []
  for (const op of left) {
    let current = op
    const next: BaseOperation[] = []
    for (const other of rest) {
      const a = transform(current, other)
      const b = transform(other, current)
      if (!a || !b) return null
      current = a
      next.push(b)
    }
    moved.push(current)
    rest = next
  }
  return [moved, rest]
}

function transformRange(range: BaseRange | null, ops: BaseOperation[]): BaseRange | null {
  if (!range) return null
  let anchor: Point | null = range.anchor
  let focus: Point | null = range.focus
  for (const op of ops) {
    if (anchor) anchor = Point.transform(anchor, op)
    if (focus) focus = Point.transform(focus, op)
  }
  return anchor && focus ? { anchor, focus } : null
}

/** Moves the person's undo and redo steps past `outside`, operations already applied to the editor without an undo step. */
export function rebaseHistory(history: History | undefined, outside: BaseOperation[]): void {
  if (!history) return
  const outsideOps = outside.filter((op) => op.type !== "set_selection")
  if (outsideOps.length === 0) return
  let remote: BaseOperation[] = outsideOps
  for (let index = history.undos.length - 1; index >= 0; index -= 1) {
    const batch = history.undos[index]!
    const inverse = batch.operations.filter((op) => op.type !== "set_selection").map((op) => Operation.inverse(op)).reverse()
    const moved = transformRuns(inverse, remote)
    if (!moved) {
      history.undos.splice(0, index + 1)
      break
    }
    const [undo, before] = moved
    batch.operations = undo.map((op) => Operation.inverse(op)).reverse()
    batch.selectionBefore = transformRange(batch.selectionBefore, before)
    remote = before
  }
  let remoteRedo: BaseOperation[] = outsideOps
  for (let index = history.redos.length - 1; index >= 0; index -= 1) {
    const batch = history.redos[index]!
    const forward = batch.operations.filter((op) => op.type !== "set_selection")
    const moved = transformRuns(forward, remoteRedo)
    if (!moved) {
      history.redos.splice(0, index + 1)
      break
    }
    const [redo, after] = moved
    batch.operations = redo
    batch.selectionBefore = transformRange(batch.selectionBefore, remoteRedo)
    remoteRedo = after
  }
}
