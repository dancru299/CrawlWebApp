import { load, type CheerioAPI } from "cheerio";
import type { AnyNode, Element } from "domhandler";

import { type DatasetType, type ExtractionCandidate, type JsonObject } from "@/lib/types";
import {
  average,
  collapseWhitespace,
  deriveSchema,
  firstNonEmpty,
  limitText,
  parsePrice,
  sanitizeObject,
  toAbsoluteUrl,
} from "@/lib/utils";

type JsonLdNode = Record<string, unknown>;

const CONTENT_TYPES = new Set(["article", "blogposting", "newsarticle", "recipe"]);

export function parseHtml(html: string) {
  return load(html);
}

export function extractPageMeta($: CheerioAPI, url: string) {
  const title = firstNonEmpty(
    $("meta[property='og:title']").attr("content"),
    $("title").first().text(),
    url,
  );

  const description = firstNonEmpty(
    $("meta[name='description']").attr("content"),
    $("meta[property='og:description']").attr("content"),
    $("body").text(),
  );

  return {
    title,
    description: limitText(description, 240),
  };
}

export function extractJsonLdCandidate($: CheerioAPI, baseUrl: string, limit: number): ExtractionCandidate | null {
  const scripts = $("script[type='application/ld+json']").toArray();
  if (scripts.length === 0) {
    return null;
  }

  const collected = new Map<DatasetType, JsonObject[]>();

  for (const script of scripts) {
    const parsed = safeParseJsonLd($(script).contents().text());
    if (!parsed) {
      continue;
    }

    for (const node of flattenJsonLd(parsed)) {
      const normalized = normalizeJsonLdNode(node, baseUrl);
      if (!normalized) {
        continue;
      }

      const bucket = collected.get(normalized.type) ?? [];
      bucket.push(normalized.item);
      collected.set(normalized.type, bucket);
    }
  }

  const best = [...collected.entries()]
    .map(([type, items]) => ({
      type,
      items: dedupeItems(items).slice(0, limit),
    }))
    .filter((entry) => entry.items.length > 0)
    .sort((left, right) => right.items.length - left.items.length)[0];

  if (!best) {
    return null;
  }

  const consistency = computeConsistency(best.items);
  const qualityScore = Math.min(96, Math.round(50 + consistency * 20 + Math.min(best.items.length, 10) * 2));

  return {
    type: best.type,
    items: best.items,
    qualityScore,
    strategy: "json-ld",
    reasons: [`Found ${scripts.length} JSON-LD block(s).`, `Normalized ${best.items.length} structured item(s).`],
  };
}

export function extractRepeatedPatternCandidate(
  $: CheerioAPI,
  baseUrl: string,
  limit: number,
): ExtractionCandidate | null {
  const parents = $("main, section, ul, ol, div").toArray().slice(0, 1000);
  let bestCandidate:
    | {
        items: JsonObject[];
        score: number;
        type: DatasetType;
        signature: string;
      }
    | undefined;

  for (const parent of parents) {
    const groups = groupDirectChildren(parent);

    for (const [signature, nodes] of groups.entries()) {
      if (nodes.length < 3) {
        continue;
      }

      const items = nodes
        .slice(0, Math.max(limit, 12))
        .map((node) => extractPatternItem($, node, baseUrl))
        .filter((item): item is JsonObject => item !== null);

      if (items.length < 3) {
        continue;
      }

      const type = inferPatternType(items);
      const consistency = computeConsistency(items);
      const avgFields = average(items.map((item) => Object.keys(item).length));
      const richnessScore = computeRichnessScore(items, type);
      const score = Math.min(nodes.length, 12) + consistency * 24 + avgFields * 8 + richnessScore;

      if (!bestCandidate || score > bestCandidate.score) {
        bestCandidate = {
          items: items.slice(0, limit),
          score,
          type,
          signature,
        };
      }
    }
  }

  if (!bestCandidate) {
    return null;
  }

  return {
    type: bestCandidate.type,
    items: bestCandidate.items,
    qualityScore: Math.min(88, Math.round(30 + bestCandidate.score)),
    strategy: "repeated-pattern",
    reasons: [
      `Detected repeated container pattern: ${bestCandidate.signature}.`,
      `Extracted ${bestCandidate.items.length} item(s) from similar nodes.`,
    ],
  };
}

function safeParseJsonLd(input: string): unknown | null {
  const raw = input.trim();
  if (!raw) {
    return null;
  }

  const attempts = [
    raw,
    raw.replace(/<!--|-->/g, ""),
    raw.replace(/^\s*\/\*+/, "").replace(/\*\/\s*$/, ""),
    raw.replace(/;\s*$/, ""),
  ];

  for (const candidate of attempts) {
    try {
      return JSON.parse(candidate);
    } catch {
      continue;
    }
  }

  return null;
}

