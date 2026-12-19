export interface ArxivRawPaper {
  id: string; // Clean arXiv ID without version suffix, e.g. "2612.12345"
  title: string;
  summary: string;
  publishedAt: string; // ISO string
  authors: string[];
  categories: string[];
  githubRepo?: string;
  projectPage?: string;
  comment?: string;
  topicBucket: "aiot_iot" | "edge_tinyml" | "frontier_hw";
}

export const MAX_ARXIV_FRONTIER_PAPERS = 8;

const ARXIV_QUERIES: Array<{
  bucket: ArxivRawPaper["topicBucket"];
  query: string;
  maxResults: number;
}> = [
  {
    bucket: "aiot_iot",
    query:
      '(ti:"AIoT" OR ti:"IoT" OR ti:"Internet of Things" OR ti:"IIoT" OR ti:"Smart Sensor" OR ti:"Sensor Network" OR abs:"AIoT" OR abs:"Internet of Things") AND (cat:cs.NI OR cat:cs.AR OR cat:cs.SY OR cat:cs.AI OR cat:cs.LG OR cat:eess.SP OR cat:eess.SY)',
    maxResults: 25,
  },
  {
    bucket: "edge_tinyml",
    query:
      '(ti:"Edge AI" OR ti:"TinyML" OR ti:"On-Device" OR ti:"Microcontroller" OR ti:"Wearable" OR ti:"Embedded AI" OR abs:"TinyML" OR abs:"microcontroller") AND (cat:cs.AR OR cat:cs.LG OR cat:cs.AI OR cat:cs.SY OR cat:eess.SP OR cat:cs.DC)',
    maxResults: 20,
  },
  {
    bucket: "frontier_hw",
    query:
      '(ti:"6G" OR ti:"Brain-Computer Interface" OR ti:"Neuromorphic" OR ti:"Quantum Computing" OR ti:"Photonic" OR ti:"Digital Twin" OR ti:"Autonomous Drone" OR ti:"Humanoid Robot") AND (cat:cs.RO OR cat:cs.NI OR cat:cs.ET OR cat:cs.SY OR cat:quant-ph OR cat:cs.AI OR cat:eess.SY)',
    maxResults: 20,
  },
];

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeArxivId(rawIdOrUrl: string): string {
  const trimmed = rawIdOrUrl.trim();
  const match = trimmed.match(/arxiv\.org\/abs\/([^\s?#]+)/i);
  const rawId = match ? match[1] : trimmed;
  // Strip version suffix like v1, v2
  return rawId.replace(/v\d+$/i, "");
}

export function extractGithubUrlFromText(text: string): string | undefined {
  const match = text.match(/https?:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+/i);
  if (!match) return undefined;
  return match[0].replace(/[.,;)\]]+$/, "");
}

export function parseArxivAtomFeed(
  xml: string,
  bucket: ArxivRawPaper["topicBucket"]
): ArxivRawPaper[] {
  const entries: ArxivRawPaper[] = [];
  const entryRegex = /<entry>([\s\S]*?)<\/entry>/gi;
  let match: RegExpExecArray | null;

  while ((match = entryRegex.exec(xml)) !== null) {
    const block = match[1];
    const idMatch = block.match(/<id>([\s\S]*?)<\/id>/i);
    const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/i);
    const summaryMatch = block.match(/<summary>([\s\S]*?)<\/summary>/i);
    const publishedMatch = block.match(/<published>([\s\S]*?)<\/published>/i);
    const commentMatch = block.match(/<arxiv:comment[^>]*>([\s\S]*?)<\/arxiv:comment>/i);

    if (!idMatch || !titleMatch || !summaryMatch) continue;

    const id = normalizeArxivId(idMatch[1]);
    // Accept modern arXiv IDs (YYMM.NNNNN)
    if (!/^\d{4}\.\d{4,5}$/.test(id)) continue;

    const title = decodeXmlEntities(titleMatch[1]);
    const summary = decodeXmlEntities(summaryMatch[1]);
    const publishedAt = publishedMatch ? publishedMatch[1].trim() : new Date().toISOString();
    const comment = commentMatch ? decodeXmlEntities(commentMatch[1]) : undefined;

    const authors: string[] = [];
    const authorRegex = /<author>\s*<name>([\s\S]*?)<\/name>[\s\S]*?<\/author>/gi;
    let authorMatch: RegExpExecArray | null;
    while ((authorMatch = authorRegex.exec(block)) !== null) {
      const name = decodeXmlEntities(authorMatch[1]);
      if (name) authors.push(name);
    }

    const categories: string[] = [];
    const catRegex = /<category[^>]*term="([^"]+)"/gi;
    let catMatch: RegExpExecArray | null;
    while ((catMatch = catRegex.exec(block)) !== null) {
      if (catMatch[1]) categories.push(catMatch[1]);
    }

    const githubRepo = extractGithubUrlFromText(`${comment || ""} ${summary}`);

    entries.push({
      id,
      title,
      summary,
      publishedAt,
      authors: authors.slice(0, 6),
      categories,
      githubRepo,
      comment,
      topicBucket: bucket,
    });
  }

  return entries;
}

