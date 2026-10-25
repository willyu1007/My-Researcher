#!/usr/bin/env python3
"""Frozen AG News zero-shot/LoRA comparison. Imports for GPU work stay inside run_model."""
from __future__ import annotations

import argparse
import importlib.metadata
import json
import os
from pathlib import Path
import random
import re
import unicodedata

SEED = 42
TRAIN_ROWS = 2_000
TEST_ROWS = 1_000
LABELS = ("World", "Sports", "Business", "Sci/Tech")
CELL_TABLE = {"base-zero-shot": None, "lora-r8": 8}
PARSER_PROFILE_VERSION = "scientific_result_parser@v1"
PARSER_PROFILE_HASH = "sha256:96f287cdaf36ceb92df971a9b917f183423bd13d7045fda32445ed68b52ab519"
RESULT_ENVELOPE_SCHEMA = "ExperimentFoundationProviderResultEnvelope@v1"
SCIENTIFIC_RESULT_SCHEMA = "ExperimentFoundationScientificResultPayload@v1"
OBSERVATION_KEY = "ag_news_test_exact_match_accuracy_ppm"
MAX_NEW_TOKENS = 8
MAX_SEQUENCE_LENGTH = 384


def canonical_json(value: object) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)


def validate_binding(binding: object, cell_key: str) -> dict:
    if not isinstance(binding, dict):
        raise ValueError("source binding must be an object")
    constants = {"result_envelope_schema": RESULT_ENVELOPE_SCHEMA,
                 "parser_profile_version": PARSER_PROFILE_VERSION,
                 "parser_profile_hash": PARSER_PROFILE_HASH, "cell_key": cell_key}
    ids = ("execution_bundle_revision_id", "run_id", "run_cell_id", "training_task_spec_id")
    hashes = ("execution_bundle_revision_hash", "run_manifest_hash", "training_task_spec_hash")
    if set(binding) != set(constants) | set(ids) | set(hashes):
        raise ValueError("source binding fields must match the envelope authority exactly")
    if cell_key not in CELL_TABLE or any(binding[key] != value for key, value in constants.items()):
        raise ValueError("source binding schema, parser or cell mismatch")
    if any(not isinstance(binding[key], str) or not binding[key].strip() for key in ids):
        raise ValueError("source binding ids must be nonempty")
    if any(not isinstance(binding[key], str) or not re.fullmatch(r"sha256:[a-f0-9]{64}", binding[key]) for key in hashes):
        raise ValueError("source binding hash is invalid")
    return dict(binding)


def select_subset(rows: list, count: int) -> list:
    if not 1 <= count <= len(rows):
        raise ValueError("subset size exceeds available rows or is not positive")
    indices = list(range(len(rows)))
    random.Random(SEED).shuffle(indices)
    return [rows[index] for index in indices[:count]]


def normalize_label(text: str) -> str:
    """NFKC, casefold, collapse whitespace, strip surrounding quotes/terminal punctuation.

    Only the entire normalized label is accepted; explanations and aliases are incorrect.
    Internal punctuation (notably the slash in Sci/Tech) is preserved.
    """
    return " ".join(unicodedata.normalize("NFKC", text).casefold().split()).strip(" \"'`.,:;!?")


def parse_label(text: str) -> int | None:
    normalized = normalize_label(text)
    return next((index for index, label in enumerate(LABELS) if normalize_label(label) == normalized), None)


def accuracy_ppm(correct: int, total: int) -> int:
    if type(correct) is not int or type(total) is not int or total <= 0 or not 0 <= correct <= total:
        raise ValueError("invalid accuracy counts")
    return correct * 1_000_000 // total


