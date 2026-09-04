export type FolderColor = "blue" | "purple" | "amber" | "emerald" | "rose" | "gray"

export interface Folder {
  id: string
  name: string
  parentId: string | null
  color: string | null
  icon: string | null
  createdAt: number
  updatedAt: number
  docCount?: number
}

export interface FolderTreeItem extends Folder {
  children: FolderTreeItem[]
  depth: number
}

export interface CreateFolderInput {
  name: string
  parentId?: string | null
  color?: string | null
  icon?: string | null
}

export interface UpdateFolderInput {
  name?: string
  parentId?: string | null
  color?: string | null
  icon?: string | null
}

export interface BreadcrumbFolder {
  id: string
  name: string
  color: string | null
}

/**
 * Builds a hierarchical tree from a flat list of folders.
 */
export function buildFolderTree(folders: Folder[]): FolderTreeItem[] {
  const byParent = new Map<string | null, Folder[]>()

  for (const folder of folders) {
    const pId = folder.parentId ?? null
    const list = byParent.get(pId) ?? []
    list.push(folder)
    byParent.set(pId, list)
  }

  const visited = new Set<string>()

  function getChildren(parentId: string | null, depth: number): FolderTreeItem[] {
    const items = byParent.get(parentId) ?? []
    // Sort alphabetically by name
    items.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }))
    return items.flatMap((f) => {
      if (visited.has(f.id)) return []
      visited.add(f.id)
      return [{
        ...f,
        depth,
        children: getChildren(f.id, depth + 1),
      }]
    })
  }

  return getChildren(null, 0)
}

/**
 * Returns the breadcrumb trail from root to the specified folder.
 */
export function getFolderBreadcrumbs(folders: Folder[], targetFolderId: string | null): BreadcrumbFolder[] {
  if (!targetFolderId) return []
  const folderMap = new Map(folders.map((f) => [f.id, f]))
  const breadcrumbs: BreadcrumbFolder[] = []
  const visited = new Set<string>()

  let currentId: string | null = targetFolderId
  while (currentId && !visited.has(currentId)) {
    visited.add(currentId)
    const folder = folderMap.get(currentId)
    if (!folder) break
    breadcrumbs.unshift({
      id: folder.id,
      name: folder.name,
      color: folder.color,
    })
    currentId = folder.parentId
  }

  return breadcrumbs
}

/**
 * Returns all descendant IDs for a given folder (subfolders, sub-subfolders, etc.).
 */
export function getFolderDescendantIds(folders: Folder[], folderId: string): Set<string> {
  const byParent = new Map<string, string[]>()
  for (const f of folders) {
    if (f.parentId) {
      const list = byParent.get(f.parentId) ?? []
      list.push(f.id)
      byParent.set(f.parentId, list)
    }
  }

  const descendants = new Set<string>()
  const queue = [folderId]

  while (queue.length > 0) {
    const current = queue.shift()!
    const children = byParent.get(current) ?? []
    for (const childId of children) {
      if (!descendants.has(childId)) {
        descendants.add(childId)
        queue.push(childId)
      }
    }
  }

  return descendants
}
