# Auto-update report for v19.9903.0

## Summary
Re-fitted 14 patches.

## Needs maintainer sign-off
- Removed patch `fix_foo.nim`: upstream absorbed it.
  - evidence: `grep -c foo` gives 2
- Gate-loosening entry in `baseline/predicate-consumers.json`.
1. New patch `fix_bar.nim`.

## Not verified live
- claude.ai sidebar anchors

## After merge
- Run the sidebar check on a real install.
