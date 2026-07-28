import { describe, it, expect } from "vitest"
import { extractHeadings, getBlogPost, blogPosts } from "./blog-content"

describe("extractHeadings", () => {
  it("extracts headings from markdown blocks", () => {
    const blocks = [
      { type: "md" as const, content: "## Introduction\nSome text\n### Details\nMore" },
      { type: "md" as const, content: "# Ignored\n## Main\nContent" },
    ]
    const headings = extractHeadings(blocks)
    expect(headings).toHaveLength(3)
    expect(headings[0]).toEqual({ level: 2, title: "Introduction", href: "introduction" })
    expect(headings[1]).toEqual({ level: 3, title: "Details", href: "details" })
    expect(headings[2]).toEqual({ level: 2, title: "Main", href: "main" })
  })

  it("ignores h1 headings", () => {
    const blocks = [
      { type: "md" as const, content: "# Title\n## Section\nContent" },
    ]
    const headings = extractHeadings(blocks)
    expect(headings).toHaveLength(1)
    expect(headings[0].level).toBe(2)
  })

  it("sanitizes hrefs", () => {
    const blocks = [
      { type: "md" as const, content: "## Hello World!\n### Foo & Bar" },
    ]
    const headings = extractHeadings(blocks)
    expect(headings[0].href).toBe("hello-world")
    expect(headings[1].href).toBe("foo-bar")
  })

  it("returns empty array for no headings", () => {
    const blocks = [
      { type: "md" as const, content: "Plain text without headings" },
    ]
    expect(extractHeadings(blocks)).toEqual([])
  })

  it("returns empty array for non-md blocks", () => {
    const blocks = [
      { type: "component" as const, component: () => null },
    ]
    expect(extractHeadings(blocks)).toEqual([])
  })

  it("returns empty array for empty blocks", () => {
    expect(extractHeadings([])).toEqual([])
  })

  it("handles headings with special characters", () => {
    const blocks = [
      { type: "md" as const, content: "## Why Typst?\n### CLS, FCP, INP metrics" },
    ]
    const headings = extractHeadings(blocks)
    expect(headings[0]).toEqual({ level: 2, title: "Why Typst?", href: "why-typst" })
    expect(headings[1]).toEqual({ level: 3, title: "CLS, FCP, INP metrics", href: "cls-fcp-inp-metrics" })
  })

  it("trims surrounding dashes from href", () => {
    const blocks = [
      { type: "md" as const, content: "## -leading dash\n### trailing dash- " },
    ]
    const headings = extractHeadings(blocks)
    expect(headings[0].href).toBe("leading-dash")
    expect(headings[1].href).toBe("trailing-dash")
  })
})

describe("getBlogPost", () => {
  it("returns post by slug", () => {
    const post = getBlogPost("underleaf-how-it-works")
    expect(post).toBeDefined()
    expect(post?.slug).toBe("underleaf-how-it-works")
    expect(post?.title).toBeTruthy()
    expect(post?.blocks.length).toBeGreaterThan(0)
  })

  it("returns undefined for unknown slug", () => {
    expect(getBlogPost("non-existent")).toBeUndefined()
  })

  it("post has required fields", () => {
    const post = getBlogPost("underleaf-how-it-works")
    expect(post?.date).toBeTruthy()
    expect(post?.excerpt).toBeTruthy()
  })
})

describe("blogPosts", () => {
  it("has at least one blog post", () => {
    expect(blogPosts.length).toBeGreaterThan(0)
  })

  it("all posts have valid slugs", () => {
    for (const post of blogPosts) {
      expect(post.slug).toBeTruthy()
      expect(post.slug).not.toContain(" ")
    }
  })

  it("all posts have at least one block", () => {
    for (const post of blogPosts) {
      expect(post.blocks.length).toBeGreaterThan(0)
    }
  })
})
