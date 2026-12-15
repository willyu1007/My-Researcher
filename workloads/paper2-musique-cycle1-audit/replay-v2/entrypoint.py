"""Replay anonymized decisions and finite certificates. No model or source text."""
import argparse
from collections import Counter
from hashlib import sha256
import json
import os
from pathlib import Path
import sys

CODE = Path(__file__).resolve().parent
CELLS = {"guarded-review": "guarded", "legacy-exact": "exact"}


def read_inputs(pins, group, folder):
    if {p.name for p in folder.iterdir()} != {item["path"] for item in pins[group]}:
        raise ValueError("Unexpected file set for " + group)
    result = {}
    for item in pins[group]:
        path = folder / item["path"]
        if path.is_symlink() or not path.is_file():
            raise ValueError("Invalid input file")
        data = path.read_bytes()
        if sha256(data).hexdigest() != item["checksum"]:
            raise ValueError("Input digest mismatch for " + item["path"])
        result[path.stem] = json.loads(data)
    return result


def recount(paths):
    """Count step positions. Never treat a missing claim as an observed judgment."""
    items = [item for path in paths for item in path["observed"].values()]
    steps = [step for item in items for step in item["steps"]]
    votes = [step["votes"] for step in steps if step["votes"] != "--"]
    n = len(votes)
    left = sum(v[0] == "V" for v in votes)
    right = sum(v[1] == "V" for v in votes)
    same = sum((v[0] == "V") == (v[1] == "V") for v in votes)
    expected = left * right + (n - left) * (n - right)
    denominator = n * n - expected

    def score(key):
        rows = [item[key] for item in items]
        return {"pass": sum(bits.count("1") for bits in rows),
                "open": sum(bits.count("?") for bits in rows),
                "whole_pass": sum(set(bits) == {"1"} for bits in rows),
                "whole_open": sum("?" in bits and "0" not in bits for bits in rows)}

    pairs = Counter(a + b for item in items
                    for a, b in zip(item["exact"], item["guards"], strict=True))
    if sum(pairs.values()) != len(steps):
        raise ValueError("Changed step denominator")
    return {"contexts": len({path["id"] for path in paths}), "drafts": len(items),
            "steps": len(steps), "missing": len(steps) - n, "submitted": n,
            "votes": dict(Counter(votes)), "agreement": same / n if n else None,
            "kappa": (n * same - expected) / denominator if denominator else None,
            "exact": score("exact"), "guarded": score("guards"),
            "paired_exact_guarded": dict(pairs)}


def measurement(paths, summary):
    tables = {}
    for group in ("Q", "C", "QC"):
        for budget in ("h", "h+2", "both"):
            key = group + "." + budget
            selected = [path for path in paths if path["id"][0] in group and
                        (budget == "both" or path["r"] == path["h"] + (2 if budget == "h+2" else 0))]
            row = tables[key] = recount(selected)
            old = summary["main"][key]
            guarded = old["guarded"]
            if (row["steps"] != old["h"] or row["drafts"] != old["rows"]
                    or row["missing"] != old["missing"] or row["submitted"] != old["submitted"]
                    or row["votes"] != old["agreement"]["cross"]
                    or row["kappa"] != old["agreement"]["kappa"]
                    or row["exact"]["pass"] != old["exact"]["steps"]
                    or row["exact"]["whole_pass"] != old["exact"]["whole"]
                    or row["guarded"]["pass"] != guarded["steps"].get("1", 0)
                    or row["guarded"]["open"] != guarded["steps"].get("?", 0)
                    or row["guarded"]["whole_pass"] != guarded["whole"].get("1", 0)
                    or row["guarded"]["whole_open"] != guarded["whole"].get("?", 0)):
                raise ValueError("Measurement reference mismatch in " + key)
    return tables


def canonical(data):
    # The EF envelope consists exclusively of strings and small integers.
    return json.dumps(data, sort_keys=True, ensure_ascii=False, allow_nan=False,
                      separators=(",", ":")).encode("utf-8")


def verified(name, value, reference):
    if canonical(value) != canonical(reference[name]):
        raise ValueError("Numerical replay mismatch for " + name)
    return value


