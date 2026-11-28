export interface ProposalState<T> {
  status: "idle" | "proposed"
  proposal: T | null
}

export type ProposalAction<T> =
  | { type: "propose"; proposal: T }
  | { type: "clear" }

export function createProposalState<T>(): ProposalState<T> {
  return { status: "idle", proposal: null }
}

export function proposalReducer<T>(_state: ProposalState<T>, action: ProposalAction<T>): ProposalState<T> {
  switch (action.type) {
    case "propose":
      return { status: "proposed", proposal: action.proposal }
    case "clear":
      return createProposalState()
  }
}

export function proposalIsPending<T>(state: ProposalState<T>): state is ProposalState<T> & { status: "proposed"; proposal: T } {
  return state.status === "proposed" && state.proposal !== null
}
