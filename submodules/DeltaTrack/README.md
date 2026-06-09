# DeltaTrack — Bill Diff Engine

Structural diff engine for U.S. Congressional bill XML.
Canonical source: https://github.com/AgoraDMV/civic_tech_appropriations_bills

Vendored into BillTrax as `submodules/DeltaTrack/`.
Do not edit files here directly — changes belong in the upstream repo.

Core modules:
- `bill_tree.py` — XML → flat BillNode list (division-aware)
- `diff_bill.py`  — section matching, move detection, financial extraction
- `formatters/`   — HTML and text rendering helpers
