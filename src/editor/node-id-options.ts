/**
 * How the editor gives blocks their persistent ids. A redone split takes back the id it had (`reuseId`) when
 * that id is free, so undo and redo never give blocks new ids that cross-references and agents would lose.
 */
export const NODE_ID_OPTIONS = {
  idCreator: () => crypto.randomUUID(),
  filterInline: true,
  filterText: true,
  initialValueIds: "if-needed" as const,
  reuseId: true,
}
