#!/usr/bin/env python3
"""
DeltaTrack diff service — stdin/stdout bridge for BillTrax Node.js pipeline.

Input  (stdin):  JSON {"from_xml": "...", "to_xml": "..."}
Output (stdout): JSON array of diff items compatible with BillTrax section_diff_items schema

Called by src/lib/python-diff.ts as a child process. Never runs in the browser.
"""

import difflib
import json
import os
import sys
import tempfile
from pathlib import Path

# Add DeltaTrack to path
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "submodules", "DeltaTrack"))

from bill_tree import normalize_bill
from diff_bill import (
    BillDiff,
    NodeDiff,
    compute_financial_change,
    diff_bills,
    financial_change_to_dict,
)

# Skip word-seg precompute for bodies larger than this — falls back to client-side
BODY_CAP = 30_000


def word_diff_spans(old_text: str, new_text: str) -> list[dict] | None:
    """
    Produce [{type: same|add|remove, text: str}] spans from two texts.
    Returns None when texts are too dissimilar (< 40%) — caller shows stacked display.
    Uses SequenceMatcher.get_opcodes() for opcode-aligned word diff (superior to LCS backtrack).
    """
    ow = old_text.split()
    nw = new_text.split()
    if not ow and not nw:
        return []

    sm = difflib.SequenceMatcher(None, ow, nw, autojunk=False)
    # Fast bail: upper bound checks before full ratio()
    if sm.real_quick_ratio() < 0.4:
        return None
    if sm.quick_ratio() < 0.4:
        return None
    if sm.ratio() < 0.4:
        return None

    spans: list[dict] = []
    for op, i1, i2, j1, j2 in sm.get_opcodes():
        if op == "equal":
            spans.append({"type": "same", "text": " ".join(ow[i1:i2])})
        elif op == "replace":
            spans.append({"type": "remove", "text": " ".join(ow[i1:i2])})
            spans.append({"type": "add", "text": " ".join(nw[j1:j2])})
        elif op == "delete":
            spans.append({"type": "remove", "text": " ".join(ow[i1:i2])})
        elif op == "insert":
            spans.append({"type": "add", "text": " ".join(nw[j1:j2])})

    return spans


def build_item(change: "NodeDiff") -> dict:
    """Convert a NodeDiff to a BillTrax-compatible diff item dict."""
    old_text = change.old_text or ""
    new_text = change.new_text or ""

    heading = ""
    if change.match_path:
        heading = change.match_path[-1]

    item: dict = {
        "op": change.change_type,
        "similarity": None,
        "matchPath": list(change.match_path),
        "displayPathOld": list(change.display_path_old or []),
        "displayPathNew": list(change.display_path_new or []),
        "heading": heading,
        "sectionNumber": change.section_number or "",
        "oldText": old_text or None,
        "newText": new_text or None,
        "wordSegments": None,
        "financial": None,
    }

    if change.change_type in ("modified", "moved") and old_text and new_text:
        # Compute similarity (mirrors TypeScript textSimilarity)
        sm = difflib.SequenceMatcher(None, old_text.split(), new_text.split(), autojunk=False)
        item["similarity"] = round(sm.ratio(), 4)

        # Word segments (skipped for outlier sections > BODY_CAP)
        if len(old_text) <= BODY_CAP and len(new_text) <= BODY_CAP:
            item["wordSegments"] = word_diff_spans(old_text, new_text)

        # Financial
        fc = compute_financial_change(old_text, new_text)
        if fc and fc.amounts_changed:
            item["financial"] = financial_change_to_dict(fc)

    elif change.change_type in ("added", "removed"):
        # Financial extraction for single-side changes
        text = new_text or old_text
        fc = compute_financial_change(
            old_text if change.change_type == "removed" else None,
            new_text if change.change_type == "added" else None,
        )
        if fc and (fc.old_amounts or fc.new_amounts):
            item["financial"] = financial_change_to_dict(fc)

    return item


def parse_xml_string(xml_str: str) -> "BillTree":  # type: ignore[name-defined]
    """Write xml_str to a temp file, parse with normalize_bill, clean up."""
    with tempfile.NamedTemporaryFile(suffix=".xml", mode="wb", delete=False) as f:
        f.write(xml_str.encode("utf-8"))
        tmp = Path(f.name)
    try:
        return normalize_bill(tmp)
    finally:
        tmp.unlink(missing_ok=True)


def run(from_xml: str, to_xml: str) -> list[dict]:
    old_tree = parse_xml_string(from_xml)
    new_tree = parse_xml_string(to_xml)
    diff: BillDiff = diff_bills(old_tree, new_tree)
    return [build_item(c) for c in diff.changes]


def main() -> None:
    try:
        data = json.loads(sys.stdin.buffer.read())
        result = run(data["from_xml"], data["to_xml"])
        sys.stdout.write(json.dumps(result, ensure_ascii=False))
    except Exception as e:
        sys.stderr.write(f"diff_service error: {e}\n")
        sys.exit(1)


if __name__ == "__main__":
    main()
