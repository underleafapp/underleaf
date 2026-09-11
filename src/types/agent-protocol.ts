/**
 * Compatibility import surface for existing agent callers.
 *
 * The canonical protocol contract lives under `src/contracts/agent` and is
 * runtime-neutral. New client/Worker code should import that path directly.
 */
export * from '../contracts/agent/protocol';
