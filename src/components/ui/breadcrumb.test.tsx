import { describe, it, expect } from "vitest"
import { render, screen } from "@testing-library/react"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
  BreadcrumbEllipsis,
} from "./breadcrumb"

describe("Breadcrumb", () => {
  it("renders a standard breadcrumb hierarchy correctly", () => {
    render(
      <Breadcrumb className="custom-breadcrumb">
        <BreadcrumbList className="custom-list">
          <BreadcrumbItem className="custom-item">
            <BreadcrumbLink href="/">Home</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator className="custom-separator" />
          <BreadcrumbItem>
            <BreadcrumbLink render={<a href="/docs" />}>Docs</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage className="custom-page">Breadcrumb</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
    )

    const nav = screen.getByRole("navigation", { name: /breadcrumb/i })
    expect(nav).toBeInTheDocument()
    expect(nav).toHaveAttribute("data-slot", "breadcrumb")
    expect(nav).toHaveClass("custom-breadcrumb")

    const list = screen.getByRole("list")
    expect(list).toBeInTheDocument()
    expect(list).toHaveAttribute("data-slot", "breadcrumb-list")
    expect(list).toHaveClass("custom-list")

    const items = screen.getAllByRole("listitem")
    expect(items.length).toBe(3) // 2 content items + 1 separator with presentation role is not listitem, separator has role="presentation"
    expect(items[0]).toHaveAttribute("data-slot", "breadcrumb-item")
    expect(items[0]).toHaveClass("custom-item")

    const homeLink = screen.getByRole("link", { name: "Home" })
    expect(homeLink).toHaveAttribute("href", "/")
    expect(homeLink).toHaveAttribute("data-slot", "breadcrumb-link")

    const docsLink = screen.getByRole("link", { name: "Docs" })
    expect(docsLink).toHaveAttribute("href", "/docs")
    expect(docsLink).toHaveAttribute("data-slot", "breadcrumb-link")

    const currentPage = screen.getByText("Breadcrumb")
    expect(currentPage).toHaveAttribute("data-slot", "breadcrumb-page")
    expect(currentPage).toHaveAttribute("role", "link")
    expect(currentPage).toHaveAttribute("aria-disabled", "true")
    expect(currentPage).toHaveAttribute("aria-current", "page")
    expect(currentPage).toHaveClass("custom-page")
  })

  it("renders custom separator when provided", () => {
    render(
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink href="/">Home</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator data-testid="custom-sep">/</BreadcrumbSeparator>
          <BreadcrumbItem>
            <BreadcrumbPage>Current</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
    )

    const separator = screen.getByTestId("custom-sep")
    expect(separator).toHaveTextContent("/")
    expect(separator).toHaveAttribute("data-slot", "breadcrumb-separator")
    expect(separator).toHaveAttribute("role", "presentation")
    expect(separator).toHaveAttribute("aria-hidden", "true")
  })

  it("renders BreadcrumbEllipsis with accessible sr-only text", () => {
    render(
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbEllipsis data-testid="ellipsis" />
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
    )

    const ellipsis = screen.getByTestId("ellipsis")
    expect(ellipsis).toHaveAttribute("data-slot", "breadcrumb-ellipsis")
    expect(ellipsis).toHaveAttribute("role", "presentation")
    expect(ellipsis).toHaveAttribute("aria-hidden", "true")
    expect(screen.getByText("More")).toHaveClass("sr-only")
  })
})
