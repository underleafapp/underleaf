/**
 * Compatibility path for the canonical runtime-neutral V2 schema.
 *
 * The schema is owned by document-core so browser, server, and Node consumers
 * all validate the same native document contract.
 */
export * from "@underleaf/document-core/schema"
