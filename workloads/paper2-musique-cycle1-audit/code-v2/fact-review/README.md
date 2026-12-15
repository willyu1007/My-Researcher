# P516 · Development evidence checks and minimum retention certificates

This is an offline follow-up to the frozen `../agent-review` and `../mechanism` archives. It reads existing local research data. It cannot authorize a scientific interpretation, submit a work order, execute a method comparison or retrieve an evaluation label. The challenge stories in `fact_cases.py` are fictional. All actual source passages, returns, mappings and logs stay outside the repository.

## Read-only replay

From this directory with the original study tree in its recorded location, use Python 3.12.6 and the same NumPy 2.3.4 installation as the earlier audit. The path-based hash manifests require the original relative directory layout. The public subset described below has no NumPy or private data requirement.

~~~sh
set -eu
umask 077
export PYTHONDONTWRITEBYTECODE=1 OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
root="$HOME/Desktop/phd-compositional-evidence/paper2/development"
export P516_STUDY="$root/qualification-v2"
export P516_AGENT_STUDY="$root/agent-review"
export P516_MECHANISM="$root/mechanism-audit"
export P516_FACT="$root/fact-review"
python3 -B -m unittest discover -s tests
python3 -B verify_local.py
(cd "$P516_FACT" && shasum -a 256 -c checksums.sha256)
~~~

`verify_local.py` verifies old and recent hash manifests, regenerates packet inputs in a temporary directory, checks delivery order and identities, and reproduces the saved records and all mathematical counts. It never reissues a live packet. The local checks include the frozen counts and one embedded text fragment in the existing policy, so a policy change requires separate review. The arithmetic runs may take a minute. On a separate machine, extract the study's `P516-fact-checks.zip` and follow its README. That subset verifies mathematical implications of the anonymous bits. It cannot reconstruct the source judgments.

## Boundaries and data flow

1. `intake.py` uses sealed old eligibility and review records to reconstruct the 19 complete contexts and the two diagnostic groups of five each. `fact_cases.py` adds six original source-only challenges with 24 assertion variants. `pairing.py` maps the fixed drafts to anonymous claim displays. Old alternatives are carried one replacement at a time. Only that target enters the reported comparison.
2. `handoff.py` joins two prior registrations to two independent sets of examiner opinions. It verifies the packet shuffles, original text, recorded commands and receipt chronology. The issue and capture functions are historical one-shot operations. Do not invoke them against a completed directory. Model isolation is procedural and does not establish ground truth.
3. `decide.py` keeps fixed group counts, passage and slot costs, one substantive claim per step, literal occurrence and single-witness matching. The two reviewer votes and the less permissive registration jointly determine a pass, a failure or an open decision. A definite failure dominates an open predecessor. `results.py`, `summary_counts.py` and `stability.py` produce both the restricted evidence files and the anonymous path ledger. `recount_pins.py` independently checks original text and grouping with per-field bit masks.
4. `verify_numeric.py` enumerates all labelings for the 38 fixed paths. `alternation.py` handles any nonempty alternating sign word when every key has connected support. Rows are nonempty collections of distinct keys in path order. A price of None makes the specified operation unavailable. Result indices are zero-based. `enumerate_costs.py` tests against small direct truth tables. `path_costs.py` cross-checks retained subsets and edit costs by enumerating compatible triples. `verify_blocks.py` checks the graph reduction and continuous realization using exact rational comparisons.
5. `bounds.py` supplies precision scenarios. `design_check.py` validates a fixed non-executable draft and allows hypothetical cluster and dependency profiles without arm outcomes. For each contrast a missing proof of invariance is encoded by None, which marks every step exposed. A list identifies uncertified roots, including [] only if all steps are proved invariant. The program propagates risk to descendants. These illustrative masks and variance assumptions never change the data policy or authorize enrollment.

The research archive contains the prior decision rule, post-observation interpretation note, full receipt ledger, English proof supplement, origin of the sources, unresolved objections and proposed future study. The measured labels and formulas describe an exposed development audit. There are no human returns, formal effectiveness estimates or novel-priority guarantees here.
