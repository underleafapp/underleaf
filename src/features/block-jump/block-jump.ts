import { scrollBehavior } from "@/lib/motion"
const FLASH_CLASS = 'ul-block-flash';
const FLASH_MS = 1600;

/** The block id a citation link points at (`#block-b12`), if it is one. */
export function citedBlockId(href: string | undefined): string | undefined {
  const match = /^#block-(.+)$/.exec(href ?? '');
  if (!match) return undefined;
  try {
    return decodeURIComponent(match[1]!);
  } catch {
    return undefined;
  }
}

/** Whether a block with this id is in the document, at any depth. */
export function hasBlock(children: readonly unknown[], id: string): boolean {
  return children.some((node) => {
    const element = node as { id?: unknown; children?: unknown[] };
    if (!element || typeof element !== 'object') return false;
    return element.id === id || (Array.isArray(element.children) && hasBlock(element.children, id));
  });
}

/** Scrolls to the block and gives it a short highlight. False when it is not on the page. */
export function jumpToBlock(id: string, root: ParentNode = document): boolean {
  const block = Array.from(root.querySelectorAll<HTMLElement>('[data-block-id]')).find((node) => node.dataset.blockId === id);
  if (!block) return false;
  block.scrollIntoView({ block: 'center', behavior: scrollBehavior() });
  block.classList.remove(FLASH_CLASS);
  void block.offsetWidth; // restart the animation when the same block is cited twice
  block.classList.add(FLASH_CLASS);
  window.setTimeout(() => block.classList.remove(FLASH_CLASS), FLASH_MS);
  return true;
}
