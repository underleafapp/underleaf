/**
 * Compatibility import surface for editor callers.
 *
 * The canonical persistence contract is runtime-neutral and lives under
 * `src/contracts/document`. Keep this path while editor integrations migrate.
 */
export * from '../../contracts/document/schema';
