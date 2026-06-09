/**
 * TypeScript port of civic_tech_appropriations_bills/bill_tree.py.
 *
 * Normalizes U.S. bill XML (Congress.gov GPO format) into a flat array of
 * BillSection objects, each representing one content-bearing node.
 *
 * Two path types per node (mirroring the Python BillNode design):
 *   match_path   – normalized (lowercase, no division label) for cross-version pairing
 *   display_path – original case, includes division label for human-readable output
 */

import { DOMParser, type Element as XmlElement, type Node as XmlNode } from "@xmldom/xmldom"

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface BillSection {
  matchPath: string[]
  displayPath: string[]
  tag: string
  elementId: string
  heading: string
  body: string
  sectionNumber: string
  divisionLabel: string
}

// ---------------------------------------------------------------------------
// Text utilities
// ---------------------------------------------------------------------------

const LIST_MARKER_RE = / (?=\((?:[0-9]{1,2}|[a-z]{1,4}|[A-Z])\))/g

function iterText(el: XmlElement): string {
  let out = ""
  function walk(node: XmlNode) {
    if (node.nodeType === 3 /* TEXT_NODE */) {
      out += node.nodeValue ?? ""
    }
    if (node.childNodes) {
      for (let i = 0; i < node.childNodes.length; i++) {
        walk(node.childNodes[i] as XmlNode)
      }
    }
  }
  walk(el as unknown as XmlNode)
  return out
}

function extractTextContent(el: XmlElement): string {
  const raw = iterText(el).replace(/\s+/g, " ").trim()
  return raw.replace(LIST_MARKER_RE, "")
}

function normalizeHeader(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim()
}

function childElements(el: XmlElement): XmlElement[] {
  const out: XmlElement[] = []
  for (let i = 0; i < el.childNodes.length; i++) {
    const n = el.childNodes[i]
    if (n.nodeType === 1 /* ELEMENT_NODE */) out.push(n as XmlElement)
  }
  return out
}

function findChild(el: XmlElement, tag: string): XmlElement | null {
  for (const c of childElements(el)) {
    if (c.tagName === tag) return c
  }
  return null
}

function findDescendant(el: XmlElement, ...path: string[]): XmlElement | null {
  let cur: XmlElement | null = el
  for (const tag of path) {
    if (!cur) return null
    cur = findChild(cur, tag)
  }
  return cur
}

function getHeaderText(el: XmlElement): string {
  const h = findChild(el, "header")
  return h ? extractTextContent(h).trim() : ""
}

function findBillBody(root: XmlElement): XmlElement {
  const body = findChild(root, "legis-body")
  if (body) return body

  const block = findDescendant(root, "engrossed-amendment-body", "amendment", "amendment-block")
  if (block) {
    const nested = findChild(block, "legis-body")
    return nested ?? block
  }

  throw new Error("Could not find bill body in XML")
}

// ---------------------------------------------------------------------------
// Path builder
// ---------------------------------------------------------------------------

function buildPaths(
  titleHeader: string,
  divisionLabel: string,
  major: string | null,
  intermediate: string | null,
  leafHeader: string | null,
): [string[], string[]] {
  const matchParts: string[] = []
  const displayParts: string[] = []

  if (divisionLabel) displayParts.push(divisionLabel)

  if (titleHeader) {
    matchParts.push(normalizeHeader(titleHeader))
    displayParts.push(titleHeader)
  }

  if (major) {
    matchParts.push(normalizeHeader(major))
    displayParts.push(major)
  }

  if (intermediate) {
    matchParts.push(normalizeHeader(intermediate))
    displayParts.push(intermediate)
  }

  if (leafHeader && leafHeader !== major && leafHeader !== intermediate) {
    matchParts.push(normalizeHeader(leafHeader))
    displayParts.push(leafHeader)
  }

  return [matchParts, displayParts]
}

// ---------------------------------------------------------------------------
// Text extractors
// ---------------------------------------------------------------------------

function extractApproText(el: XmlElement): string {
  const parts: string[] = []
  for (const c of childElements(el)) {
    if (c.tagName === "enum" || c.tagName === "header") continue
    const t = extractTextContent(c)
    if (t) parts.push(t)
  }
  return parts.join(" ").trim()
}

function extractSectionText(section: XmlElement): string {
  const textEl = findChild(section, "text")
  const hasSubsections = findChild(section, "subsection") !== null
  if (textEl && !hasSubsections) return extractTextContent(textEl)

  const parts: string[] = []
  for (const c of childElements(section)) {
    if (c.tagName === "enum" || c.tagName === "header") continue
    const t = extractTextContent(c)
    if (t) parts.push(t)
  }
  return parts.join("").trim()
}

// ---------------------------------------------------------------------------
// Appropriations element processing
// ---------------------------------------------------------------------------

const PARENTHETICAL_RE = /^\(.*\)$/

interface ApproCtx {
  major: string | null
  intermediate: string | null
  prevName: string | null
}