function flattenJsonLd(input: unknown): JsonLdNode[] {
  if (!input) {
    return [];
  }

  if (Array.isArray(input)) {
    return input.flatMap((item) => flattenJsonLd(item));
  }

  if (typeof input !== "object") {
    return [];
  }

  const node = input as JsonLdNode;
  const flattened: JsonLdNode[] = [node];

  if (Array.isArray(node["@graph"])) {
    flattened.push(...flattenJsonLd(node["@graph"]));
  }

  if (Array.isArray(node.itemListElement)) {
    flattened.push(
      ...flattenJsonLd(
        node.itemListElement.map((item) => {
          if (item && typeof item === "object" && "item" in item) {
            return (item as Record<string, unknown>).item ?? item;
          }
          return item;
        }),
      ),
    );
  }

  return flattened;
}

function normalizeJsonLdNode(node: JsonLdNode, baseUrl: string) {
  const types = normalizeTypes(node["@type"]);

  if (types.includes("product")) {
    const item = sanitizeObject({
      name: firstNonEmpty(node.name, node.headline),
      price: parseOfferPrice(node.offers),
      currency: parseOfferCurrency(node.offers),
      image: normalizeImage(node.image, baseUrl),
      url: toAbsoluteUrl(node.url ?? node["@id"], baseUrl),
      sku: collapseWhitespace(node.sku),
      brand: extractName(node.brand),
      inStock: parseAvailability(node.offers),
    });

    return Object.keys(item).length >= 2 ? { type: "ecommerce" as const, item } : null;
  }

  if (types.includes("jobposting")) {
    const item = sanitizeObject({
      title: firstNonEmpty(node.title, node.name),
      company: extractName(node.hiringOrganization),
      location: extractJobLocation(node.jobLocation),
      salary: parseSalary(node.baseSalary),
      employmentType: collapseWhitespace(node.employmentType),
      postedAt: collapseWhitespace(node.datePosted),
      applyUrl: toAbsoluteUrl(node.url ?? node["@id"] ?? node.sameAs, baseUrl),
    });

    return Object.keys(item).length >= 2 ? { type: "jobs" as const, item } : null;
  }

  if (types.includes("event")) {
    const item = sanitizeObject({
      name: firstNonEmpty(node.name, node.headline),
      startDate: collapseWhitespace(node.startDate),
      venue: extractName(node.location),
      location: extractAddress(node.location),
      ticketPrice: parseOfferPrice(node.offers),
      registrationUrl: toAbsoluteUrl(node.url ?? node["@id"], baseUrl),
    });

    return Object.keys(item).length >= 2 ? { type: "events" as const, item } : null;
  }

  if (types.some((type) => CONTENT_TYPES.has(type))) {
    const item = sanitizeObject({
      title: firstNonEmpty(node.headline, node.name),
      excerpt: limitText(node.description, 180),
      author: extractAuthor(node.author),
      category: collapseWhitespace(node.articleSection),
      publishedAt: collapseWhitespace(node.datePublished),
      image: normalizeImage(node.image, baseUrl),
      url: toAbsoluteUrl(node.url ?? node.mainEntityOfPage ?? node["@id"], baseUrl),
    });

    return Object.keys(item).length >= 2 ? { type: "content" as const, item } : null;
  }

  return null;
}

function normalizeTypes(value: unknown) {
  const types = Array.isArray(value) ? value : [value];
  return types
    .map((entry) => collapseWhitespace(entry).toLowerCase())
    .filter(Boolean);
}

function parseOfferPrice(value: unknown): number | undefined {
  if (!value) {
    return undefined;
  }

  if (Array.isArray(value)) {
    for (const offer of value) {
      const price = parseOfferPrice(offer);
      if (price !== undefined) {
        return price;
      }
    }
    return undefined;
  }

  if (typeof value === "object") {
    const offer = value as Record<string, unknown>;
    return parsePrice(offer.price ?? offer.lowPrice ?? offer.highPrice);
  }

  return parsePrice(value);
}

function parseOfferCurrency(value: unknown): string | undefined {
  if (!value) {
    return undefined;
  }

  if (Array.isArray(value)) {
    for (const offer of value) {
      const currency = parseOfferCurrency(offer);
      if (currency) {
        return currency;
      }
    }
    return undefined;
  }

  if (typeof value === "object") {
    const offer = value as Record<string, unknown>;
    return collapseWhitespace(offer.priceCurrency);
  }

  return undefined;
}