const HIGH_SIGNAL_TITLE_PATTERNS: Array<{ re: RegExp; weight: number }> = [
  { re: /\b(aiot|iot|iiot|internet of things)\b/i, weight: 5 },
  { re: /\b(edge ai|tinyml|on-device|microcontroller|mcu|esp32|fpga|asic)\b/i, weight: 4 },
  { re: /\b(wearable|smart sensor|sensor network|digital twin|cyber-physical)\b/i, weight: 3.5 },
  { re: /\b(6g|neuromorphic|brain-computer interface|bci|photonic|quantum)\b/i, weight: 3.5 },
  { re: /\b(humanoid|autonomous drone|uav|embodied|robot)\b/i, weight: 2.5 },
  { re: /\b(real-time|low-power|ultra-low|energy-efficient|hardware-aware)\b/i, weight: 1.5 },
];

export function scoreArxivFrontierPaper(paper: ArxivRawPaper): number {
  let score = 0;
  for (const { re, weight } of HIGH_SIGNAL_TITLE_PATTERNS) {
    if (re.test(paper.title)) {
      score += weight;
    } else if (re.test(paper.summary)) {
      score += weight * 0.35;
    }
  }
  if (paper.githubRepo) {
    score += 3; // Strongly reward papers with open-source code
  }
  if (paper.topicBucket === "aiot_iot") {
    score += 1.5; // Prioritize core AIoT / IoT focus
  }
  return Number(score.toFixed(2));
}

export function curateArxivFrontierPapers(
  candidates: ArxivRawPaper[],
  existingIds: Set<string>,
  maxPapers = MAX_ARXIV_FRONTIER_PAPERS
): ArxivRawPaper[] {
  // Deduplicate by arXiv ID, keeping the highest-scored candidate
  const byId = new Map<string, { paper: ArxivRawPaper; score: number }>();
  for (const paper of candidates) {
    if (existingIds.has(paper.id)) continue;
    const score = scoreArxivFrontierPaper(paper);
    if (score < 2) continue; // Filter out weak incidental matches
    const prev = byId.get(paper.id);
    if (!prev || score > prev.score) {
      byId.set(paper.id, { paper, score });
    }
  }

  const ranked = Array.from(byId.values()).sort(
    (a, b) =>
      b.score - a.score || b.paper.publishedAt.localeCompare(a.paper.publishedAt)
  );

  // Enforce topic balance across the 3 buckets so AIoT/IoT + Edge + Frontier all get represented
  const bucketCaps: Record<ArxivRawPaper["topicBucket"], number> = {
    aiot_iot: Math.ceil(maxPapers * 0.5), // up to 4
    edge_tinyml: Math.ceil(maxPapers * 0.375), // up to 3
    frontier_hw: Math.ceil(maxPapers * 0.375), // up to 3
  };
  const bucketCounts: Record<ArxivRawPaper["topicBucket"], number> = {
    aiot_iot: 0,
    edge_tinyml: 0,
    frontier_hw: 0,
  };

  const selected: ArxivRawPaper[] = [];
  const overflow: ArxivRawPaper[] = [];

  for (const { paper } of ranked) {
    if (selected.length >= maxPapers) break;
    if (bucketCounts[paper.topicBucket] < bucketCaps[paper.topicBucket]) {
      selected.push(paper);
      bucketCounts[paper.topicBucket]++;
    } else {
      overflow.push(paper);
    }
  }

  // Fill any remaining slots if one bucket had fewer results
  for (const paper of overflow) {
    if (selected.length >= maxPapers) break;
    selected.push(paper);
  }

  return selected;
}

export async function fetchArxivFrontierPapers(
  existingIds: Set<string>,
  maxPapers = MAX_ARXIV_FRONTIER_PAPERS
): Promise<ArxivRawPaper[]> {
  const allCandidates: ArxivRawPaper[] = [];
  const maxAttempts = 2;
  const timeoutMs = 18_000;

  for (let i = 0; i < ARXIV_QUERIES.length; i++) {
    const { bucket, query, maxResults } = ARXIV_QUERIES[i];
    const url = `https://export.arxiv.org/api/query?search_query=${encodeURIComponent(
      query
    )}&sortBy=submittedDate&sortOrder=descending&max_results=${maxResults}`;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const res = await fetch(url, {
          headers: {
            "User-Agent": "RepoRadar-PaperSync/2.0 (AIoT & Frontier Tech Digest)",
            Accept: "application/atom+xml, application/xml, text/xml",
          },
          signal: controller.signal,
        });
        if (res.ok) {
          const xml = await res.text();
          const parsed = parseArxivAtomFeed(xml, bucket);
          allCandidates.push(...parsed);
          break;
        }
        console.warn(
          `arXiv API (${bucket}) attempt ${attempt}/${maxAttempts} returned ${res.status}`
        );
        if (res.status < 500 && res.status !== 429) {
          break;
        }
      } catch (error) {
        console.warn(
          `Error fetching arXiv (${bucket}) attempt ${attempt}/${maxAttempts}:`,
          error instanceof Error ? error.message : String(error)
        );
      } finally {
        clearTimeout(timer);
      }

      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 3500));
      }
    }

    // Respect arXiv API rate-limit guidelines (3s between requests)
    if (i < ARXIV_QUERIES.length - 1) {
      await new Promise((r) => setTimeout(r, 3000));
    }
  }

  return curateArxivFrontierPapers(allCandidates, existingIds, maxPapers);
}
