# Free evidence witnesses

Local research calculations for Paper 2. Run in this directory. The example inputs are synthetic. The scripts do not issue materials, open a dataset, select a natural sample, call a model, change the research workflow or authorize claims. Only `verify_structure.py` additionally imports the existing offline grading code in `../design/` and `../measurement.py`.

## Reproduce

The checked environment used Python 3.12.6, NumPy 2.3.4, CVXPY 1.7.3 and Clarabel 0.11.1. Use the same versions and single-threaded numerical libraries to compare the floating-point output on this host. The JSON reports go to standard output.

```sh
export OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1 VECLIB_MAXIMUM_THREADS=1 OMP_NUM_THREADS=1
python3 -B -m unittest discover -s tests
for name in paths geometry tree finite trace cores cost structure
do
    python3 -B "verify_$name.py" || exit 1
done
```

| Source | Contract and limits |
|---|---|
| [paths.py](paths.py), [verify_paths.py](verify_paths.py) | Compare both quantifier orders to direct error corners. Check every competing set for all stated short schedules. Also rank the best omission of each color for large schedules. The integer quadratics use units of one eighth. |
| [geometry.py](geometry.py), [verify_geometry.py](verify_geometry.py) | Verify two rational five-document Grams. Search the mean-extension rank orders through nine leaves. Check actual common documents and heads, including a missing coordinate. The first short multi-color schedules report any additional items. A separate finite packing pass keeps the original supply. These data do not fit an exponent or optimize over all geometries. |
| [verify_tree.py](verify_tree.py) | Check balanced signed cuts, the reunion of split monochrome packets, and integer conditional first and second moments. The simulation isolates parts of the proof. It does not construct every direction in the multiscale existence argument. |
| [finite.py](finite.py), [verify_finite.py](verify_finite.py) | Construct optimal one-query rows and optimal three-item triangles. Independently solve eight unrestricted Gram programs per three-item example. Use solver tolerance 1e-8 and fail on nonoptimal status, normalized constraint violations above 2e-6 or relative objective deviations above 2e-6. Direct vector errors are limited to 1e-7. |
| [trace_bounds.py](trace_bounds.py), [verify_trace.py](verify_trace.py) | Find exact closed, open or singleton candidate intervals using all opponents or the additive shortcut. Compare complete error corners and unknown completions on small examples, also checking budgeted screening. |
| [verify_cores.py](verify_cores.py) | Enumerate all binary relabelings in each small problem and identify necessary references by flipping one label at a time. |
| [verify_cost.py](verify_cost.py) | Nonadditive and tied score examples with a synthetic cap on pair comparisons. Completed screens receive one-sided omission probes. A capped result cannot imply a negative or positive outcome. |
| [structure.py](structure.py), [verify_structure.py](verify_structure.py) | Use both fixed graders on an invented two-step case. Trace success, two failure rules and an ordered return over the inverse-weight interval. The raw-vertex oracle checks both budgets, excerpt lengths and grading rules. |

## Score-only screening

Use integer or `fractions.Fraction` inputs, including `Fraction("0.1")` for an exact logged decimal. Rounding a floating-point score after observing the outcome can change a boundary. Freeze the units and precision in advance. The domain is a positive closed interval of inverse weights, independent of the labels. Each tuple contains distinct integer source IDs in ascending order. Candidate membership is fixed. The same bounded additive perturbation applies at every occurrence of a source.

```python
from fractions import Fraction as F
from trace_bounds import screen_cost, trace_bounded
from structure import summarize

entries = {(0,): (2, -1), (1,): (4, -4), (2,): (6, -9), (3,): (0, -90)}
args = ((1, 3), F(1, 8), F(1, 2))
plan = screen_cost(entries, *args, max_pairs=1000)
assert plan["bands"] is not None
# Only now make the invented reference available.
labels = {(0,): True, (1,): False, (2,): True}
out = trace_bounded(entries, labels, *args, max_pairs=1000, with_adverse=True)
assert out["status"] == "complete"
assert summarize(out["rows"])["all_bad"]["return_bounds"] == (True, True)
```

- `near_list` handles an arbitrary fixed list with affine set coefficients. `near_additive` requires every size-r subset and additive nominal item coefficients. Both still rely on a common box of source errors. Arbitrary nonadditive errors are outside the model.
- `screen_cost` first obtains count bounds by a nominal envelope, then returns the exact response bands if the pair bound fits. `trace_bounded` expects labels for requested IDs only. Missing labels and `None` mean unknown. The statuses are `screen_capped`, `adverse_capped` or `complete` for the requested passes. A skipped or capped adverse pass leaves `some_bad` unset. An explicitly requested cap applies to a single evaluation. Charge repeated calls, initial enumeration, references, bit costs, memory and readout separately.
- `all_good` requires response after every error by the chosen margin. `all_bad` forces the opposite label under every error. `some_bad` means one error suffices. At zero margin, universal guarantees require strict wins. An adverse tie is possible failure. The two values of a flag are the pointwise lower and upper indicators over unknown binary completions.
- `reference_cores` computes the inclusion-minimal clauses for small lists. To test a single fixed witness, at least one whole clause must carry the desired label. For an adaptive witness the intersection suffices. The reference union can differ. Necessity assumes arbitrary independent set labels.
- `summarize` expects the complete ordered point and open-interval partition returned by the tracing functions. Its interval fractions use Lebesgue length in inverse weight. An isolated tie has zero width and can still change an event. Return bounds with missing labels are conservative, since different points can require incompatible assignments of the same label. A zero-length domain has no fraction.

No real experimental design follows automatically from these examples. The symbol Q in the capacity theorem counts distinct question colorings. The empirical Q tier denotes an independently verified context with a complete chain and a genuine condition contrast.
