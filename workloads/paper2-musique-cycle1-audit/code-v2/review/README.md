# Q2.0 · Independent receipt and display checks

Only for the local research coordinator. These scripts use the pinned Python files in the parent directory. They neither allocate a reader nor send a packet, consult an official answer, run a selector or change the project. Python 3.12.6 and its standard library were used here.

Set `P516_STUDY` to the original `paper2/development/qualification-v2` directory. Run from this source directory. The archived study and the existing workload data pins are required. Keep returns in a private directory outside the checkout. The study's [coordinator notes](/Users/yurui/Desktop/phd-compositional-evidence/paper2/development/independent-review/README.md) give the commands for each stage. Do not give this source directory, those notes, a comparison directory or the study itself to a reader.

```sh
set -euo pipefail
export P516_STUDY="/Users/yurui/Desktop/phd-compositional-evidence/paper2/development/qualification-v2"
python3 -B -m unittest discover -s tests
python3 -B replay_display.py | cmp - "/Users/yurui/Desktop/phd-compositional-evidence/paper2/development/independent-review/display.json"
python3 -B check_display.py "/Users/yurui/Desktop/phd-compositional-evidence/paper2/development/independent-review/display.json"
```

- `locked.py` validates the existing study manifests, reader archives, comparison tools, and row-to-packet assignment. It recomputes the same 24 pairs with the old development inputs and checks the key.
- `intake.py` counts references and supported step bundles. Offsets are tested via the original unique-excerpt parser. Unreadable submissions remain unknown. Whole-sheet identity after key and row sorting flags potential reuse, including differently serialized pilot data. This cannot detect changed wording or authenticate a person. A local hold needs independent human review. It creates no new statistical cutoff.
- `stages.py check INBOX` reads the four expected role files only. `compare INBOX NEW_FIRST [--originals INITIAL_INBOX]` calls the existing `human_round.comparison` and writes a fresh private snapshot with the raw files, prior records when provided, the original comparison, extra denominator counts and a source-only ZIP. Supply the very first versions whenever there were authorized repairs. Keep every intermediate version under separate custody. A snapshot index is a local change check, not a signature. Hold its digest independently. Protect the directories against concurrent modification.
- `release FIRST INDEPENDENT_FILE NEW_SECOND` recomputes the prior comparison and checks the independent pass before creating the comparison ZIP for the adjudicator. `finish FIRST SECOND DECISIONS NEW_FINAL` checks the link, calls the original `human_round.collect_review` in a temporary directory, keeps source bytes, and lists changed record IDs. Free-text rationales and identity must be reviewed separately. The software does not grant any approval. Keep all originals and deviations.
- `handoff.py` creates the two distinct adjudication archives using the existing reader, original instructions and unchanged scoring module. `conclude.py` is for use in the second archive only. It checks every final record and rationale before creating `decisions.jsonl`. Never reuse or overwrite the independent submission.
- `presentation.py` edits an already fixed output. `replay_display.py` passes that output to the unchanged grader and checks the interval identities. `check_display.py` reconstructs the group decisions from the original submissions using sets of character indices. These are retrospective diagnostic controls on the model pilot. The independent adjudication flow does not call these controls.

The test suite uses temporary synthetic texts for the staged exports. Reading the pinned old cases and the historical model drafts is restricted to input verification and retrospective grading. No synthetic return is added to the actual study.