def audit(paths, reference):
    # These seven source files are the pinned programs from the frozen audit.
    import bounds
    import design_check
    import enumerate_costs
    import path_costs
    import verify_blocks
    import verify_numeric

    numeric = verified("numeric", verify_numeric.verify(paths), reference)
    tables = measurement(paths, reference["summary"])
    costs = verified("costs", path_costs.study(paths), reference)
    blocks = verified("blocks", verify_blocks.run(), reference)
    exhaustive = verified("exhaustive", enumerate_costs.run(), reference)
    verified("precision", bounds.scenarios(), reference)
    prospective = reference["prospective"]
    assessment = verified("assessment", design_check.assess(prospective), reference)
    if (tables["QC.both"]["votes"] != prospective["prior_claim_votes"]
            or tables["QC.both"]["steps"] != reference["locations"]["main_steps"]
            or assessment["status"] != "hold"):
        raise ValueError("Prospective assumptions no longer match this audit")
    totals = numeric["totals"]
    certificates = {
        "paths": totals["paths"], "assignments": totals["assignments"],
        "geometry_excludes": totals["paths"] - totals["unconstrained-possible"],
        "additional_mechanical_exclusions": totals["unconstrained-possible"] - totals["mechanical-possible"],
        "guarded_possible": totals["guarded-possible"], "guarded_unavoidable": totals["guarded-unavoidable"],
        "retained": costs["per_path_total"], "nonmechanical": costs["paid"],
        "retained_subsets_checked": costs["subsets"],
        "pivotal": [item for item in costs["paths"] if not item["mechanical_only"]],
        "blocks": blocks["summary"], "exhaustive": exhaustive,
    }
    summary = reference["summary"]
    return {
        "scope": "Reused development drafts and model judgments only. No estimates of method effects.",
        "unit": "Fixed step positions on strict Q drafts, pooled descriptively across budgets.",
        "measurement": tables,
        "archived_controls_only": {
            "earlier": {k: v["guarded"] for k, v in summary["earlier"].items()},
            "fiction": {k: v["guarded"]["whole"] for k, v in summary["fiction"].items()},
            "independent_natural_false_acceptance_rate": None,
        },
        "certificates": certificates,
        "assessment": assessment, "inventory_cap": prospective["inventory_cap"],
        "limits": [
            "Only guarded decisions can be reconstructed from votes. Legacy exact bits are frozen inputs.",
            "Missing steps remain in the denominator. Open judgments are displayed separately.",
            "Finite checks concern the supplied paths and small instances. They do not prove theorems.",
            "No independent natural negatives, human ratings, fresh validation or sealed evaluation.",
        ],
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--cell-key", required=True, choices=CELLS)
    cell = parser.parse_args().cell_key
    source = json.loads(os.environ["EXPERIMENT_FOUNDATION_SOURCE_BINDING_JSON"])
    keys = {"result_envelope_schema", "execution_bundle_revision_id", "execution_bundle_revision_hash",
            "run_id", "run_manifest_hash", "run_cell_id", "cell_key", "training_task_spec_id",
            "training_task_spec_hash", "parser_profile_version", "parser_profile_hash"}
    if (set(source) != keys or not all(isinstance(v, str) and v for v in source.values())
            or source["cell_key"] != cell
            or source["result_envelope_schema"] != "ExperimentFoundationProviderResultEnvelope@v1"
            or source["parser_profile_version"] != "scientific_result_parser@v1"):
        raise ValueError("Invalid source binding")
    pins = json.loads((CODE / "pins.json").read_bytes())
    if ".".join(map(str, sys.version_info[:3])) != pins["python_version"]:
        raise ValueError("Unexpected Python runtime")
    for entry in pins["code"]:
        if sha256((CODE / entry["path"]).read_bytes()).hexdigest() != entry["checksum"]:
            raise ValueError("Audit program digest mismatch")
    sys.path.insert(0, str(CODE))
    corpus = read_inputs(pins, "corpus", Path(os.environ["EXPERIMENT_FOUNDATION_INPUT_1_DIR"]))
    reference = read_inputs(pins, "protocol", Path(os.environ["EXPERIMENT_FOUNDATION_INPUT_2_DIR"]))
    report = audit(corpus["anonymous"], reference)
    row = report["measurement"]["Q.both"]
    value = row[CELLS[cell]]["pass"]
    report.update(source=source, pins=pins, primary_passes=value, denominator=row["steps"])
    data = json.dumps(report, ensure_ascii=False, allow_nan=False, sort_keys=True, indent=2).encode() + b"\n"
    payload = {
        "schema_version": "ExperimentFoundationScientificResultPayload@v1",
        "observations": [{
            "observation_key": "paper2_strict_q_steps", "metric_key": "strict_q_passed_steps",
            "split_key": "musique_development_replay", "value": value, "value_type": "number",
            "unit": "steps", "statistic": {"kind": "sum", "sample_size": row["steps"]},
            "uncertainty": {"kind": "none", "reason": "not_required_by_protocol"},
        }],
        "artifacts": [{
            "artifact_key": "paper2_replay", "artifact_kind": "paper2_replay_json",
            "content_hash": "sha256:" + sha256(data).hexdigest(), "byte_size": len(data),
            "media_type": "application/json",
        }],
    }
    out = Path(os.environ["EXPERIMENT_FOUNDATION_OUTPUT_DIR"])
    out.mkdir(parents=True, exist_ok=True)
    with (out / "paper2_replay.json").open("xb") as file:
        file.write(data)
    with (out / "result.json").open("xb") as file:
        file.write(canonical({**source, "outputs": {"scientific_result": payload}}))


if __name__ == "__main__":
    main()
