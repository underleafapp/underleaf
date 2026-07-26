# Replace Signin → Waitlist (Merge Dialogs)

## 1. Merge `waitlist-dialog.tsx`

Write new content to `src/components/waitlist-dialog.tsx` — merged from `sign-in-dialog.tsx`:

- Accept `feature` (string), `source` (optional string), `open`, `onOpenChange`
- Show lock icon + "Underleaf is invite only" title
- Show benefits checklist (from SignInDialog: Open AI, dedicated server, unlimited saves, chat sessions)
- After joining: "You're on the waitlist!" + "Sign in with invite code" + "Got it"
- Before joining: email input + "Join Waitlist" button + "Sign in with invite code" + "Already have access? Sign in"
- Call `Analytics.waitlistClicked(source)` on join and invite-code click
- Remove `DialogFooter`, `DialogClose` imports (not used)

## 2. Update analytics

**`src/lib/analytics.ts`:**
- Rename `signInClicked(location)` → `waitlistClicked(location)` at L171-172
- Change event name from `"sign_in_clicked"` → `"waitlist_clicked"`

**`src/lib/analytics.test.ts`:**
- Update test at L247-249 from `signInClicked` → `waitlistClicked`
- Change expected event string from `"sign_in_clicked"` → `"waitlist_clicked"`

## 3. Update `agent-chat.tsx`

- L47: Remove `import { SignInDialog } from "@/components/sign-in-dialog"` (WaitlistDialog already imported at L48)
- L348-349: Remove `signInDialogOpen` state and `signInFeature` state
- L355: Keep `showWaitlistDialog` state, change type to `string | null` (holds feature name or null)
- L693: Change `setShowWaitlistDialog(true)` → `setShowWaitlistDialog("AI Assistant")`
- L1711-1713: Change `setSignInFeature("OpenAI models"); setSignInDialogOpen(true)` → `setShowWaitlistDialog("OpenAI models")`
- L1723-1725: Change `setSignInFeature("OpenAI models"); setSignInDialogOpen(true)` → `setShowWaitlistDialog("OpenAI models")`
- L1775-1780: Remove `<SignInDialog>` element
- L1781-1785: Update `<WaitlistDialog>` to use new props: `feature={showWaitlistDialog || "AI Assistant"}` and `source="agent_chat"`

## 4. Update `agent-chat.test.tsx`

- L103-105: Change mock from `SignInDialog` → `WaitlistDialog`
  ```tsx
  vi.mock("@/components/waitlist-dialog", () => ({
    WaitlistDialog: () => null,
  }))
  ```

## 5. Update `app-sidebar.tsx`

- L2: Replace `SignInIcon` import with `UserPlusIcon` (or similar from phosphor)
- L194-195: Change button:
  - Icon: `UserPlusIcon` (or keep `SignInIcon` but change semantic)
  - Text: "Sign in" → "Get access"
  - href: `/api/auth/google` → `/waitlist`
- L182-183: Keep "Sign out" as-is (uses `SignInIcon` rotated, but that's fine)

## 6. Update `editor-menubar.tsx`

- L18: No change needed to imports if SignInIcon not used elsewhere (just the icon name)
- L290-294: Change button tooltip "Sign in" → "Get access", href stays `/api/auth/google` or change to `/waitlist`
- Keep `SignInIcon` on the button or replace with user-related icon

## 7. Update `index.tsx` (landing page)

- L10: Replace `SignInIcon` import with user/waitlist icon
- L921-922: Change button text "Sign in" → "Join waitlist", href → `/waitlist`

## 8. Update `new.tsx`

- L23: Replace `SignInIcon` import (may still be needed for other uses — check)
- L132-141: Mobile "Sign In" button — change text to "Get access", href → `/waitlist`
- L3116-3127: Draft-limit dialog — change "Sign in for free to save more documents" → "Join the waitlist...", change button text "Sign in with Google" → "Join the waitlist", href → `/waitlist`, update supporting text

## 9. Update `rate-limit-dialog.tsx`

- L2: Replace `SignInIcon` import with waitlist icon
- L65-69: For `anonymous` plan, change:
  - `ctaLabel`: "Log in" → "Join the waitlist"
  - `ctaIcon`: `SignInIcon` → waitlist-appropriate icon
  - `handleCta` at L112-113: redirect → `/waitlist` instead of `/api/auth/google`

## 10. Delete old files

- `src/components/sign-in-dialog.tsx`
- `src/components/sign-in-dialog.test.tsx`

## 11. Verify

- Run `bun run typecheck`
- Run `bun run test:run`