def build_envelope(binding: dict, *, cell_key: str, correct: int, train_rows: int = TRAIN_ROWS,
                   test_rows: int = TEST_ROWS, library_versions: dict | None = None,
                   smoke: bool = False) -> dict:
    envelope = validate_binding(binding, cell_key)
    if train_rows <= 0 or (not smoke and (train_rows != TRAIN_ROWS or test_rows != TEST_ROWS)):
        raise ValueError("production counts are frozen")
    envelope["outputs"] = {
        "scientific_result": {
            "schema_version": SCIENTIFIC_RESULT_SCHEMA,
            "observations": [{
                "observation_key": OBSERVATION_KEY, "metric_key": "exact_match_accuracy_ppm",
                "split_key": "test", "value": accuracy_ppm(correct, test_rows),
                "value_type": "number", "unit": "ppm",
                "statistic": {"kind": "proportion", "sample_size": test_rows},
                "uncertainty": {"kind": "none", "reason": "not_required_by_protocol"},
            }], "artifacts": [],
        },
        "audit": {"cell_key": cell_key, "train_rows": train_rows, "test_rows": test_rows,
                  "correct": correct, "seed": SEED, "library_versions": library_versions or {},
                  "smoke": smoke},
    }
    return envelope


def load_rows(dataset_dir: Path, split: str) -> list:
    import pyarrow.parquet as parquet

    paths = sorted((dataset_dir / "data").glob(f"{split}-*.parquet"))
    if not paths:
        raise ValueError(f"no {split} parquet files under data/")
    rows = [row for path in paths for row in parquet.read_table(path, columns=["text", "label"]).to_pylist()]
    if any(not isinstance(row["text"], str) or type(row["label"]) is not int or not 0 <= row["label"] < 4 for row in rows):
        raise ValueError("invalid AG News text/label rows")
    return rows


def run_model(model_dir: Path, train: list, test: list, cell_key: str) -> tuple[int, dict]:
    # Mounted inputs are the only model/data authority; never fetch a fallback revision.
    os.environ["HF_HUB_OFFLINE"] = "1"
    os.environ["TRANSFORMERS_OFFLINE"] = "1"
    os.environ["CUBLAS_WORKSPACE_CONFIG"] = ":4096:8"
    import torch
    from transformers import AutoModelForCausalLM, AutoTokenizer, Trainer, TrainingArguments, set_seed

    set_seed(SEED)
    # warn_only: generation may hit kernels without deterministic variants; fixed seeds and greedy decoding still apply.
    torch.use_deterministic_algorithms(True, warn_only=True)
    torch.backends.cudnn.benchmark = False
    torch.backends.cuda.matmul.allow_tf32 = False
    tokenizer = AutoTokenizer.from_pretrained(str(model_dir), local_files_only=True)
    if tokenizer.pad_token_id is None:
        tokenizer.pad_token = tokenizer.eos_token
    device = "cuda" if torch.cuda.is_available() else "cpu"
    model = AutoModelForCausalLM.from_pretrained(
        str(model_dir), local_files_only=True,
        # fp32 weights for both cells: LoRA trains under fp16 autocast, which needs fp32 master weights,
        # and both cells must evaluate at the same precision.
        torch_dtype=torch.float32,
        attn_implementation="eager",
    ).to(device)

    def prompt(text: str) -> str:
        bounded = tokenizer.decode(tokenizer.encode(text, add_special_tokens=False, truncation=True, max_length=192))
        return tokenizer.apply_chat_template([{"role": "user", "content": (
            "Classify this news article. Reply with exactly one label: World, Sports, Business, Sci/Tech.\n"
            f"Article: {bounded}\nLabel:"
        )}], tokenize=False, add_generation_prompt=True)

    if CELL_TABLE[cell_key] is not None:
        from peft import LoraConfig, get_peft_model

        model = get_peft_model(model, LoraConfig(
            r=8, lora_alpha=16, lora_dropout=0.0, bias="none", task_type="CAUSAL_LM",
            target_modules=["q_proj", "k_proj", "v_proj", "o_proj"],
        ))
        examples = []
        for row in train:
            prefix = tokenizer.encode(prompt(row["text"]), add_special_tokens=False)
            target = tokenizer.encode(LABELS[row["label"]] + tokenizer.eos_token, add_special_tokens=False)
            if len(prefix) + len(target) > MAX_SEQUENCE_LENGTH:
                raise ValueError("prompt exceeds frozen sequence limit")
            examples.append({"input_ids": prefix + target, "labels": [-100] * len(prefix) + target})

        def collate(batch: list) -> dict:
            width = max(len(example["input_ids"]) for example in batch)
            return {
                "input_ids": torch.tensor([example["input_ids"] + [tokenizer.pad_token_id] * (width - len(example["input_ids"])) for example in batch]),
                "attention_mask": torch.tensor([[1] * len(example["input_ids"]) + [0] * (width - len(example["input_ids"])) for example in batch]),
                "labels": torch.tensor([example["labels"] + [-100] * (width - len(example["labels"])) for example in batch]),
            }

        Trainer(model=model, train_dataset=examples, data_collator=collate, args=TrainingArguments(
            output_dir=str(Path(os.environ["EXPERIMENT_FOUNDATION_OUTPUT_DIR"]) / "trainer"),
            learning_rate=0.0002, num_train_epochs=1, per_device_train_batch_size=4,
            gradient_accumulation_steps=4, lr_scheduler_type="constant", weight_decay=0.0,
            seed=SEED, data_seed=SEED, fp16=device == "cuda", optim="adamw_torch",
            save_strategy="no", logging_strategy="no", report_to=[], dataloader_num_workers=0,
        )).train()
    model.eval()
    tokenizer.padding_side = "left"
    correct = 0
    with torch.inference_mode():
        for start in range(0, len(test), 8):
            batch = test[start:start + 8]
            encoded = tokenizer([prompt(row["text"]) for row in batch], padding=True, return_tensors="pt", add_special_tokens=False).to(model.device)
            generated = model.generate(**encoded, do_sample=False, num_beams=1,
                                       max_new_tokens=MAX_NEW_TOKENS, pad_token_id=tokenizer.pad_token_id,
                                       eos_token_id=tokenizer.eos_token_id)
            outputs = tokenizer.batch_decode(generated[:, encoded["input_ids"].shape[1]:], skip_special_tokens=True)
            correct += sum(parse_label(output) == row["label"] for output, row in zip(outputs, batch))
    versions = {name: importlib.metadata.version(name) for name in ("torch", "transformers", "peft", "pyarrow", "accelerate", "huggingface-hub")}
    return correct, versions


