import { describe, it, expect } from "vitest"
import { render, screen } from "@testing-library/react"
import {
  Testimonial,
  TestimonialQuote,
  TestimonialAuthor,
  TestimonialAvatar,
  TestimonialAvatarImg,
  TestimonialAvatarRing,
  TestimonialAuthorName,
  TestimonialAuthorTagline,
  TestimonialVerifiedBadge,
} from "./testimonial"

describe("Testimonial", () => {
  it("renders with correct data attribute", () => {
    const { container } = render(<Testimonial />)
    expect(container.querySelector("[data-slot='testimonial']")).toBeInTheDocument()
  })
})

describe("TestimonialQuote", () => {
  it("renders quote text", () => {
    render(<TestimonialQuote>Great product!</TestimonialQuote>)
    expect(screen.getByText("Great product!")).toBeInTheDocument()
  })
})

describe("TestimonialAuthor", () => {
  it("renders with correct data attribute", () => {
    const { container } = render(<TestimonialAuthor />)
    expect(container.querySelector("[data-slot='testimonial-author']")).toBeInTheDocument()
  })
})

describe("TestimonialAvatar", () => {
  it("renders with correct data attribute", () => {
    const { container } = render(<TestimonialAvatar />)
    expect(container.querySelector("[data-slot='testimonial-avatar']")).toBeInTheDocument()
  })
})

describe("TestimonialAvatarImg", () => {
  it("renders image with src and alt", () => {
    render(<TestimonialAvatarImg src="/avatar.jpg" alt="User" />)
    const img = screen.getByAltText("User") as HTMLImageElement
    expect(img.src).toContain("/avatar.jpg")
  })
})

describe("TestimonialAvatarRing", () => {
  it("renders with correct data attribute", () => {
    const { container } = render(<TestimonialAvatarRing />)
    expect(container.querySelector("[data-slot='testimonial-avatar-ring']")).toBeInTheDocument()
  })
})

describe("TestimonialAuthorName", () => {
  it("renders author name", () => {
    render(<TestimonialAuthorName>John Doe</TestimonialAuthorName>)
    expect(screen.getByText("John Doe")).toBeInTheDocument()
  })
})

describe("TestimonialAuthorTagline", () => {
  it("renders tagline", () => {
    render(<TestimonialAuthorTagline>CEO, Company</TestimonialAuthorTagline>)
    expect(screen.getByText("CEO, Company")).toBeInTheDocument()
  })
})

describe("TestimonialVerifiedBadge", () => {
  it("renders with correct data attribute", () => {
    const { container } = render(<TestimonialVerifiedBadge />)
    expect(container.querySelector("[data-slot='testimonial-verified-badge']")).toBeInTheDocument()
  })
})

describe("Testimonial composition", () => {
  it("renders a complete testimonial card", () => {
    render(
      <Testimonial>
        <TestimonialQuote>Amazing!</TestimonialQuote>
        <TestimonialAuthor>
          <TestimonialAvatar>
            <TestimonialAvatarImg src="/pic.jpg" alt="A" />
            <TestimonialAvatarRing />
          </TestimonialAvatar>
          <TestimonialAuthorName>Jane</TestimonialAuthorName>
          <TestimonialAuthorTagline>Engineer</TestimonialAuthorTagline>
        </TestimonialAuthor>
      </Testimonial>,
    )
    expect(screen.getByText("Amazing!")).toBeInTheDocument()
    expect(screen.getByText("Jane")).toBeInTheDocument()
    expect(screen.getByText("Engineer")).toBeInTheDocument()
  })
})
