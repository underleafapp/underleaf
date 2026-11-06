# Paper brief: "Routed Sparse Attention for Long Documents"

Authors: Maya Chen (Northfield University), Arjun Rao (Northfield University).

Write a complete, good-looking academic paper with exactly this content. Wording of prose is up to you (2–4 sentences per paragraph is fine), but every element below must appear, numbered, and every cross-reference must resolve.

## Abstract
One paragraph: we propose Routed Sparse Attention (RSA), which routes each token to local or global attention; it reaches 98.6% of dense accuracy at 3.1x lower latency on 16k-token inputs.

## 1 Introduction
- Motivate long-document transformers; cite vaswani2017, child2019 and beltagy2020.
- Point to the architecture diagram (Figure 1), the main complexity result (Theorem 1) and the results table (Table 1) by cross-reference.

## 2 Method
- Display equation (labelled, numbered) for attention: Attention(Q,K,V) = softmax(QK^T / sqrt(d)) V
- Display equation (labelled, numbered) for the routed mask: M_ij = 1 if |i - j| <= w or j in G, else 0
- Definition 1 (Routing budget): a router with budget k sends at most k tokens per block to global attention.
- Lemma 1: each row of M has at most 2w + 1 + |G| non-zero entries.
- Theorem 1 (Complexity): with w = O(sqrt n) and |G| = O(sqrt n), RSA runs in O(n sqrt n) time and memory.
- A proof of Theorem 1 that cites Lemma 1 by cross-reference and refers to the mask equation by cross-reference.
- Figure 1, a diagram (drawn, not an image file): boxes "Input tokens" -> "Router"; Router splits into "Local attention" and "Global attention"; both feed "Merge" -> "Output". Caption: "RSA architecture."

## 3 Experiments
- Table 1, caption "Accuracy and latency on LongBench (16k tokens).", columns Model | Accuracy (%) | Latency (ms) | Memory (GB):
  - Dense | 71.2 | 412 | 38.5
  - Sparse Transformer | 66.8 | 151 | 12.1
  - Longformer | 68.9 | 163 | 13.4
  - BigBird | 69.1 | 170 | 14.0
  - RSA (ours) | 70.2 | 133 | 11.2
- Figure 2: bar chart of Accuracy (%) per model (the five models above). Caption "Accuracy by model."
- Figure 3: line chart of latency (ms) vs sequence length (1k, 2k, 4k, 8k, 16k), three series:
  - Dense: 18, 41, 98, 205, 412
  - Longformer: 12, 22, 45, 88, 163
  - RSA: 10, 19, 37, 71, 133
  Caption "Latency vs. sequence length."
- Figure 4: pie chart of RSA compute breakdown: Local attention 46, Global attention 21, Router 7, Feed-forward 26. Caption "Where RSA spends compute."
- Text in this section must reference Table 1 and Figures 2–4 by cross-reference.

## 4 Related Work
- One paragraph citing child2019, beltagy2020, zaheer2020 and kitaev2020.

## 5 Conclusion
- Restate Theorem 1 and Figure 3 by cross-reference.

## References (bibliography, numbered citation style)
- vaswani2017: Ashish Vaswani et al., "Attention Is All You Need", NeurIPS, 2017.
- child2019: Rewon Child, Scott Gray, Alec Radford, Ilya Sutskever, "Generating Long Sequences with Sparse Transformers", arXiv:1904.10509, 2019.
- beltagy2020: Iz Beltagy, Matthew E. Peters, Arman Cohan, "Longformer: The Long-Document Transformer", arXiv:2004.05150, 2020.
- zaheer2020: Manzil Zaheer et al., "Big Bird: Transformers for Longer Sequences", NeurIPS, 2020.
- kitaev2020: Nikita Kitaev, Lukasz Kaiser, Anselm Levskaya, "Reformer: The Efficient Transformer", ICLR, 2020.
