---
title: Sparse Attention at Scale
subtitle: A study of memory and speed
author:
  - name: Ada Lovelace
    affiliation: Analytical Engines Ltd
    email: ada@example.org
  - name: Alan Turing
    affiliation: University of Manchester
date: October 2026
abstract: |
  We measure how sparse attention patterns change memory use and speed in long-context models. Across three model sizes, block-sparse attention cuts peak memory by 41% with under 1% loss in accuracy.

  The code and data are public.
keywords: [attention, sparsity, transformers]
number-sections: true
---

# Introduction {#intro}

Long contexts are expensive: attention costs grow as $O(n^2)$ in the sequence length $n$. Prior work [@child2019; @beltagy2020] trades exactness for speed. We ask a narrower question: *how much* memory does **block sparsity** save in practice, and what does it cost?[^1]

[^1]: All timings are on one A100 with 80 GB of memory.

Our contributions:

- A benchmark of three sparsity patterns.
  - Local windows
  - Strided blocks
- Measurements at 1B, 7B and 13B parameters.
- A cost model, given in @eq-cost.

## Method {#method}

For a block size $b$ and window $w$, the cost is

$$
C(n) = \frac{n}{b} \cdot \left( w b^2 + \sum_{i=1}^{k} \alpha_i \right)
$$ {#eq-cost}

1. Split the sequence into blocks.
2. Attend within the window.
3. Merge the outputs.

> Sparse patterns are only as good as the kernels that run them.

::: {.theorem title="Memory bound"}
For any block size $b \geq 1$, peak memory is at most $\frac{n w}{b}$ times the dense cost.
:::

::: {.callout variant="warning" title="Caveat"}
Results on the 13B model use a smaller batch.
:::

## Results

Table: Peak memory by model size.

| Model | Dense (GB) | Sparse (GB) | Saving |
|---|---:|---:|---:|
| 1B | 12.1 | 7.4 | 39% |
| 7B | 48.3 | 28.0 | 42% |
| 13B | 71.9 | 42.2 | 41% |

The kernel is short:

```python
def block_attention(q, k, v, block=64):
    scores = q @ k.transpose(-1, -2)
    return softmax(scores, dim=-1) @ v
```

See @method for details and @intro for the motivation.

# Conclusion

Block sparsity is a cheap win for long contexts.

```bibtex
@article{child2019,
  title = {Generating Long Sequences with Sparse Transformers},
  author = {Child, Rewon and Gray, Scott and Radford, Alec and Sutskever, Ilya},
  journal = {arXiv preprint},
  year = {2019}
}
@article{beltagy2020,
  title = {Longformer: The Long-Document Transformer},
  author = {Beltagy, Iz and Peters, Matthew E. and Cohan, Arman},
  journal = {arXiv preprint},
  year = {2020}
}
```
