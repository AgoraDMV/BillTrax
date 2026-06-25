import type { DiffOp } from "./section-diff"

/**
 * Single source of truth for diff-op → brand-token styling.
 *
 * Every diff renderer (BillDetailClient's SectionDiffView and the embedded
 * SectionDiffEmbed compare view) consumes this map, so op colors can't drift
 * apart again. Colors are always brand CSS-variable tokens (defined in
 * globals.css :root and mapped in tailwind.config.ts), never raw Tailwind
 * palette like `green-50` / `amber-400`.
 *
 * Card vs chip are intentionally different intensities:
 *   - card: saturated `*-foreground` left rail + faint `*-surface` fill, so long
 *     body text keeps contrast (the full token is too heavy behind paragraphs).
 *   - chip: full base token + `*-foreground` text, right for short bold labels.
 * `text` is the saturated foreground color for an op label rendered on its own.
 */
export interface DiffOpStyle {
  /** Section-card chrome: saturated left rail + faint surface fill. */
  card: string
  /** Inline badge / summary chip: full token background + saturated foreground. */
  chip: string
  /** Foreground color class for a standalone op label (e.g. the card heading). */
  text: string
  /** Human-readable label. */
  label: string
}

export const DIFF_OP_STYLE: Record<DiffOp, DiffOpStyle> = {
  added: {
    card: "border-l-4 border-l-diff-add-foreground bg-diff-add-surface",
    chip: "bg-diff-add text-diff-add-foreground",
    text: "text-diff-add-foreground",
    label: "Added",
  },
  removed: {
    card: "border-l-4 border-l-diff-remove-foreground bg-diff-remove-surface",
    chip: "bg-diff-remove text-diff-remove-foreground",
    text: "text-diff-remove-foreground",
    label: "Removed",
  },
  modified: {
    card: "border-l-4 border-l-diff-modified-foreground bg-diff-modified-surface",
    chip: "bg-diff-modified text-diff-modified-foreground",
    text: "text-diff-modified-foreground",
    label: "Modified",
  },
  moved: {
    card: "border-l-4 border-l-diff-moved-foreground bg-diff-moved-surface",
    chip: "bg-diff-moved text-diff-moved-foreground",
    text: "text-diff-moved-foreground",
    label: "Moved",
  },
  unchanged: {
    card: "border-border bg-card",
    chip: "bg-secondary text-secondary-foreground",
    text: "text-muted-foreground",
    label: "Unchanged",
  },
}