function processApproElement(
  child: XmlElement,
  titleHeader: string,
  divisionLabel: string,
  ctx: ApproCtx,
  nodes: BillSection[],
): void {
  const tag = child.tagName

  if (tag === "appropriations-major") {
    ctx.major = getHeaderText(child)
    ctx.intermediate = null
    ctx.prevName = ctx.major

    const body = extractApproText(child)
    if (body) {
      const [mp, dp] = buildPaths(titleHeader, divisionLabel, ctx.major, null, null)
      nodes.push({
        matchPath: mp, displayPath: dp, tag,
        elementId: child.getAttribute("id") ?? "",
        heading: ctx.major ?? "",
        body, sectionNumber: "", divisionLabel,
      })
    }
  } else if (tag === "appropriations-intermediate") {
    const header = getHeaderText(child)
    ctx.intermediate = header

    let effectiveHeader: string | null
    if (header && PARENTHETICAL_RE.test(header)) {
      effectiveHeader = ctx.prevName
    } else {
      if (header) ctx.prevName = header
      effectiveHeader = header
    }

    const body = extractApproText(child)
    if (body) {
      const [mp, dp] = buildPaths(titleHeader, divisionLabel, ctx.major, effectiveHeader, null)
      nodes.push({
        matchPath: mp, displayPath: dp, tag,
        elementId: child.getAttribute("id") ?? "",
        heading: header,
        body, sectionNumber: "", divisionLabel,
      })
    }
  } else if (tag === "appropriations-small") {
    const header = getHeaderText(child)

    let effectiveHeader: string | null
    if (header && PARENTHETICAL_RE.test(header)) {
      effectiveHeader = ctx.prevName
    } else {
      if (header) ctx.prevName = header
      effectiveHeader = header
    }

    const body = extractApproText(child)
    if (body) {
      const [mp, dp] = buildPaths(titleHeader, divisionLabel, ctx.major, ctx.intermediate, effectiveHeader)
      nodes.push({
        matchPath: mp, displayPath: dp, tag,
        elementId: child.getAttribute("id") ?? "",
        heading: header ?? "",
        body, sectionNumber: "", divisionLabel,
      })
    }
  }
}

// ---------------------------------------------------------------------------
// Section element processing
// ---------------------------------------------------------------------------

function processSectionElement(
  section: XmlElement,
  titleHeader: string,
  divisionLabel: string,
  ctx: ApproCtx,
  nodes: BillSection[],
): void {
  const hasApproChildren = childElements(section).some((c) => c.tagName.startsWith("appropriations-"))

  const enumEl = findChild(section, "enum")
  let sectionNum = ""
  if (enumEl?.textContent) {
    sectionNum = `Sec. ${enumEl.textContent.trim().replace(/\.$/, "")}`
  }

  if (hasApproChildren) {
    const textEl = findChild(section, "text")
    if (textEl) {
      const secLabel = sectionNum ? sectionNum.toLowerCase() : ""
      const [mp, dp] = buildPaths(titleHeader, divisionLabel, ctx.major, ctx.intermediate, secLabel)
      nodes.push({
        matchPath: mp, displayPath: dp, tag: "section",
        elementId: section.getAttribute("id") ?? "",
        heading: getHeaderText(section),
        body: extractTextContent(textEl),
        sectionNumber: sectionNum, divisionLabel,
      })
    }

    const secCtx: ApproCtx = { major: ctx.major, intermediate: ctx.intermediate, prevName: ctx.prevName }
    for (const sub of childElements(section)) {
      if (sub.tagName.startsWith("appropriations-")) {
        processApproElement(sub, titleHeader, divisionLabel, secCtx, nodes)
      }
    }
  } else {
    const body = extractSectionText(section)
    if (body) {
      const secLabel = sectionNum ? sectionNum.toLowerCase() : ""
      const [mp, dp] = buildPaths(titleHeader, divisionLabel, ctx.major, ctx.intermediate, secLabel)
      nodes.push({
        matchPath: mp, displayPath: dp, tag: "section",
        elementId: section.getAttribute("id") ?? "",
        heading: getHeaderText(section),
        body, sectionNumber: sectionNum, divisionLabel,
      })
    }
  }
}

// ---------------------------------------------------------------------------
// Structural walker
// ---------------------------------------------------------------------------

const STRUCTURAL_TAGS = new Set(["subtitle", "part", "chapter", "subchapter"])

function walkStructuralChildren(
  parent: XmlElement,
  titleHeader: string,
  divisionLabel: string,
  ctx: ApproCtx,
  nodes: BillSection[],
  inStructuralContainer = false,
): void {
  for (const child of childElements(parent)) {
    const tag = child.tagName

    if (tag.startsWith("appropriations-")) {
      processApproElement(child, titleHeader, divisionLabel, ctx, nodes)
    } else if (tag === "section") {
      processSectionElement(child, titleHeader, divisionLabel, ctx, nodes)
    } else if (STRUCTURAL_TAGS.has(tag)) {
      const containerHeader = getHeaderText(child)

      const savedMajor = ctx.major
      const savedIntermediate = ctx.intermediate
      const savedPrev = ctx.prevName

      let subMajor: string | null
      let subIntermediate: string | null

      if (inStructuralContainer && ctx.major !== null) {
        subMajor = ctx.major
        subIntermediate = ctx.intermediate !== null
          ? `${ctx.intermediate} - ${containerHeader}`
          : containerHeader
      } else {
        subMajor = containerHeader
        subIntermediate = null
      }

      const subCtx: ApproCtx = { major: subMajor, intermediate: subIntermediate, prevName: null }
      walkStructuralChildren(child, titleHeader, divisionLabel, subCtx, nodes, true)

      ctx.major = savedMajor
      ctx.intermediate = savedIntermediate
      ctx.prevName = savedPrev
    }
  }
}

