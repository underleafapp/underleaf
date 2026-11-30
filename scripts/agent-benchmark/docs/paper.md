# Paper brief: "Sparse Routing for Small Language Models"

Authors: Mei Lin (Halden Institute, mei.lin@halden.edu) and Tomás Rivera (Halden Institute). Keywords: mixture of experts, routing, efficiency.

Write a complete short research paper with exactly this content. Wording of prose is up to you (2–4 sentences per paragraph is fine), but every element below must appear, sections, equations, tables, figures and theorem-like blocks must be numbered, and every cross-reference and citation must resolve.

## Title block
Title, both authors with their affiliation (and Mei Lin's e-mail), an abstract of 2–3 sentences, and the keywords. Sections are numbered.

## 1 Introduction
- A paragraph that cites Shazeer et al. (2017) and Fedus et al. (2022), and ends with a footnote: "Code is available on request."
- A block quotation: "Conditional computation is the key to scaling." attributed to Bengio (2013), cited.

## 2 Method
- Display equation (numbered), the router: `g(x) = softmax(W_r x)`, labelled so it can be referenced.
- Display equation (numbered), the load-balancing loss: `L_bal = N * sum_i f_i P_i`.
- A paragraph referencing both equations by cross-reference, with inline math for the number of experts $N$.
- A definition titled "Capacity": "The capacity of an expert is the largest number of tokens it accepts per batch."
- A lemma: "If every expert has capacity at least T/N, no token is dropped under uniform routing." followed by a proof (one or two sentences, ending with the QED mark).
- A code listing (Python) of the routing step:
  ```
  def route(x, W):
      logits = x @ W
      return logits.argmax(-1)
  ```
- Figure 1, a diagram (automatic layout, not an image) of the pipeline: "Tokens" -> "Router" -> "Expert 1" and "Expert 2" -> "Combine". Caption "Sparse routing pipeline."

## 3 Results
- Table 1, caption "Perplexity by model.", columns Model | Params (M) | Perplexity:
  - Dense | 125 | 21.4
  - MoE-4 | 125 | 19.8
  - MoE-8 | 125 | 19.1
- Figure 2, a graph of the functions y = 1/x and y = log(x) for x from 1 to 8 (a function plot, not a data chart). Caption "Two scaling curves."
- Two side-by-side columns: left column headed "Dense" with the sentence "Every token uses every weight."; right column headed "Sparse" with the sentence "Each token uses one expert."
- A row of three headline figures (statistics): "19.1" labelled "best perplexity", "8" labelled "experts", "2.1x" labelled "speed-up".
- A paragraph referencing Table 1, Figure 1, Figure 2, the lemma and Section 2 by cross-reference.

## 4 Conclusion
One paragraph, then a horizontal rule, then a timeline of next steps: "Q1 2027" "Release the code", "Q2 2027" "Scale to 1B parameters".

## References
A bibliography (IEEE style) holding the three works cited: Shazeer et al. 2017 "Outrageously Large Neural Networks: The Sparsely-Gated Mixture-of-Experts Layer" (ICLR); Fedus, Zoph and Shazeer 2022 "Switch Transformers" (JMLR); Bengio 2013 "Deep Learning of Representations: Looking Forward" (SLSP).
