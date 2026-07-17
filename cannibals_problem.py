class State:
    """Represents a state in the Missionaries and Cannibals problem."""

    def __init__(self, missionaries_left: int, cannibals_left: int, boat_on_left: bool):
        self.m_left = missionaries_left
        self.c_left = cannibals_left
        self.boat_on_left = boat_on_left

        # The rest of the missionaries and cannibals are on the right bank
        self.m_right = 3 - self.m_left
        self.c_right = 3 - self.c_left

    def is_valid(self) -> bool:
        """Checks if the state is valid under the problem constraints.

        Constraints:
        - Missionaries must not be outnumbered by cannibals on either bank (if missionaries > 0).
        - Count of characters must be between 0 and 3.
        """
        # Out of bounds check
        if not (0 <= self.m_left <= 3 and 0 <= self.c_left <= 3):
            return False
        if not (0 <= self.m_right <= 3 and 0 <= self.c_right <= 3):
            return False

        # Missionaries outnumbered on left bank
        if self.m_left > 0 and self.m_left < self.c_left:
            return False

        # Missionaries outnumbered on right bank
        if self.m_right > 0 and self.m_right < self.c_right:
            return False

        return True

    def is_goal(self) -> bool:
        """Goal state is reached when everyone is on the right bank."""
        return self.m_left == 0 and self.c_left == 0 and not self.boat_on_left

    def __eq__(self, other) -> bool:
        if not isinstance(other, State):
            return False
        return (
            self.m_left == other.m_left
            and self.c_left == other.c_left
            and self.boat_on_left == other.boat_on_left
        )

    def __hash__(self) -> int:
        return hash((self.m_left, self.c_left, self.boat_on_left))

    def __repr__(self) -> str:
        left_bank = f"M: {self.m_left}, C: {self.c_left}"
        right_bank = f"M: {self.m_right}, C: {self.c_right}"
        boat = "[BOAT] ~~~~      " if self.boat_on_left else "      ~~~~ [BOAT]"
        return f"({left_bank}) -- {boat} -- ({right_bank})"


class Action:
    """Represents an action (river crossing transition) by a set of people."""

    def __init__(self, m_cross: int, c_cross: int):
        self.m_cross = m_cross
        self.c_cross = c_cross

    def is_valid(self) -> bool:
        """A valid action moves 1 or 2 people in total."""
        total_people = self.m_cross + self.c_cross
        return 1 <= total_people <= 2

    def __repr__(self) -> str:
        return f"Move {self.m_cross} Missionaries and {self.c_cross} Cannibals"


class Node:
    """Represents a node in the search tree."""

    def __init__(self, state: State, parent: "Node" = None, action: Action = None):
        self.state = state
        self.parent = parent
        self.action = action

    def get_path(self) -> list["Node"]:
        """Reconstructs the path from the root to this node."""
        path = []
        current = self
        while current is not None:
            path.append(current)
            current = current.parent
        return path[::-1]


class CannibalProblemSolver:
    """Solves the Missionaries and Cannibals problem using BFS search."""

    def __init__(self):
        self.initial_state = State(missionaries_left=3, cannibals_left=3, boat_on_left=True)
        # All possible actions (combinations of 1 or 2 people crossing)
        self.possible_actions = [
            Action(1, 0),  # 1 Missionary
            Action(2, 0),  # 2 Missionaries
            Action(0, 1),  # 1 Cannibal
            Action(0, 2),  # 2 Cannibals
            Action(1, 1),  # 1 Missionary + 1 Cannibal
        ]

    def get_successors(self, state: State) -> list[tuple[State, Action]]:
        """Generates all valid successor states and actions from the current state."""
        successors = []
        for action in self.possible_actions:
            if not action.is_valid():
                continue

            if state.boat_on_left:
                # Moving from left to right (subtract from left)
                next_state = State(
                    missionaries_left=state.m_left - action.m_cross,
                    cannibals_left=state.c_left - action.c_cross,
                    boat_on_left=False,
                )
            else:
                # Moving from right to left (add to left)
                next_state = State(
                    missionaries_left=state.m_left + action.m_cross,
                    cannibals_left=state.c_left + action.c_cross,
                    boat_on_left=True,
                )

            if next_state.is_valid():
                successors.append((next_state, action))

        return successors

    def solve(self) -> list[Node] | None:
        """Solves the problem using BFS (Breadth-First Search) to find the shortest path."""
        root = Node(self.initial_state)
        if root.state.is_goal():
            return [root]

        queue = [root]
        visited = {self.initial_state}

        while queue:
            current_node = queue.pop(0)

            for next_state, action in self.get_successors(current_node.state):
                if next_state not in visited:
                    visited.add(next_state)
                    child_node = Node(next_state, parent=current_node, action=action)

                    if child_node.state.is_goal():
                        return child_node.get_path()

                    queue.append(child_node)

        return None


def main():
    print("=" * 60)
    print("Solving the Missionaries and Cannibals Problem using BFS & OOP")
    print("=" * 60)

    solver = CannibalProblemSolver()
    solution_path = solver.solve()

    if solution_path is None:
        print("No solution found!")
        return

    print(f"Optimal solution found in {len(solution_path) - 1} steps:")
    print("-" * 60)
    for i, node in enumerate(solution_path):
        if i == 0:
            print(f"Initial State:\n  {node.state}\n")
        else:
            direction = "---->" if not node.state.boat_on_left else "<----"
            print(f"Step {i}: {node.action} ({direction})")
            print(f"State: {node.state}\n")
    print("-" * 60)


if __name__ == "__main__":
    main()
