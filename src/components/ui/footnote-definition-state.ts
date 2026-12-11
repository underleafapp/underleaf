export type DefinitionState = {
  duplicateReplacementIdentifier?: string;
  isDuplicateDefinition: boolean;
  path?: unknown;
  referenceItems: { index: number; label: unknown }[];
};

/**
 * The selector builds a new object on every change, so with `===` every footnote definition rendered on
 * every keystroke anywhere in the document. Compare by value instead.
 */
export function sameDefinitionState(a: DefinitionState | undefined, b: DefinitionState | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.isDuplicateDefinition === b.isDuplicateDefinition &&
    a.duplicateReplacementIdentifier === b.duplicateReplacementIdentifier &&
    JSON.stringify(a.path) === JSON.stringify(b.path) &&
    JSON.stringify(a.referenceItems) === JSON.stringify(b.referenceItems)
  );
}
