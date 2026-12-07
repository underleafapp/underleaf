```underleaf
{"id":"contents","type":"toc","children":[{"text":""}]}
```

```underleaf
{"id":"contents-break","type":"pagebreak","children":[{"text":""}]}
```

# Introduction

State the problem this assignment asks you to solve, the approach you took and what the reader should look for in the results. Replace this paragraph with your own answer.

```python
def binary_search(items, target):
    """Return the index of target in the sorted list items, or -1."""
    low, high = 0, len(items) - 1
    while low <= high:
        mid = (low + high) // 2
        if items[mid] == target:
            return mid
        if items[mid] < target:
            low = mid + 1
        else:
            high = mid - 1
    return -1


print(binary_search([2, 3, 5, 7, 11, 13], 7))  # 3
```

Explain the output above and how it answers the question.
