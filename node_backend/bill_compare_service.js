const CONGRESS_API_BASE = "https://api.congress.gov/v3";

const STAGE_RULES = [
  { stage: "introduced", matchers: ["introduced"] },
  { stage: "reported", matchers: ["reported"] },
  { stage: "engrossed", matchers: ["engrossed"] },
  { stage: "passed", matchers: ["passed"] },
  { stage: "calendar", matchers: ["placed on calendar", "calendar"] },
  { stage: "referred", matchers: ["referred"] },
  { stage: "enrolled", matchers: ["enrolled"] },
  { stage: "public-law", matchers: ["public law"] },
];

function getApiKey() {
  const key = process.env.CONGRESS_API_KEY || "DEMO_KEY";
  if (key === "DEMO_KEY") {
    console.warn(
      "WARNING: Using DEMO_KEY (30 req/hr). Set CONGRESS_API_KEY for higher throughput."
    );
  }
  return key;
}

function slugifyVersionType(versionType = "") {
  return versionType.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function inferStage(versionType = "") {
  const type = versionType.toLowerCase();
  for (const rule of STAGE_RULES) {
    if (rule.matchers.some((matcher) => type.includes(matcher))) {
      return rule.stage;
    }
  }
  return "other";
}

async function congressApiGet(path, params = {}) {
  const apiKey = getApiKey();
  const url = new URL(`${CONGRESS_API_BASE}${path}`);

  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) {
      url.searchParams.set(key, String(value));
    }
  }

  url.searchParams.set("api_key", apiKey);
  url.searchParams.set("format", "json");

  let lastError;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await fetch(url);
    if (response.status === 429) {
      await sleep(1000 * Math.pow(2, attempt));
      continue;
    }
    if (response.status >= 500) {
      await sleep(300 * Math.pow(2, attempt));
      continue;
    }
    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Congress API request failed (${response.status}): ${body}`);
    }
    return response.json();
  }

  throw new Error(lastError || "Congress API request failed after retries.");
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function chooseDownloadFormat(formats = []) {
  const preferred = ["Formatted Text", "Formatted XML", "PDF"];
  for (const type of preferred) {
    const match = formats.find((f) => f.type === type && f.url);
    if (match) {
      return match;
    }
  }
  return null;
}

function normalizeVersion(version) {
  const selectedFormat = chooseDownloadFormat(version.formats || []);
  return {
    type: version.type || "Unknown",
    typeSlug: slugifyVersionType(version.type || "unknown"),
    date: version.date || null,
    stage: inferStage(version.type || ""),
    selectedFormat: selectedFormat?.type || null,
    selectedUrl: selectedFormat?.url || null,
    formats: version.formats || [],
  };
}

function sortVersions(versions) {
  const maxDate = versions
    .map((v) => v.date)
    .filter(Boolean)
    .sort()
    .at(-1);

  versions.sort((a, b) => {
    const aDate = a.date || maxDate || "";
    const bDate = b.date || maxDate || "";
    if (aDate !== bDate) return aDate.localeCompare(bDate);
    return a.type.localeCompare(b.type);
  });

  return versions.map((v, index) => ({ ...v, index: index + 1 }));
}

export async function fetchBillVersions(congress, billType, billNumber) {
  const data = await congressApiGet(`/bill/${congress}/${billType}/${billNumber}/text`);
  const versions = (data.textVersions || []).map(normalizeVersion);
  return sortVersions(versions);
}

async function downloadVersionBody(version) {
  if (!version.selectedUrl) {
    throw new Error(`No downloadable format URL for version "${version.type}".`);
  }

  const response = await fetch(version.selectedUrl);
  if (!response.ok) {
    throw new Error(
      `Failed downloading ${version.type} (${response.status}): ${await response.text()}`
    );
  }

  const raw = await response.text();
  return version.selectedFormat === "Formatted XML" ? xmlToPlainText(raw) : raw;
}

function xmlToPlainText(xml) {
  return xml
    .replace(/<\?xml[\s\S]*?\?>/g, " ")
    .replace(/<!DOCTYPE[\s\S]*?>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function splitIntoSections(text) {
  const clean = text.replace(/\r/g, "\n");
  const sections = [];

  // Keep heading text attached to each section by splitting on SEC. markers.
  const pattern = /(?=SEC\.\s+\d+[A-Z0-9\-]*\.)/gi;
  const chunks = clean.split(pattern).map((chunk) => chunk.trim()).filter(Boolean);

  if (chunks.length <= 1) {
    return [{ key: "document", heading: "Entire document", body: clean }];
  }

  for (const chunk of chunks) {
    const headerMatch = chunk.match(/^SEC\.\s+([A-Z0-9\-]+)\.\s*(.*)$/is);
    if (!headerMatch) continue;
    const secId = headerMatch[1];
    const remainder = headerMatch[2] || "";
    const heading = remainder.split("\n")[0]?.slice(0, 160) || `Section ${secId}`;
    sections.push({
      key: `SEC-${secId}`,
      heading: heading.trim(),
      body: chunk,
    });
  }

  return sections.length > 0
    ? sections
    : [{ key: "document", heading: "Entire document", body: clean }];
}

function tokenize(text) {
  return (text.toLowerCase().match(/[a-z0-9$]+/g) || []).filter(Boolean);
}

function jaccardSimilarity(aTokens, bTokens) {
  const a = new Set(aTokens);
  const b = new Set(bTokens);
  if (!a.size && !b.size) return 1;
  const intersection = [...a].filter((token) => b.has(token)).length;
  const union = new Set([...a, ...b]).size;
  return union === 0 ? 0 : intersection / union;
}

function compareSections(oldSections, newSections) {
  const oldByKey = new Map(oldSections.map((s) => [s.key, s]));
  const newByKey = new Map(newSections.map((s) => [s.key, s]));

  const added = [];
  const removed = [];
  const modified = [];
  const unchanged = [];

  for (const [key, oldSection] of oldByKey.entries()) {
    const newSection = newByKey.get(key);
    if (!newSection) {
      removed.push({ key, heading: oldSection.heading });
      continue;
    }

    if (oldSection.body === newSection.body) {
      unchanged.push({ key, heading: newSection.heading });
      continue;
    }

    const similarity = jaccardSimilarity(tokenize(oldSection.body), tokenize(newSection.body));
    modified.push({
      key,
      heading: newSection.heading,
      similarity: Number(similarity.toFixed(4)),
    });
  }

  for (const [key, newSection] of newByKey.entries()) {
    if (!oldByKey.has(key)) {
      added.push({ key, heading: newSection.heading });
    }
  }

  return { added, removed, modified, unchanged };
}

function summarizeComparison(sectionDiff, oldVersion, newVersion) {
  const scoreDenominator =
    sectionDiff.modified.length +
    sectionDiff.added.length +
    sectionDiff.removed.length +
    sectionDiff.unchanged.length;

  const stabilityScore =
    scoreDenominator === 0
      ? 1
      : Number((sectionDiff.unchanged.length / scoreDenominator).toFixed(4));

  return {
    from: {
      index: oldVersion.index,
      type: oldVersion.type,
      stage: oldVersion.stage,
      date: oldVersion.date,
    },
    to: {
      index: newVersion.index,
      type: newVersion.type,
      stage: newVersion.stage,
      date: newVersion.date,
    },
    counts: {
      added: sectionDiff.added.length,
      removed: sectionDiff.removed.length,
      modified: sectionDiff.modified.length,
      unchanged: sectionDiff.unchanged.length,
    },
    stabilityScore,
    sections: sectionDiff,
  };
}

function findVersion(versions, query) {
  if (query == null) return null;
  const numeric = Number(query);
  if (!Number.isNaN(numeric)) {
    return versions.find((v) => v.index === numeric) || null;
  }

  const normalized = slugifyVersionType(String(query));
  return versions.find((v) => v.typeSlug === normalized) || null;
}

export async function compareBillVersions({
  congress,
  billType,
  billNumber,
  fromVersion,
  toVersion,
}) {
  const versions = await fetchBillVersions(congress, billType, billNumber);
  const oldVersion = findVersion(versions, fromVersion);
  const newVersion = findVersion(versions, toVersion);

  if (!oldVersion) {
    throw new Error(`Could not resolve fromVersion "${fromVersion}".`);
  }
  if (!newVersion) {
    throw new Error(`Could not resolve toVersion "${toVersion}".`);
  }
  if (oldVersion.index >= newVersion.index) {
    throw new Error("fromVersion must be earlier than toVersion.");
  }

  const [oldBody, newBody] = await Promise.all([
    downloadVersionBody(oldVersion),
    downloadVersionBody(newVersion),
  ]);

  const sectionDiff = compareSections(splitIntoSections(oldBody), splitIntoSections(newBody));
  return summarizeComparison(sectionDiff, oldVersion, newVersion);
}

export async function compareAdjacentLegislativeStages({
  congress,
  billType,
  billNumber,
}) {
  const versions = await fetchBillVersions(congress, billType, billNumber);
  const comparisons = [];

  for (let i = 1; i < versions.length; i += 1) {
    const oldVersion = versions[i - 1];
    const newVersion = versions[i];
    const summary = await compareBillVersions({
      congress,
      billType,
      billNumber,
      fromVersion: oldVersion.index,
      toVersion: newVersion.index,
    });
    comparisons.push(summary);
  }

  return {
    bill: {
      congress: Number(congress),
      billType: String(billType).toLowerCase(),
      billNumber: Number(billNumber),
    },
    totalVersions: versions.length,
    comparisons,
  };
}
