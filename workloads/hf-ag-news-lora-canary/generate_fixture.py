"""Regenerate the committed, synthetic result fixture; never loads a model or dataset."""
from pathlib import Path
from entrypoint import PARSER_PROFILE_HASH, PARSER_PROFILE_VERSION, RESULT_ENVELOPE_SCHEMA, build_envelope, canonical_json


def fixture() -> bytes:
    binding = {
        "result_envelope_schema": RESULT_ENVELOPE_SCHEMA,
        "execution_bundle_revision_id": "fixture-bundle-revision",
        "execution_bundle_revision_hash": "sha256:" + "a" * 64,
        "run_id": "fixture-run", "run_manifest_hash": "sha256:" + "b" * 64,
        "run_cell_id": "fixture-cell", "cell_key": "base-zero-shot",
        "training_task_spec_id": "fixture-task", "training_task_spec_hash": "sha256:" + "c" * 64,
        "parser_profile_version": PARSER_PROFILE_VERSION, "parser_profile_hash": PARSER_PROFILE_HASH,
    }
    return canonical_json(build_envelope(binding, cell_key="base-zero-shot", correct=750,
                                         library_versions={"fixture": "synthetic@v1"})).encode("utf-8")


if __name__ == "__main__":
    Path(__file__).with_name("result.fixture.json").write_bytes(fixture())