function parseAvailability(value: unknown): boolean | undefined {
  if (!value) {
    return undefined;
  }

  const text = Array.isArray(value)
    ? value.map((entry) => collapseWhitespace((entry as Record<string, unknown>)?.availability)).join(" ")
    : typeof value === "object"
      ? collapseWhitespace((value as Record<string, unknown>).availability)
      : collapseWhitespace(value);

  if (!text) {
    return undefined;
  }

  if (/instock/i.test(text)) {
    return true;
  }

  if (/outofstock|soldout|unavailable/i.test(text)) {
    return false;
  }

  return undefined;
}

function parseSalary(value: unknown): number | undefined {
  if (!value) {
    return undefined;
  }

  if (typeof value === "object") {
    const data = value as Record<string, unknown>;
    if (typeof data.value === "object" && data.value) {
      const nestedValue = data.value as Record<string, unknown>;
      return parsePrice(nestedValue.value ?? nestedValue.minValue ?? nestedValue.maxValue);
    }

    return parsePrice(data.value ?? data.minValue ?? data.maxValue);
  }

  return parsePrice(value);
}

function normalizeImage(value: unknown, baseUrl: string): string | undefined {
  if (Array.isArray(value)) {
    return normalizeImage(value[0], baseUrl);
  }

  if (typeof value === "object" && value) {
    const objectValue = value as Record<string, unknown>;
    return toAbsoluteUrl(objectValue.url ?? objectValue.contentUrl, baseUrl);
  }

  return toAbsoluteUrl(value, baseUrl);
}

function extractName(value: unknown): string | undefined {
  if (!value) {
    return undefined;
  }

  if (Array.isArray(value)) {
    const names = value.map((entry) => extractName(entry)).filter(Boolean);
    return names[0];
  }

  if (typeof value === "object") {
    return firstNonEmpty((value as Record<string, unknown>).name, (value as Record<string, unknown>).legalName);
  }

  return collapseWhitespace(value);
}

function extractAuthor(value: unknown): string | undefined {
  if (!value) {
    return undefined;
  }

  if (Array.isArray(value)) {
    const authors = value.map((entry) => extractAuthor(entry)).filter(Boolean);
    return authors.join(", ");
  }

  if (typeof value === "object") {
    return firstNonEmpty((value as Record<string, unknown>).name, (value as Record<string, unknown>).alternateName);
  }

  return collapseWhitespace(value);
}

function extractAddress(value: unknown): string | undefined {
  if (!value || typeof value !== "object") {
    return undefined;
  }

  const source = value as Record<string, unknown>;
  const address = typeof source.address === "object" && source.address ? (source.address as Record<string, unknown>) : source;

  const parts = [
    collapseWhitespace(address.streetAddress),
    collapseWhitespace(address.addressLocality),
    collapseWhitespace(address.addressRegion),
    collapseWhitespace(address.addressCountry),
  ].filter(Boolean);

  return parts.length > 0 ? parts.join(", ") : undefined;
}

function extractJobLocation(value: unknown): string | undefined {
  if (Array.isArray(value)) {
    const locations = value.map((entry) => extractJobLocation(entry)).filter(Boolean);
    return locations.join(" | ");
  }

  if (!value || typeof value !== "object") {
    return undefined;
  }

  const source = value as Record<string, unknown>;
  return extractAddress(source.address ?? source);
}

function groupDirectChildren(parent: AnyNode) {
  const groups = new Map<string, Element[]>();

  if (!("children" in parent) || !Array.isArray(parent.children)) {
    return groups;
  }

  for (const child of parent.children) {
    if (!isElementNode(child)) {
      continue;
    }

    if (!["article", "li", "div", "section"].includes(child.name)) {
      continue;
    }

    const signature = buildSignature(child);
    const bucket = groups.get(signature) ?? [];
    bucket.push(child);
    groups.set(signature, bucket);
  }

  return groups;
}

function buildSignature(node: Element) {
  const classTokens = (node.attribs.class ?? "")
    .split(/\s+/)
    .map((token) => token.trim().toLowerCase().replace(/\d+/g, "n"))
    .filter((token) => token && token.length > 2)
    .slice(0, 3);

  return `${node.name}:${classTokens.join(".") || "plain"}`;
}