// ---------------------------------------------------------------------------
// Walk functions
// ---------------------------------------------------------------------------

function walkTitle(titleEl: XmlElement, titleHeader: string, divisionLabel: string): BillSection[] {
  const nodes: BillSection[] = []
  const ctx: ApproCtx = { major: null, intermediate: null, prevName: null }
  walkStructuralChildren(titleEl, titleHeader, divisionLabel, ctx, nodes)
  return nodes
}

function walkBodySections(body: XmlElement): BillSection[] {
  const nodes: BillSection[] = []
  for (const child of childElements(body)) {
    if (child.tagName !== "section") continue

    const body_ = extractSectionText(child)
    if (!body_) continue

    const enumEl = findChild(child, "enum")
    let sectionNum = ""
    if (enumEl?.textContent) {
      sectionNum = `Sec. ${enumEl.textContent.trim().replace(/\.$/, "")}`
    }

    const secLabel = sectionNum ? sectionNum.toLowerCase() : ""
    const matchPath = secLabel ? [secLabel] : []
    const displayPath = sectionNum ? [sectionNum] : []

    nodes.push({
      matchPath, displayPath, tag: "section",
      elementId: child.getAttribute("id") ?? "",
      heading: getHeaderText(child),
      body: body_,
      sectionNumber: sectionNum, divisionLabel: "",
    })
  }
  return nodes
}

// ---------------------------------------------------------------------------
// Public entry point
// ---------------------------------------------------------------------------

export function parseBillXml(xml: string): BillSection[] {
  const parser = new DOMParser()
  const doc = parser.parseFromString(xml, "application/xml")
  const root = doc.documentElement as unknown as XmlElement

  const body = findBillBody(root)
  const allNodes: BillSection[] = []

  const divisions = Array.from(body.getElementsByTagName("division")).filter(
    (d) => d.parentNode === body
  ) as XmlElement[]

  if (divisions.length > 0) {
    allNodes.push(...walkBodySections(body))
    for (const div of divisions) {
      const divEnum = findChild(div, "enum")
      const divHeader = findChild(div, "header")
      const divEnumText = divEnum?.textContent?.trim() ?? ""
      const divHeaderText = divHeader ? extractTextContent(divHeader).trim() : ""
      const divisionLabel = divHeaderText
        ? `Division ${divEnumText}: ${divHeaderText}`
        : `Division ${divEnumText}`

      const titles = Array.from(div.getElementsByTagName("title")).filter(
        (t) => t.parentNode === div
      ) as XmlElement[]
      for (const title of titles) {
        allNodes.push(...walkTitle(title, getHeaderText(title), divisionLabel))
      }
    }
    return allNodes
  }

  const titles = Array.from(body.getElementsByTagName("title")).filter(
    (t) => t.parentNode === body
  ) as XmlElement[]

  if (titles.length > 0) {
    allNodes.push(...walkBodySections(body))
    for (const title of titles) {
      allNodes.push(...walkTitle(title, getHeaderText(title), ""))
    }
    return allNodes
  }

  return walkBodySections(body)
}

// ---------------------------------------------------------------------------
// Plain-text fallback
// ---------------------------------------------------------------------------

const SECTION_HEADING_RE = /^(?:SEC(?:TION)?\.?\s+\d+[A-Z]?\.?\s*[-–—]?\s*.+|TITLE\s+[IVX]+\.?\s*.+)$/i

export function normalizeBodyText(text: string): BillSection[] {
  const lines = text.split(/\r?\n/)
  const sections: BillSection[] = []
  let curHeading = ""
  let curBody: string[] = []
  let curNum = ""

  function flush() {
    const body = curBody.join(" ").replace(/\s+/g, " ").trim()
    if (!body && !curHeading) return
    const matchPath = curNum ? [normalizeHeader(curNum)] : curHeading ? [normalizeHeader(curHeading)] : []
    const displayPath = curNum ? [curNum] : curHeading ? [curHeading] : []
    sections.push({
      matchPath, displayPath, tag: "section",
      elementId: "", heading: curHeading, body,
      sectionNumber: curNum, divisionLabel: "",
    })
  }

  for (const line of lines) {
    const trimmed = line.trim()
    if (SECTION_HEADING_RE.test(trimmed)) {
      flush()
      curHeading = trimmed
      curBody = []
      const secMatch = trimmed.match(/^(SEC(?:TION)?\.?\s+\d+[A-Z]?\.?)/i)
      curNum = secMatch ? secMatch[1].toUpperCase() : ""
    } else {
      curBody.push(trimmed)
    }
  }
  flush()

  return sections
}
