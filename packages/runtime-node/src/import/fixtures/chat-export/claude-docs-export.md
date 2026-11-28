# Quarterly Analysis of Search Algorithms

<!-- SYNTHETIC FIXTURE: hand-written to resemble what Claude Docs and chat tools export.
     It is not a real export. It uses the math delimiter variants chat tools emit. -->

## Overview

This note compares **binary search**, *linear search* and ***hash lookup***. See the [Wikipedia article](https://en.wikipedia.org/wiki/Binary_search_algorithm) for background.[^1]

Contact @claude or use `\(code\)` literally. Inline math in dollars: the cost is $O(\log n)$. In parentheses style: the cost is \(O(n)\). A price of $5 and $10 is not math.

Display math in double dollars:

$$
T(n) = T(n/2) + 1
$$

Display math in bracket style:

\[
\sum_{i=1}^{n} i = \frac{n(n+1)}{2}
\]

## Results

| Algorithm | Complexity | Notes |
|:----------|-----------:|-------|
| Linear    | O(n)       | Simple |
| Binary    | O(log n)   | Needs **sorted** input |
| Hash      | O(1)       | Average case |
| Merge     | \(O(n \log n)\) | Uses $k$ buffers, costs $5 each |

## Code

```python
def binary_search(xs, target):
    lo, hi = 0, len(xs) - 1
    while lo <= hi:
        mid = (lo + hi) // 2
        if xs[mid] == target:
            return mid
    return -1
```

## Steps

1. Prepare the data
   1. Sort the array
   2. Remove duplicates
      - Keep the first occurrence
      - Log the removed items
2. Run the search
   - Binary for sorted input
   - Hash for unsorted input
3. Report the result

> Premature optimization is the root of all evil.
> It is a quote worth remembering.

![Pixel](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==)

[^1]: Knuth, *The Art of Computer Programming*, vol. 3.
