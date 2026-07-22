# AGENTS.md — Project Conventions for AI Coding Assistants

## Project Overview

**Underleaf** is an AI-powered document editor that turns assignments into beautiful PDFs. Users compose documents as a sequence of **blocks** (cover page, sections, code blocks, images, math, charts, etc.), arrange them with drag-and-drop on a visual canvas, and compile to PDF in-browser via Typst (WASM).

| Property | Value |
|---|---|
| URL | https://underleaf.xyz |
| Package manager | bun (v1.2.2) |
| Language | TypeScript (strict mode) |
| Build tool | Vite 6 |
| Framework | React 19 |

---

## Commands

| Command | Description |
|---|---|---|
| `bun run dev` | Full dev: concurrently runs Vite frontend + Wrangler Pages Functions |
| `bun run dev:frontend` | Vite dev server only |
| `bun run dev:api` | Wrangler Pages dev server only (Cloudflare Functions) |
| `bun run build` | `tsc -b && vite build` |
| `bun run preview` | `vite preview` |
| `bun run typecheck` | `tsc --noEmit` |
| `bun run test` | Run Vitest in watch mode (interactive) |
| `bun run test:run` | Run Vitest once (CI-friendly) |
| `bun run test:coverage` | Run Vitest with V8 coverage report |

> Note: `dev` deletes the `dist/` directory first.

---

## Architecture

### Frontend (SPA)

- **Routing**: TanStack React Router v1 (file-based, auto code-splitting via `TanStackRouterVite` plugin)
  - Routes are in `src/routes/`:
    - `__root.tsx` — Root layout (ErrorBoundary, Outlet, Toaster, OfflineBanner)
    - `index.tsx` — Landing page (hero, canvas demo, recent drafts)
    - `new.tsx` — Main editor (three-column layout: blocks sidebar \| editor \| PDF preview + agent chat)
  - Route tree is auto-generated to `src/routeTree.gen.ts`
- **State management**:
  - Server/cache state: TanStack React Query v5 (`QueryClient` in `main.tsx`)
  - Local draft state: `useDraft` hook (`src/lib/use-draft.ts`) — manages blocks, undo/redo (max 50 steps), auto-save, version snapshots
  - Theme: React context (`ThemeProvider` in `src/lib/theme-provider.tsx`)
- **API layer**: Cloudflare Pages Functions (in `functions/api/`)
  - `POST /api/agent` — AI agent with SSE streaming
  - `GET /api/sessions` — List chat sessions
  - `GET /api/sessions/[id]` — Load chat session
- **Draft persistence**: IndexedDB via custom `draft-storage.ts` (three stores: `drafts`, `images`, `versions`)
- **PDF compilation**: In-browser Typst WASM compiler (`@myriaddreamin/typst-ts-web-compiler`)
  - Init happens lazily (idle callback + first interaction)
  - 30-second timeout on compilation
- **Dev proxy**: Vite proxies `/api` -> `localhost:8788` (Wrangler)

### Backend (Cloudflare Pages Functions)

- Cloudflare Pages Functions runtime
- KV namespace `AGENT_SESSIONS` for storing chat sessions
- AI SDK (Vercel) with OpenAI (Groq) and optional Google Gemini provider
- Rate limiting via `AI_RATE_LIMITER`
- Session-based AI agent with tool calling (setBlocks, addBlock, updateBlock, removeBlock, reorderBlocks, setTitle, setPdfOption, selectTemplate, askUser)

---

## UI Conventions

### Styling

- **Tailwind CSS v4** — `@import "tailwindcss"` in `src/index.css`
- **shadcn/ui** (base-nova style) — `@import "shadcn/tailwind.css"` with CSS variables in OKLCH
- **tw-animate-css** — for animation utilities
- **tailwindcss-animate** — additional animation classes
- **@tailwindcss/typography** — `prose` classes for rendered markdown
- **class-variance-authority** + `clsx` + `tailwind-merge` (via `cn()` helper in `src/lib/utils.ts`)
- Dark mode via `.dark` class on `<html>` (toggled by `ThemeProvider`)

### Fonts

- **Body**: Geist Variable (`@fontsource-variable/geist`) — `font-sans`
- **Display/Pixel**: Geist Pixel Circle (local WOFF2 at `/fonts/GeistPixel-Circle.woff2`) — `font-pixel`

### Component Library

- **Base UI React** (`@base-ui/react`) — primitives for Button, Select, etc.
- **shadcn/ui** components in `src/components/ui/`:
  - avatar, badge, bubble, button, calendar, card, dialog, dropdown-menu, field, input, label, marker, message, message-scroller, popover, select, separator, sheet, skeleton, slider, sonner, tabs, textarea, tooltip