def parse_arguments(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--cell-key", required=True, choices=sorted(CELL_TABLE))
    parser.add_argument("--local-smoke", action="store_true")
    parser.add_argument("--model-dir", type=Path)
    parser.add_argument("--train-rows", type=int)
    parser.add_argument("--test-rows", type=int)
    args = parser.parse_args(argv)
    overrides = (args.model_dir, args.train_rows, args.test_rows)
    if args.local_smoke:
        if any(value is None for value in overrides) or not 1 <= args.train_rows <= TRAIN_ROWS or not 1 <= args.test_rows <= TEST_ROWS:
            parser.error("--local-smoke requires --model-dir, --train-rows (1..2000), --test-rows (1..1000)")
    elif any(value is not None for value in overrides):
        parser.error("model/count overrides require --local-smoke")
    return args


def main() -> None:
    args = parse_arguments()
    binding = validate_binding(json.loads(os.environ["EXPERIMENT_FOUNDATION_SOURCE_BINDING_JSON"]), args.cell_key)
    dataset_dir = Path(os.environ["EXPERIMENT_FOUNDATION_INPUT_1_DIR"])
    model_dir = args.model_dir if args.local_smoke else Path(os.environ["EXPERIMENT_FOUNDATION_INPUT_2_DIR"])
    train = select_subset(load_rows(dataset_dir, "train"), args.train_rows if args.local_smoke else TRAIN_ROWS)
    test = select_subset(load_rows(dataset_dir, "test"), args.test_rows if args.local_smoke else TEST_ROWS)
    correct, versions = run_model(model_dir, train, test, args.cell_key)
    envelope = build_envelope(binding, cell_key=args.cell_key, correct=correct, train_rows=len(train),
                              test_rows=len(test), library_versions=versions, smoke=args.local_smoke)
    output_dir = Path(os.environ["EXPERIMENT_FOUNDATION_OUTPUT_DIR"])
    output_dir.mkdir(parents=True, exist_ok=True)
    (output_dir / "result.json").write_bytes(canonical_json(envelope).encode("utf-8"))


if __name__ == "__main__":
    main()
