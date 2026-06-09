// Heuristic parser for committee report text.
// Appropriations reports use consistent agency header patterns.

const AGENCY_HEADER = /^([A-Z][A-Z\s,()&/'-]{4,})\s*$/m

const KNOWN_PATTERNS = [
  /^(DEPARTMENT OF [A-Z\s,&'-]+)$/m,
  /^(OFFICE OF [A-Z\s,&'-]+)$/m,
  /^(BUREAU OF [A-Z\s,&'-]+)$/m,
  /^(AGENCY FOR [A-Z\s,&'-]+)$/m,
  /^(NATIONAL [A-Z\s,&'-]+ (ADMINISTRATION|AGENCY|FOUNDATION|INSTITUTE|SERVICE|COUNCIL))$/m,
  /^(CORPS OF [A-Z\s,&'-]+)$/m,
  /^(UNITED STATES [A-Z\s,&'-]+)$/m,
  /^(FOOD AND [A-Z\s,&'-]+)$/m,
  /^(GENERAL SERVICES [A-Z\s,&'-]+)$/m,
  /^(SMALL BUSINESS [A-Z\s,&'-]+)$/m,
  /^(ENVIRONMENTAL [A-Z\s,&'-]+)$/m,
  /^(FEDERAL [A-Z\s,&'-]+ (AGENCY|COMMISSION|BOARD|AUTHORITY))$/m,
]

function isAgencyHeader(line: string): boolean {
  const trimmed = line.trim()
  if (trimmed.length < 5 || trimmed.length > 100) return false
  if (KNOWN_PATTERNS.some((p) => p.test(trimmed))) return true
  // All-caps line of 5+ words that looks like an org name
  if (/^[A-Z][A-Z\s,()&/'-]+$/.test(trimmed) && trimmed.split(/\s+/).length >= 2) return true
  return AGENCY_HEADER.test(trimmed)
}

export function parseAgencyBlocks(
  text: string
): { agencyLabel: string; body: string }[] {
  const lines = text.split("\n")
  const blocks: { agencyLabel: string; body: string }[] = []
  let currentLabel: string | null = null
  let currentLines: string[] = []

  for (const line of lines) {
    if (isAgencyHeader(line)) {
      if (currentLabel && currentLines.join("\n").trim()) {
        blocks.push({
          agencyLabel: currentLabel,
          body: currentLines.join("\n").trim(),
        })
      }
      currentLabel = line.trim()
      currentLines = []
    } else {
      currentLines.push(line)
    }
  }

  if (currentLabel && currentLines.join("\n").trim()) {
    blocks.push({
      agencyLabel: currentLabel,
      body: currentLines.join("\n").trim(),
    })
  }

  // If no agency headers found, return the entire text as one block
  if (blocks.length === 0 && text.trim()) {
    return [{ agencyLabel: "Full Report", body: text.trim() }]
  }

  return blocks
}