- **lucide-react** — all icons (no other icon library)
- **sonner** — toast notifications

### Example component patterns

```tsx
// Styling: cn() for merging classes
<div className={cn("base-class", condition && "conditional", variable === "x" && "another")}>

// Button variants: variant="default" | "outline" | "secondary" | "ghost" | "destructive" | "link"
// Button sizes: size="default" | "xs" | "sm" | "lg" | "icon" | "icon-xs" | "icon-sm" | "icon-lg"
<Button variant="outline" size="sm">Click</Button>

// Inline-start/end icons on buttons use data-icon attribute
<Button>
  <Plus data-icon="inline-start" />
  Label
  <ArrowRight data-icon="inline-end" />
</Button>

// Tooltips
<Tooltip>
  <TooltipTrigger render={<Button variant="ghost" size="icon-sm" />}>
    <Icon className="size-4" />
  </TooltipTrigger>
  <TooltipContent side="bottom">Tooltip text</TooltipContent>
</Tooltip>
```

---

## Key Dependencies

| Category | Packages |
|---|---|
| UI framework | react, react-dom (19) |
| Routing | @tanstack/react-router v1, @tanstack/router-plugin |
| State/cache | @tanstack/react-query v5 |
| Styling | tailwindcss v4, @tailwindcss/vite, @tailwindcss/typography, tw-animate-css, tailwindcss-animate |
| Components | @base-ui/react, shadcn (via @shadcn/react and components.json) |
| Icons | lucide-react |
| Drag & drop | @dnd-kit/core, @dnd-kit/sortable, @dnd-kit/utilities |
| Rich text | @tiptap/react, @tiptap/starter-kit + extensions (code-block-lowlight, image, link, placeholder, text-align, underline) |
| PDF compile | @myriaddreamin/typst-ts-web-compiler, @myriaddreamin/typst.ts |
| AI SDK | ai (Vercel), @ai-sdk/openai, @ai-sdk/google |
| Charts | chart.js, react-chartjs-2 |
| Markdown | react-markdown, remark-gfm, marked, turndown |
| Validation | zod v4 |
| Dates | date-fns |
| Animation | motion (Framer Motion) |
| PDF viewing | react-pdf |
| Dev tools | Vite, TypeScript, concurrently, postcss, autoprefixer |

---

## Project Structure

```
src/
├── main.tsx                        # Entry: QueryClient + ThemeProvider + RouterProvider
├── index.css                       # Tailwind imports, CSS variables, fonts
├── routeTree.gen.ts                # Auto-generated route tree
├── routes/
│   ├── __root.tsx                  # Root layout (error boundary, toaster, offline banner)
│   ├── index.tsx                   # Landing page
│   └── new.tsx                     # Main editor page
├── components/
│   ├── ui/                         # 24 shadcn/ui components
│   ├── agent-chat.tsx              # AI assistant chat panel (SSE streaming)
│   ├── block-editor.tsx            # Block type-specific editor forms
│   ├── chat-input.tsx              # Chat text input
│   ├── chat-message.tsx            # Chat bubble (user/assistant)
│   ├── chat-question.tsx           # Agent question prompt
│   ├── error-boundary.tsx          # React error boundary
│   ├── mode-toggle.tsx             # Theme toggle (light/dark/system)
│   ├── offline-banner.tsx          # Offline connectivity banner
│   ├── pdf-fallback-viewer.tsx     # Mobile PDF viewer fallback
│   ├── pdf-preview.tsx             # PDF preview panel
│   ├── rich-text-editor.tsx        # TipTap rich text editor
│   ├── shimmering-text.tsx         # Animated shimmer text component
│   ├── sortable-block.tsx          # Draggable block in sidebar list
│   └── source-view.tsx             # Typst source code viewer
├── lib/
│   ├── api.ts                      # Compile pipeline (render template -> compile)
│   ├── draft-storage.ts            # IndexedDB persistence for drafts
│   ├── theme-provider.tsx          # Theme context (light/dark/system)
│   ├── typst.ts                    # WASM Typst compiler wrapper
│   ├── use-compile.ts              # React Query mutation for compilation
│   ├── use-draft.ts                # Core draft state hook (undo/redo, auto-save)
│   ├── utils.ts                    # cn() helper
│   ├── validation.ts               # Zod schemas + validation functions
│   ├── template-storage.ts         # IndexedDB for custom templates
│   └── templates/
│       ├── escape-typst.ts         # Shared Typst escaping utilities
│       ├── render.ts               # Blocks -> Typst source generator
│       ├── markdown.ts             # Markdown -> Typst conversion
│       ├── cover-styles.ts         # Cover page Typst rendering
│       └── block-variants.ts       # Section/code/table variant rendering
└── types/
    ├── block.ts                    # Block type definitions (14 block types)
    └── template.ts                 # Template type definitions
```

