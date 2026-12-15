# Fixed path audit for P516

This directory supports one bounded, offline measurement on previously reviewed development questions. It has no service client. The code cannot admit a work order, record an official result, sign an audit or close a cycle. A frozen native checkpoint response is checked against captured bytes offline.

## Checks

Run from this directory with Python 3.12.6 and the previous audit environment, including NumPy and the adjacent versioned source modules. Use the same Python and zlib for byte-identical gzip. The probes in the tests are invented. No dataset is needed for these tests.

~~~sh
export PYTHONDONTWRITEBYTECODE=1 OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
python3 -B -m unittest discover -s tests
python3 -B graph_audit.py
~~~

For the full replay the environment variables `P516_AGENT_STUDY` and `P516_MECHANISM` must point to the frozen agent review and this audit's local material, respectively. Preserve their original paths and the checkout location. Some research receipts pin absolute locations. The approved question set and the old archive remain external.

~~~sh
python3 -B verify_local_mechanism.py
python3 -B check_paths.py "$P516_MECHANISM/checks/pathbook.json" | cmp - "$P516_MECHANISM/checks/public-replay.json"
python3 -B feasible.py | cmp - "$P516_MECHANISM/checks/precision.json"
python3 -B graph_audit.py | cmp - "$P516_MECHANISM/checks/graphs.json"
~~~

The verifier reconstructs anonymous packet inputs and the score archive in a temporary directory. It checks returned rows and the history of validation attempts, evaluates the original reference and semantic decisions, recomputes all certificates and compares the scores with an independent calculation. It verifies recorded model judgments as data. It does not query a model, verify the truth of those judgments, or read a live authority. Recreating a submission is never necessary for replay.

## Chain of evidence

1. `collect.py` accepts the pinned answer-free development JSON. `path_scan.py` calculates nominal rational lines, enumerates every size-r set and intersects one-for-one exchange inequalities. `audit_scan.py` independently sweeps all passage intersections and enumerates ties at the cutoff. Every endpoint and open cell has a separate record. A table row with two empty boundaries represents a set that never wins. The ordered plan takes at most four reads per path.
2. `registry.py` reuses the original whole-alternative grader and raw budgets. The reference incorporates only earlier individually approved, structurally valid, whole alternatives at an established occurrence. `packets.py` enforces separation by question, subquestion and source links and shuffles local passage names. Inputs were materialized before the first new submission.
3. `adjudicate.py` checks deliveries, rekeys the submitted assertions for an independent model context and removes prior reasons. `verify_claims.py` is the packet-local literal checker. The ledger retains each checked input, error and final seal. `controls.py` supplies separate fictional controls. No extra natural rows are drawn. Avoid issuing any new packets against this frozen audit.
4. `decisions.py` computes three channels on the same path. All required steps must succeed. A submitted abstention fails its step. An unread candidate is an unknown with a single fixed value wherever active. The solver is used only on single-run unknowns. Ordered triples independently check the certificates. `recount.py` recalculates the lexical features, full table, masks, selected coordinates, old ballots, ties and exclusion certificates without importing the ranking or scoring libraries.
5. `pathbook.py` removes text, global identifiers, explanations and offsets. `check_paths.py` replays its winner sets, fixed labels and event witnesses with the Python standard library. One key is valid only within a single question, budget and reference. Repeated verified machine keys do not authorize semantic reuse. `graph_audit.py` independently implements the two-graph reduction and all-pair lift. `feasible.py` keeps the eight original comparisons. Its finite-population illustration changes the target and is separate from the prospective requirement.

## Boundaries

The input and response locks live beside the research materials. Each issuance or capture script uses exclusive writes. The only entry point for an existing local study is the read-only verifier. A solver's equality model is a relaxation where other semantic constraints exist. The observed signs are specific to the frozen draws, reads, decisions and path. No production routing, provider invocation, answer-key access or fresh evaluation is part of this directory.
