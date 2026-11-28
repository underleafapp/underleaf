/**
 * Realistic BibTeX in the shapes real tools export: ACM DL, IEEE Xplore,
 * Google Scholar, arXiv, DBLP, Zotero/Better BibTeX and hand-written files.
 * Shared by the parser tests and the compile contract.
 */
export const BIBTEX_CORPUS = String.raw`
% Exported from several sources; comments between entries are ignored.
@comment{jabref-meta: databaseType:bibtex;}
@preamble{"\newcommand{\noop}[1]{}"}

@string{jan = "January"}
@string{jmlr = "Journal of Machine Learning Research"}
@string{acmcs = "ACM Computing Surveys"}
@string{nips = "Advances in Neural Information Processing Systems"}

@inproceedings{vaswani2017attention,
  author = {Vaswani, Ashish and Shazeer, Noam and Parmar, Niki and Uszkoreit, Jakob and Jones, Llion and Gomez, Aidan N. and Kaiser, {\L}ukasz and Polosukhin, Illia},
  title = {Attention is All you Need},
  booktitle = nips,
  volume = {30},
  year = {2017},
  publisher = {Curran Associates, Inc.},
  url = {https://proceedings.neurips.cc/paper_files/paper/2017/file/3f5ee243547dee91fbd053c1c4a845aa-Paper.pdf}
}

@article{he2016deep,
  title={Deep residual learning for image recognition},
  author={He, Kaiming and Zhang, Xiangyu and Ren, Shaoqing and Sun, Jian},
  journal={Proceedings of the IEEE conference on computer vision and pattern recognition},
  pages={770--778},
  year={2016}
}

@article{devlin2019bert,
  author    = {Jacob Devlin and Ming-Wei Chang and Kenton Lee and Kristina Toutanova},
  title     = {{BERT}: Pre-training of Deep Bidirectional Transformers for Language Understanding},
  journal   = {CoRR},
  volume    = {abs/1810.04805},
  year      = {2018},
  url       = {http://arxiv.org/abs/1810.04805},
  eprinttype = {arXiv},
  eprint    = {1810.04805},
  timestamp = {Tue, 30 Nov 2021 15:00:50 +0100},
  biburl    = {https://dblp.org/rec/journals/corr/abs-1810-04805.bib},
  bibsource = {dblp computer science bibliography, https://dblp.org}
}

@misc{brown2020language,
  title={Language Models are Few-Shot Learners},
  author={Tom B. Brown and Benjamin Mann and Nick Ryder and others},
  year={2020},
  eprint={2005.14165},
  archivePrefix={arXiv},
  primaryClass={cs.CL}
}

@article{Hochreiter1997,
  author = {Hochreiter, Sepp and Schmidhuber, J{\"u}rgen},
  title = {Long Short-Term Memory},
  journal = {Neural Computation},
  volume = {9},
  number = {8},
  pages = {1735--1780},
  month = nov,
  year = {1997},
  doi = {10.1162/neco.1997.9.8.1735},
  issn = {0899-7667}
}

@book{knuth1984texbook,
  author = "Donald E. Knuth",
  title = "The {\TeX}book",
  publisher = "Addison-Wesley",
  address = "Reading, Mass.",
  year = 1984,
  edition = "15th"
}

@book{lamport1994latex,
  author = {Leslie Lamport},
  title = {{\LaTeX}: A Document Preparation System},
  edition = {2nd},
  publisher = {Addison-Wesley Professional},
  year = {1994},
  isbn = {0201529831}
}

@incollection{goodfellow2016deep,
  author = {Goodfellow, Ian and Bengio, Yoshua and Courville, Aaron},
  editor = {Dietterich, Thomas},
  title = {Regularization for Deep Learning},
  booktitle = {Deep Learning},
  publisher = {MIT Press},
  year = {2016},
  pages = {224--270}
}

@inbook{hamilton1999handbook,
  author = {Hamilton, W. R.},
  title = {Handbook of Quaternions},
  chapter = {4},
  publisher = {Oxford University Press},
  year = {1999}
}

@phdthesis{ng2004thesis,
  author = {Ng, Andrew Y.},
  title = {Feature selection, {L}1 vs. {L}2 regularization, and rotational invariance},
  school = {Stanford University},
  year = {2004},
  type = {PhD thesis}
}

@mastersthesis{muller2011masters,
  author = {M{\"u}ller, Hans-Peter},
  title = {Verteilte {S}ysteme und ihre {A}nwendungen},
  school = {Technische Universit{\"a}t M{\"u}nchen},
  year = {2011}
}

@techreport{lecun1998gradient,
  author = {LeCun, Yann and Bottou, L{\'e}on},
  title = {Gradient-Based Learning Applied to Document Recognition},
  institution = {AT\&T Bell Laboratories},
  type = {Technical Report},
  number = {TR-98-17},
  year = {1998}
}

@techreport{who2021report,
  author = {{World Health Organization}},
  title = {Global Report on Infection Prevention and Control},
  institution = {World Health Organization},
  address = {Geneva},
  year = {2022},
  month = {may}
}

@online{pytorch2023docs,
  author = {{PyTorch Contributors}},
  title = {{PyTorch} 2.1 Documentation},
  url = {https://pytorch.org/docs/2.1/},
  urldate = {2023-10-12},
  year = {2023}
}

@electronic{w3c2021html,
  title = {{HTML} Living Standard},
  organization = {WHATWG},
  url = {https://html.spec.whatwg.org/},
  year = 2021,
  note = {Last updated 2021-09-14}
}

@www{rust2022book,
  title = {The Rust Programming Language},
  howpublished = {\url{https://doc.rust-lang.org/book/}},
  year = {2022}
}

@unpublished{doe2024draft,
  author = {Doe, Jane and Roe, Richard},
  title = {A Draft on {Bayesian} Methods for Sparse Signals},
  note = {Manuscript in preparation},
  year = {2024}
}

@misc{lecun2010mnist,
  author = {LeCun, Yann and Cortes, Corinna and Burges, CJ},
  title = {{MNIST} handwritten digit database},
  journal = {ATT Labs [Online]. Available: http://yann.lecun.com/exdb/mnist},
  volume = {2},
  year = {2010}
}

@article{google2019scholar,
  title={Quantum supremacy using a programmable superconducting processor},
  author={Arute, Frank and Arya, Kunal and Babbush, Ryan and Bacon, Dave and Bardin, Joseph C and Barends, Rami and Biswas, Rupak and Boixo, Sergio and Brand{\~a}o, Fernando GSL and Buell, David A and others},
  journal={Nature},
  volume={574},
  number={7779},
  pages={505--510},
  year={2019},
  publisher={Nature Publishing Group UK London}
}

@inproceedings{Kingma2015,
  author    = {Diederik P. Kingma and Jimmy Ba},
  title     = {Adam: {A} Method for Stochastic Optimization},
  booktitle = {3rd International Conference on Learning Representations, {ICLR} 2015, San Diego, CA, USA, May 7-9, 2015, Conference Track Proceedings},
  year      = {2015},
  editor    = {Yoshua Bengio and Yann LeCun},
  url       = {http://arxiv.org/abs/1412.6980}
}

@inproceedings{Amershi2019,
  author = {Amershi, Saleema and Weld, Dan and Vorvoreanu, Mihaela and Fourney, Adam and Nushi, Besmira and Collisson, Penny and Suh, Jina and Iqbal, Shamsi and Bennett, Paul N. and Inkpen, Kori and Teevan, Jaime and Kikin-Gil, Ruth and Horvitz, Eric},
  title = {Guidelines for Human-AI Interaction},
  year = {2019},
  isbn = {9781450359702},
  publisher = {Association for Computing Machinery},
  address = {New York, NY, USA},
  url = {https://doi.org/10.1145/3290605.3300233},
  doi = {10.1145/3290605.3300233},
  booktitle = {Proceedings of the 2019 CHI Conference on Human Factors in Computing Systems},
  pages = {1--13},
  numpages = {13},
  keywords = {human-AI interaction, AI-infused systems, design guidelines},
  location = {Glasgow, Scotland Uk},
  series = {CHI '19}
}

@article{knuth1974structured,
  author = {Knuth, Donald E.},
  title = {Structured Programming with go to Statements},
  journal = {ACM Computing Surveys},
  volume = {6},
  number = {4},
  pages = {261--301},
  month = dec,
  year = {1974},
  doi = {doi:10.1145/356635.356640}
}

@article{ieee2020sensor,
  author={Zhang, Wei and Garc{\'\i}a, Mar{\'\i}a and Dvo{\v r}{\'a}k, Anton{\'\i}n},
  journal={IEEE Sensors Journal}, 
  title={A Low-Power Wearable Sensor for {ECG} Monitoring}, 
  year={2020},
  volume={20},
  number={12},
  pages={6501-6510},
  keywords={Sensors;Electrocardiography},
  doi={10.1109/JSEN.2020.2975631},
  ISSN={1558-1748},
  month={June}
}

@book{tolkien1954fellowship,
  author = {Tolkien, J. R. R.},
  title = {The Fellowship of the Ring},
  publisher = {George Allen \& Unwin},
  year = {1954},
  address = {London}
}

@article{curie1898radium,
  author = {Curie, Pierre and Curie, Marie and B{\'e}mont, Gustave},
  title = {Sur une nouvelle substance fortement radio-active, contenue dans la pechblende},
  journal = {Comptes Rendus de l'Acad\'emie des Sciences},
  volume = {127},
  pages = {1215--1217},
  year = {1898}
}

@article{vonneumann1945first,
  author = {von Neumann, John and Ludwig van Beethoven and Vincent van Gogh Jr. and de la Cruz, Juan},
  title = {First Draft of a Report on the {EDVAC}},
  journal = {IEEE Annals of the History of Computing},
  volume = {15},
  number = {4},
  pages = {27--75},
  year = {1993}
}

@article{ssrn:2020.beta-test,
  author = {Eriksson, Sven and {\O}stergaard, S{\o}ren and Bj{\"o}rk, Bj{\"o}rn and S{\aa}nchez, {\'A}lvaro},
  title = {Price \$ Effects: 20\% of {Nordic} Markets -- a Study on Tax\_Policy},
  journal = {Journal of Economic Perspectives},
  volume = {34},
  year = {2020},
  month = {3}
}

@article{shannon1948mathematical,
  author = {Claude E. Shannon},
  title = {A Mathematical Theory of Communication},
  journal = {Bell System Technical Journal},
  year = {1948},
  month = jul,
  volume = {27},
  pages = {379--423}
}

@article{lee2018ml,
  author = {Lee, Kim and Park, Min-jun and Kim, Soo-Young},
  title = {Learning $\alpha$-stable Distributions: A Survey of {Bayesian} Methods},
  journal = acmcs,
  year = {2018},
  volume = {51},
  number = {3},
  articleno = {58},
  pages = {58:1--58:38}
}

@misc{unknownlatex,
  author = {Okafor, Chidi},
  title = {Spectral \foo{graph} theory},
  howpublished = {Lecture notes},
  year = {2021}
}
`
export const BIBTEX_CORPUS_KEYS = [
  "vaswani2017attention", "he2016deep", "devlin2019bert", "brown2020language", "Hochreiter1997",
  "knuth1984texbook", "lamport1994latex", "goodfellow2016deep", "hamilton1999handbook", "ng2004thesis",
  "muller2011masters", "lecun1998gradient", "who2021report", "pytorch2023docs", "w3c2021html",
  "rust2022book", "doe2024draft", "lecun2010mnist", "google2019scholar", "Kingma2015",
  "Amershi2019", "knuth1974structured", "ieee2020sensor", "tolkien1954fellowship",
  "curie1898radium", "vonneumann1945first", "ssrn:2020.beta-test", "shannon1948mathematical",
  "lee2018ml", "unknownlatex",
] as const
