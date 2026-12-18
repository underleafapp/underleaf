/** Sizes and lifetimes shared by the server, the page and (as constants) the Rust client. */

/** The largest document a share may hold, as JSON, pictures included (they travel as data URLs). */
export const MAX_SHARE_BYTES = 25 * 1024 * 1024
export const MAX_TITLE_LENGTH = 300
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000
/** Sign-in tokens for the app and the command line last a year, and are renewed on use. */
export const APP_TOKEN_TTL_MS = 365 * 24 * 60 * 60 * 1000
export const AUTH_STATE_TTL_MS = 10 * 60 * 1000
export const MAX_SHARES_PER_USER = 1000
/** Share ids: 16 letters and digits (95 bits), never guessed. */
export const SHARE_ID_RE = /^[A-Za-z0-9]{16}$/
