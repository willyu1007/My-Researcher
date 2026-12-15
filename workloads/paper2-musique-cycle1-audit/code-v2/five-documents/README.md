# Five shared documents with free winners

Companion to *Beyond the regular simplex*. The code verifies the one-slot, no-spare example, with all ten balanced colorings, nominal gap 1, sites 1 through 5 and orthogonal unit heads. It also checks the short cases in the uniform-grid argument. No corpus, service or credentials are used. Run the commands here from the code directory, or from the root of the unpacked proof bundle.

## Exact verification

Only the standard library is required. Python 3.12.6 was used for the archived output.

```sh
python3 -B verify.py
python3 -B bracket.py
```

The first command emits JSON. In the bundle, compare this to `reports/exact.json`. A change in traversal order or decimal initialization can change intermediate values. Verification relies on explicit sign and coverage checks. Fractions are serialized as strings. The center is a terminating decimal, with a certified error of at most 10⁻²⁴ in each coordinate. Its extra digits describe the center. The computation does not certify all of them as digits of the optimum.

- `cuts.py` interprets one line per proof in `obstructions.jsonl`. The first field of a pair names a site order, or a dot for a plain vector. The second field is an integer vector of length four or five, respectively. The four-vectors are nonnegative. Integer checks of the rank-one bounds precede any coverage argument.
- `coverage5.py` branches on negative pairs after fixing one order by relabeling. The 293 proofs, up to simultaneous permutations, together with the six-order core cover all 12⁹ normalized selections. Counts are assigned at the first closure. A selection can contain multiple proof supports.
- `fixed.py` computes a candidate box using Decimal, then uses rational arithmetic to certify a contraction. The 39 unknowns are the common squared norm, ten upper triangle entries in lexicographic order, four coordinates of the document relation, six triples from the active rays in the listed order, and six multipliers. The missing last entry of each relation or ray is one. The Hessian bound and proof of global optimality are in the supplement.
- `achieve.py` verifies the principal minors, an explicit separating vector for each rejected order, off-diagonal separation, the two log derivatives, and a second rational feasible Gram at 237.358342361. A positive lower bound on a leading submatrix is used together with the proved null equations. A small residual would not suffice.
- `bracket.py` can be copied with just `obstructions.jsonl`. It separately implements the integer lower bounds, order coverage with all 12¹⁰ choices, and an upper construction with a different basis of differences. It proves a bracket less than 10⁻¹² wide. It shares the data file, no routines with the first checker. The root proof is needed for the stronger claims of uniqueness and dimension.
- `perturbed.py` constructs a compatible order and bounds its quadratic numerator over the full admissible shape interval. For five documents both simultaneous orientations must be allowed to guarantee the advertised constant by this argument. The verifier enumerates all 33,094 balanced colorings from five through seventeen documents.

## How candidates were obtained

The following discovery procedure is included for context. The archived certificates are the reproducible inputs for verification. Regenerating the same heuristic trajectory is unnecessary.

1. Search over sets of five unit rows in four dimensions by normalizing Gaussian proposals, retaining rows from better candidates and perturbing them. For a trial shape and order, compute a sufficient scale for the exact-jump template from the largest eigenvalue of its two projected coordinates against the inverse centered Gram on the contrast space. Take the best order per negative pair, then the worst of these ten costs.
2. With the selected orders fixed, refit a free common Gram and query coordinates by semidefinite optimization. Inspect the nonzero dual blocks, their approximate kernels and the document null vector. The six active strings suggest the polynomial system in `fixed.py`. No restriction used in shape search enters the universal lower bound.
3. For each partial choice of orders search for separating combinations of the document and nonnegative jump inequalities at 237.36. A floating linear program works with a common diagonal and ten free off-diagonal entries. Equalizing a bounded diagonal by adding a positive diagonal matrix preserves all the necessary inequalities. Test candidate matrix pivots for violated rays and retain a dual basis of at most eleven terms. For an order, the suffix sums of a zero-sum contrast in site order recover the four-vector. Normalize each contrast by its norm, multiply by the square root of its nonnegative dual weight and by 10⁹, then round the four-vector or plain vector to integers. Check the rounded certificate from scratch, including nonnegativity. Remove duplicate supports under relabeling and supersets already covered by smaller supports.
4. Run the two finite checks. Any lost coverage or invalid bound would prevent certification. The proof uses the explicit 293 lines, the seven additional vectors and the polynomial root, independently of how these objects were suggested.

## Optional floating point controls and tests

With NumPy 2.3.4, CVXPY 1.7.3 and Clarabel 0.11.1 installed locally, use

```sh
python3 -B numerical.py
python3 -B -m unittest discover -s tests
```

The direct Gram programs fix a list of winning orders and enforce only cross-label comparisons. The two complete programs returned `optimal_inaccurate` on this machine, with absolute objective differences under 0.000005. These outputs are retained in `reports/numerical.json` in the bundle. Only the two numerical tests need the optional packages. The proof has no optimization package dependency.

In the bundle, `tex/five-documents.tex` and its six inputs reproduce the supplement with a TeX Live installation that includes New TX, Source Sans Pro, TikZ and latexmk. From `tex` run `latexmk -pdf -halt-on-error five-documents.tex`. The manifest covers the original sources and reports.
