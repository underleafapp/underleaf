import { describe, it, expect } from "vitest"
import {
  buildFolderTree,
  getFolderBreadcrumbs,
  getFolderDescendantIds,
  type Folder,
} from "./folder"

describe("Folder Tree Utilities", () => {
  const sampleFolders: Folder[] = [
    { id: "root-1", name: "Work", parentId: null, color: "blue", icon: null, createdAt: 1, updatedAt: 1 },
    { id: "sub-1-1", name: "Projects", parentId: "root-1", color: "purple", icon: null, createdAt: 2, updatedAt: 2 },
    { id: "sub-1-1-1", name: "Underleaf", parentId: "sub-1-1", color: "emerald", icon: null, createdAt: 3, updatedAt: 3 },
    { id: "root-2", name: "Personal", parentId: null, color: "rose", icon: null, createdAt: 4, updatedAt: 4 },
  ]

  it("buildFolderTree builds nested tree with correct depth and sorting", () => {
    const tree = buildFolderTree(sampleFolders)
    expect(tree).toHaveLength(2)

    // Alphabetical order: Personal (P), Work (W)
    expect(tree[0].id).toBe("root-2")
    expect(tree[0].depth).toBe(0)
    expect(tree[0].children).toHaveLength(0)

    expect(tree[1].id).toBe("root-1")
    expect(tree[1].depth).toBe(0)
    expect(tree[1].children).toHaveLength(1)

    const projects = tree[1].children[0]
    expect(projects.id).toBe("sub-1-1")
    expect(projects.depth).toBe(1)
    expect(projects.children).toHaveLength(1)

    const underleaf = projects.children[0]
    expect(underleaf.id).toBe("sub-1-1-1")
    expect(underleaf.depth).toBe(2)
    expect(underleaf.children).toHaveLength(0)
  })

  it("getFolderBreadcrumbs returns full path from root to target", () => {
    const crumbs = getFolderBreadcrumbs(sampleFolders, "sub-1-1-1")
    expect(crumbs).toHaveLength(3)
    expect(crumbs[0]).toEqual({ id: "root-1", name: "Work", color: "blue" })
    expect(crumbs[1]).toEqual({ id: "sub-1-1", name: "Projects", color: "purple" })
    expect(crumbs[2]).toEqual({ id: "sub-1-1-1", name: "Underleaf", color: "emerald" })
  })

  it("getFolderBreadcrumbs returns empty array for null target", () => {
    expect(getFolderBreadcrumbs(sampleFolders, null)).toEqual([])
  })

  it("getFolderDescendantIds returns all nested subfolder IDs", () => {
    const descendants = getFolderDescendantIds(sampleFolders, "root-1")
    expect(descendants.has("sub-1-1")).toBe(true)
    expect(descendants.has("sub-1-1-1")).toBe(true)
    expect(descendants.has("root-2")).toBe(false)
    expect(descendants.size).toBe(2)
  })

  it("buildFolderTree safely terminates without stack overflow on cyclic structures", () => {
    const cyclicFolders: Folder[] = [
      { id: "cycle-1", name: "A", parentId: "cycle-2", color: "blue", icon: null, createdAt: 1, updatedAt: 1 },
      { id: "cycle-2", name: "B", parentId: "cycle-1", color: "blue", icon: null, createdAt: 1, updatedAt: 1 },
    ]
    expect(() => buildFolderTree(cyclicFolders)).not.toThrow()
    const tree = buildFolderTree(cyclicFolders)
    expect(Array.isArray(tree)).toBe(true)
  })
})