function extractPatternItem($: CheerioAPI, node: Element, baseUrl: string) {
  const scope = $(node);
  const rawText = limitText(scope.text(), 220);
  const srcSet = scope.find("img").first().attr("srcset");
  const name = firstNonEmpty(
    scope.find("[itemprop='name']").first().text(),
    scope.find("h1 a, h2 a, h3 a, h4 a").first().attr("title"),
    scope.find("h1, h2, h3, h4, .title, .name, [class*='title'], [class*='name']").first().text(),
    scope.find("a").first().attr("title"),
    scope.find("a").first().text(),
    scope.find("img").first().attr("alt"),
  );

  const price = parsePrice(
    firstNonEmpty(
      scope.find("[itemprop='price']").attr("content"),
      scope.find("[data-price]").attr("data-price"),
      scope.find(".price, [class*='price']").first().text(),
      rawText,
    ),
  );

  const item = sanitizeObject({
    name,
    title: name,
    price,
    image: toAbsoluteUrl(
      firstNonEmpty(
        scope.find("img").first().attr("src"),
        scope.find("img").first().attr("data-src"),
        srcSet?.split(",")[0]?.trim().split(" ")[0],
      ),
      baseUrl,
    ),
    url: toAbsoluteUrl(scope.find("a[href]").first().attr("href"), baseUrl),
    description: limitText(
      firstNonEmpty(
        scope.find("p, .description, [class*='description']").first().text(),
        rawText,
      ),
      160,
    ),
    location: firstNonEmpty(
      scope.find(".location, [class*='location'], [itemprop='location']").first().text(),
      scope.find("address").first().text(),
    ),
    company: firstNonEmpty(scope.find(".company, [class*='company']").first().text()),
    publishedAt: firstNonEmpty(
      scope.find("time").first().attr("datetime"),
      scope.find("[itemprop='datePublished']").attr("content"),
    ),
  });

  const normalized = normalizePatternFields(item);
  return Object.keys(normalized).length >= 2 ? normalized : null;
}

function normalizePatternFields(item: JsonObject) {
  const nextItem = { ...item };

  if ("title" in nextItem && nextItem.title === nextItem.name) {
    delete nextItem.title;
  }

  if (
    typeof nextItem.description === "string" &&
    typeof nextItem.name === "string" &&
    nextItem.description === nextItem.name
  ) {
    delete nextItem.description;
  }

  if (
    typeof nextItem.description === "string" &&
    /(in stock|add to basket|out of stock)/i.test(nextItem.description)
  ) {
    delete nextItem.description;
  }

  return nextItem;
}

function inferPatternType(items: JsonObject[]): DatasetType {
  const priceCount = items.filter((item) => typeof item.price === "number").length;
  const companyCount = items.filter((item) => typeof item.company === "string").length;
  const dateCount = items.filter((item) => typeof item.publishedAt === "string").length;
  const locationCount = items.filter((item) => typeof item.location === "string").length;

  if (priceCount >= Math.ceil(items.length * 0.4)) {
    return "ecommerce";
  }

  if (companyCount >= Math.ceil(items.length * 0.4)) {
    return "jobs";
  }

  if (dateCount >= Math.ceil(items.length * 0.4)) {
    return "content";
  }

  if (locationCount >= Math.ceil(items.length * 0.6)) {
    return "events";
  }

  return "generic";
}

function dedupeItems(items: JsonObject[]) {
  const seen = new Set<string>();
  const deduped: JsonObject[] = [];

  for (const item of items) {
    const serialized = JSON.stringify(item);
    if (seen.has(serialized)) {
      continue;
    }
    seen.add(serialized);
    deduped.push(item);
  }

  return deduped;
}

function computeConsistency(items: JsonObject[]) {
  if (items.length === 0) {
    return 0;
  }

  const schema = deriveSchema(items);
  const keys = Object.keys(schema);

  if (keys.length === 0) {
    return 0;
  }

  const fillScores = items.map((item) => keys.filter((key) => item[key] !== undefined).length / keys.length);
  return average(fillScores);
}

function computeRichnessScore(items: JsonObject[], type: DatasetType) {
  const priceRatio = items.filter((item) => typeof item.price === "number").length / items.length;
  const imageRatio = items.filter((item) => typeof item.image === "string").length / items.length;
  const urlRatio = items.filter((item) => typeof item.url === "string").length / items.length;
  const descriptionRatio =
    items.filter((item) => typeof item.description === "string" || typeof item.excerpt === "string").length /
    items.length;

  const baseScore = priceRatio * 18 + imageRatio * 12 + urlRatio * 10 + descriptionRatio * 8;

  switch (type) {
    case "ecommerce":
      return baseScore + 12;
    case "content":
      return baseScore + 8;
    case "jobs":
    case "events":
      return baseScore + 6;
    case "generic":
    default:
      return baseScore;
  }
}

function isElementNode(node: AnyNode): node is Element {
  return node.type === "tag";
}
