import { type JsonObject, type JsonValue } from "@/lib/types";

const PRICE_PATTERN =
  /(?:[$€£¥₫]|usd|eur|gbp|vnd|đ)\s*([0-9][0-9.,]*)|([0-9][0-9.,]*)\s*(?:[$€£¥₫]|usd|eur|gbp|vnd|đ)/i;

export function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

export function normalizeUrl(input: string) {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error("URL is required.");
  }

  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const parsed = new URL(withProtocol);

  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("Only http and https URLs are supported.");
  }

  return parsed.toString();
}

export function toAbsoluteUrl(value: unknown, baseUrl: string) {
  if (typeof value !== "string" || !value.trim()) {
    return undefined;
  }

  try {
    return new URL(value, baseUrl).toString();
  } catch {
    return undefined;
  }
}

export function collapseWhitespace(value: unknown) {
  if (typeof value !== "string") {
    return "";
  }

  return value.replace(/\s+/g, " ").trim();
}

export function limitText(value: unknown, maxLength = 180) {
  const text = collapseWhitespace(value);
  if (!text) {
    return "";
  }

  if (text.length <= maxLength) {
    return text;
  }

  return `${text.slice(0, maxLength - 1).trim()}…`;
}

export function firstNonEmpty(...values: unknown[]) {
  for (const value of values) {
    const text = collapseWhitespace(value);
    if (text) {
      return text;
    }
  }

  return "";
}

export function parsePrice(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  const text = collapseWhitespace(value);
  if (!text) {
    return undefined;
  }

  const matched = text.match(PRICE_PATTERN);
  const numericChunk = matched?.[1] ?? matched?.[2];

  if (!numericChunk) {
    return undefined;
  }

  const normalized = numericChunk.replace(/,/g, "");
  const parsed = Number.parseFloat(normalized);

  return Number.isFinite(parsed) ? parsed : undefined;
}

export function textToSlug(value: string) {
  const collapsed = collapseWhitespace(value).toLowerCase();
  return collapsed.replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

export function sanitizeObject(input: Record<string, unknown>) {
  const entries = Object.entries(input).flatMap(([key, value]) => {
    const normalized = sanitizeValue(value);
    if (normalized === undefined) {
      return [];
    }
    return [[key, normalized] as const];
  });

  return Object.fromEntries(entries) as JsonObject;
}

export function sanitizeValue(value: unknown): JsonValue | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (value === null) {
    return null;
  }

  if (typeof value === "string") {
    const text = collapseWhitespace(value);
    return text || undefined;
  }

  if (typeof value === "number") {
    return Number.isFinite(value) ? value : undefined;
  }

  if (typeof value === "boolean") {
    return value;
  }

  if (Array.isArray(value)) {
    const arrayValues = value
      .map((item) => sanitizeValue(item))
      .filter((item): item is JsonValue => item !== undefined);

    return arrayValues.length > 0 ? arrayValues : undefined;
  }

  if (typeof value === "object") {
    const objectValue = sanitizeObject(value as Record<string, unknown>);
    return Object.keys(objectValue).length > 0 ? objectValue : undefined;
  }

  return undefined;
}

export function deriveSchema(items: JsonObject[]) {
  const schema = new Map<string, string>();

  for (const item of items) {
    for (const [key, value] of Object.entries(item)) {
      if (schema.has(key)) {
        continue;
      }

      schema.set(key, inferValueType(value));
    }
  }

  return Object.fromEntries(schema.entries());
}

export function inferValueType(value: JsonValue): string {
  if (value === null) {
    return "null";
  }

  if (Array.isArray(value)) {
    if (value.length === 0) {
      return "array";
    }

    return `array<${inferValueType(value[0])}>`;
  }

  const typeOfValue = typeof value;

  if (typeOfValue === "object") {
    return "object";
  }

  return typeOfValue;
}

export function average(values: number[]) {
  if (values.length === 0) {
    return 0;
  }

  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function pickDistinctKeys(items: JsonObject[], maxKeys = 8) {
  const counts = new Map<string, number>();

  for (const item of items) {
    for (const key of Object.keys(item)) {
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }

  return [...counts.entries()]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .slice(0, maxKeys)
    .map(([key]) => key);
}