---

## Block Types

14 block types are available (defined in `src/types/block.ts`):

| Type | Data fields |
|---|---|
| `cover` | title, author, subject, date, college, registrationNumber, lines[], variant |
| `section` | heading, content, variant |
| `code` | language, code, variant |
| `image` | file (File \| null), preview, caption, width |
| `problem` | number, question, solution |
| `table` | caption, headers[], rows[][], showHeader, variant |
| `toc` | title (Table of Contents) |
| `appendix` | title, content |
| `hr` | (no data — horizontal rule) |
| `pagebreak` | (no data — page break) |
| `math` | equation, isBlock, caption |
| `barchart` | title, labels[], datasets[], caption, chartImage, showValues, barBorderRadius |
| `callout` | content, variant (info/warning/tip/danger/note) |
| `blockquote` | quote, citation, variant (bordered/minimal) |
| `definition` | term, definition, variant (inline/card) |

---

## Important Conventions

### Code Style

- `cn()` from `src/lib/utils.ts` is the universal class merge utility — always use it for conditional classes.
- Path alias `@/` maps to `./src/` (configured in `tsconfig.json` and `vite.config.ts`).
- Icons from `lucide-react` use `className="size-4"` (Tailwind v4 size utility, equivalent to `w-4 h-4`).
- Use `crypto.randomUUID()` for generating unique IDs (no `uuid` package).
- `zod` v4 for all validation schemas.
- No barrel exports (no `index.ts` re-exports) — import directly from file paths.

### Draft System

- Drafts auto-save to IndexedDB with a 1-second debounce.
- Version snapshots are created every 30 seconds (max 50 per draft).
- Undo/redo stack holds up to 50 states, cleared on draft switch.
- `Ctrl+S` saves, `Ctrl+Z` / `Ctrl+Shift+Z` (or `Ctrl+Y`) undo/redo.
- `Ctrl+N` creates a new draft, `Ctrl+Enter` compiles the PDF.
- Draft metadata is pruned to 20 most recent.

### Block Panel

The left sidebar renders the block list with several visual features defined in `src/components/sortable-block.tsx`:

- **Rich preview thumbnails** — image blocks show a small thumbnail, code blocks show the first line in monospace, callout blocks show a colored variant dot, chart blocks show mini bar segments. Controlled by `showRichPreview` prop on `BlockCardContent`.
- **Section dividers** — blocks are separated into categories (`Structure`, `Content`, `Academic`, `Utility`) via `blockCategory` / `categoryLabels` maps. Dividers appear between categories in `renderBlockList()`.
- **Drop indicator** — during drag, `isOver` from `@dnd-kit/sortable` adds a `border-t-2` line on the hovered insertion point.
- **Status indicators** — a red dot appears if a block has validation errors (from `validateBlocks()`), and an amber dot if modified since last compile (tracked via `lastCompiledBlockHashesRef`).
- **Drag overlay** — rendered by `DragOverlayContent` in `new.tsx`, includes rich previews.

### Theme

- Theme is persisted to `localStorage` key `"theme"` (default: `"system"`).
- Dark mode is triggered by the `.dark` class on `document.documentElement`.
- CSS variables use OKLCH color space.

### AI Assistant

- Chat sessions are stored in Cloudflare KV (`AGENT_SESSIONS`).
- The agent streams responses via SSE (`data: ...` JSON events).
- Tool calls are displayed as Markers in the chat.
- The agent can modify blocks, title, PDF options, and select templates.
- On "complete", it sends final state updates.

### PDF Compilation

- Typst source is generated by `src/lib/templates/render.ts` using a template-based approach.
- Images are embedded as shadow files in the WASM compiler.
- Compilation is done entirely in-browser (no server-side rendering).
- The compiler is warmed on page load via `requestIdleCallback`.

### Cloudflare Pages Functions

- Functions live in `functions/api/` directory.
- Key bindings: `AGENT_SESSIONS` (KV), `GROQ_API_KEY` (secret), `GEMINI_API_KEY` (secret).
- `wrangler.toml` configures build output dir and KV namespaces.
- `.dev.vars` contains local dev secrets (not committed).
