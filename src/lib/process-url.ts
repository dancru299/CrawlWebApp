import {
  extractJsonLdCandidate,
  extractPageMeta,
  extractRepeatedPatternCandidate,
  parseHtml,
} from "@/lib/extract";
import { generateMockDataset, inferDatasetType } from "@/lib/mock";
import { type FetchPageResult, type ProcessRequest, type ProcessResult } from "@/lib/types";
import { clamp, deriveSchema, normalizeUrl } from "@/lib/utils";

const FETCH_TIMEOUT_MS = 4500;
const PROCESS_BUDGET_MS = 8000;

export async function processUrl(input: ProcessRequest): Promise<ProcessResult> {
  const startedAt = Date.now();
  const requestedMode = input.mode ?? "auto";
  const normalizedUrl = normalizeUrl(input.url);
  const recordCount = clamp(input.recordCount ?? 12, 3, 50);
  const reasons: string[] = [];
  let htmlFetched = false;
  let jsonLdFound = false;
  let repeatedPatternFound = false;

  if (requestedMode === "mock") {
    const fetched = await tryFetchPage(normalizedUrl);
    htmlFetched = Boolean(fetched);
    const title = fetched?.title ?? normalizedUrl;
    const description = fetched?.description ?? "";
    const type = inferDatasetType({ title, description, url: normalizedUrl });
    const dataset = generateMockDataset({
      type,
      title,
      url: normalizedUrl,
      recordCount,
    });

    reasons.push("Mock mode requested.");
    if (!fetched) {
      reasons.push("Could not fetch page hints, used URL-only inference.");
    }

    return {
      mode: "mock",
      requestedMode,
      type: dataset.type,
      items: dataset.items,
      schema: dataset.schema,
      qualityScore: 38,
      source: {
        url: normalizedUrl,
        title,
        strategy: "forced-mock",
        durationMs: Date.now() - startedAt,
        fetchedAt: new Date().toISOString(),
      },
      diagnostics: {
        fallbackUsed: false,
        reasons,
        signals: {
          jsonLdFound,
          repeatedPatternFound,
          htmlFetched,
        },
      },
    };
  }

  const fetched = await tryFetchPage(normalizedUrl);

  if (!fetched) {
    reasons.push("Failed to fetch HTML within timeout.");
    return buildMockFallback({
      requestedMode,
      normalizedUrl,
      title: normalizedUrl,
      description: "",
      recordCount,
      strategy: "network-error",
      reasons,
      startedAt,
      signals: {
        htmlFetched,
        jsonLdFound,
        repeatedPatternFound,
      },
    });
  }

  htmlFetched = true;
  const $ = parseHtml(fetched.html);
  const meta = extractPageMeta($, normalizedUrl);

  const jsonLdCandidate = extractJsonLdCandidate($, normalizedUrl, recordCount);
  if (jsonLdCandidate) {
    jsonLdFound = true;
    reasons.push(...jsonLdCandidate.reasons);
    return {
      mode: "extract",
      requestedMode,
      type: jsonLdCandidate.type,
      items: jsonLdCandidate.items,
      schema: deriveSchema(jsonLdCandidate.items),
      qualityScore: jsonLdCandidate.qualityScore,
      source: {
        url: normalizedUrl,
        title: meta.title,
        strategy: "json-ld",
        durationMs: Date.now() - startedAt,
        fetchedAt: new Date().toISOString(),
      },
      diagnostics: {
        fallbackUsed: false,
        reasons,
        signals: {
          jsonLdFound,
          repeatedPatternFound,
          htmlFetched,
        },
      },
    };
  }

  if (Date.now() - startedAt < PROCESS_BUDGET_MS) {
    const repeatedPatternCandidate = extractRepeatedPatternCandidate($, normalizedUrl, recordCount);
    if (repeatedPatternCandidate) {
      repeatedPatternFound = true;
      reasons.push(...repeatedPatternCandidate.reasons);
      return {
        mode: "extract",
        requestedMode,
        type: repeatedPatternCandidate.type,
        items: repeatedPatternCandidate.items,
        schema: deriveSchema(repeatedPatternCandidate.items),
        qualityScore: repeatedPatternCandidate.qualityScore,
        source: {
          url: normalizedUrl,
          title: meta.title,
          strategy: "repeated-pattern",
          durationMs: Date.now() - startedAt,
          fetchedAt: new Date().toISOString(),
        },
        diagnostics: {
          fallbackUsed: false,
          reasons,
          signals: {
            jsonLdFound,
            repeatedPatternFound,
            htmlFetched,
          },
        },
      };
    }
  } else {
    reasons.push("Processing budget exceeded before DOM pattern analysis.");
  }

  reasons.push("No strong structured data signal found, returning mock dataset.");
  return buildMockFallback({
    requestedMode,
    normalizedUrl,
    title: meta.title,
    description: meta.description,
    recordCount,
    strategy: Date.now() - startedAt >= PROCESS_BUDGET_MS ? "timeout" : "fallback-mock",
    reasons,
    startedAt,
    signals: {
      htmlFetched,
      jsonLdFound,
      repeatedPatternFound,
    },
  });
}

async function tryFetchPage(url: string): Promise<FetchPageResult | null> {
  const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      headers: {
        "user-agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
        accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
      redirect: "follow",
      signal,
      cache: "no-store",
    });

    if (!response.ok) {
      return null;
    }

    const contentType = response.headers.get("content-type") ?? "";
    if (!/(text\/html|application\/xhtml\+xml)/i.test(contentType)) {
      return null;
    }

    const html = await response.text();
    const $ = parseHtml(html);
    const meta = extractPageMeta($, url);

    return {
      url,
      html,
      title: meta.title,
      description: meta.description,
    };
  } catch {
    return null;
  }
}

function buildMockFallback(params: {
  requestedMode: ProcessRequest["mode"];
  normalizedUrl: string;
  title: string;
  description: string;
  recordCount: number;
  strategy: ProcessResult["source"]["strategy"];
  reasons: string[];
  startedAt: number;
  signals: ProcessResult["diagnostics"]["signals"];
}): ProcessResult {
  const type = inferDatasetType({
    title: params.title,
    description: params.description,
    url: params.normalizedUrl,
  });
  const dataset = generateMockDataset({
    type,
    title: params.title,
    url: params.normalizedUrl,
    recordCount: params.recordCount,
  });

  return {
    mode: "mock",
    requestedMode: params.requestedMode ?? "auto",
    type: dataset.type,
    items: dataset.items,
    schema: dataset.schema,
    qualityScore: 34,
    source: {
      url: params.normalizedUrl,
      title: params.title,
      strategy: params.strategy,
      durationMs: Date.now() - params.startedAt,
      fetchedAt: new Date().toISOString(),
    },
    diagnostics: {
      fallbackUsed: true,
      reasons: params.reasons,
      signals: params.signals,
    },
  };
}
