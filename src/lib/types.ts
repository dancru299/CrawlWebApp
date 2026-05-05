export type RequestMode = "auto" | "extract" | "mock";
export type ResponseMode = "extract" | "mock";
export type DatasetType = "ecommerce" | "content" | "jobs" | "events" | "generic";
export type ExtractionStrategy =
  | "json-ld"
  | "repeated-pattern"
  | "forced-mock"
  | "fallback-mock"
  | "network-error"
  | "timeout";

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonObject | JsonValue[];

export interface JsonObject {
  [key: string]: JsonValue;
}

export interface ProcessRequest {
  url: string;
  mode?: RequestMode;
  recordCount?: number;
}

export interface ProcessResult {
  mode: ResponseMode;
  requestedMode: RequestMode;
  type: DatasetType;
  items: JsonObject[];
  schema: Record<string, string>;
  qualityScore: number;
  source: {
    url: string;
    title: string;
    strategy: ExtractionStrategy;
    durationMs: number;
    fetchedAt: string;
  };
  diagnostics: {
    fallbackUsed: boolean;
    reasons: string[];
    signals: {
      jsonLdFound: boolean;
      repeatedPatternFound: boolean;
      htmlFetched: boolean;
    };
  };
}

export interface FetchPageResult {
  url: string;
  html: string;
  title: string;
  description: string;
}

export interface ExtractionCandidate {
  type: DatasetType;
  items: JsonObject[];
  qualityScore: number;
  strategy: "json-ld" | "repeated-pattern";
  reasons: string[];
}
