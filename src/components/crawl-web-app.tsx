"use client";

import { Copy, Database, Download, Globe, LoaderCircle, Sparkles, TableProperties, WandSparkles } from "lucide-react";
import { useMemo, useState } from "react";

import { type JsonObject, type ProcessResult, type RequestMode } from "@/lib/types";
import { pickDistinctKeys } from "@/lib/utils";

const MODE_OPTIONS: Array<{ value: RequestMode; label: string; hint: string }> = [
  { value: "auto", label: "Auto", hint: "Prefer extract, fallback to mock" },
  { value: "extract", label: "Extract", hint: "Try structured extraction first" },
  { value: "mock", label: "Mock", hint: "Skip extraction and synthesize data" },
];

export function CrawlWebApp() {
  const [url, setUrl] = useState("https://books.toscrape.com/");
  const [mode, setMode] = useState<RequestMode>("auto");
  const [recordCount, setRecordCount] = useState(12);
  const [result, setResult] = useState<ProcessResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const previewKeys = useMemo(() => (result ? pickDistinctKeys(result.items) : []), [result]);
  const formattedJson = useMemo(() => (result ? JSON.stringify(result.items, null, 2) : ""), [result]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/process", {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({
          url,
          mode,
          recordCount,
        }),
      });

      const payload = (await response.json()) as ProcessResult | { error?: string };
      if (!response.ok) {
        throw new Error("error" in payload ? payload.error || "Request failed." : "Request failed.");
      }

      setResult(payload as ProcessResult);
    } catch (requestError) {
      const message = requestError instanceof Error ? requestError.message : "Request failed.";
      setError(message);
    } finally {
      setLoading(false);
    }
  }

  async function handleCopyJson() {
    if (!formattedJson) {
      return;
    }
    await navigator.clipboard.writeText(formattedJson);
  }

  function handleDownload() {
    if (!result) {
      return;
    }

    const blob = new Blob([formattedJson], { type: "application/json" });
    const href = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = href;
    anchor.download = `crawlwebapp-${result.type}-${result.mode}.json`;
    anchor.click();
    URL.revokeObjectURL(href);
  }

  return (
    <main className="app-shell">
      <section className="topbar">
        <div>
          <p className="eyebrow">Structured data generator</p>
          <h1>CrawlWebApp</h1>
          <p className="lede">Paste a URL and get back a dataset your UI, tests, or seed scripts can actually use.</p>
        </div>
        <div className="status-strip">
          <div className="status-pill">
            <Globe size={16} />
            <span>Fast fetch</span>
          </div>
          <div className="status-pill">
            <TableProperties size={16} />
            <span>JSON-LD first</span>
          </div>
          <div className="status-pill">
            <WandSparkles size={16} />
            <span>Mock fallback</span>
          </div>
        </div>
      </section>

      <section className="workspace">
        <form className="panel controls" onSubmit={handleSubmit}>
          <div className="panel-heading">
            <div>
              <p className="panel-label">Input</p>
              <h2>Source setup</h2>
            </div>
            <Database size={18} />
          </div>

          <label className="field">
            <span>URL</span>
            <input
              name="url"
              type="text"
              inputMode="url"
              placeholder="https://example.com"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
            />
          </label>

          <div className="field">
            <span>Mode</span>
            <div className="segmented-control" role="tablist" aria-label="Processing mode">
              {MODE_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={option.value === mode ? "segment active" : "segment"}
                  onClick={() => setMode(option.value)}
                  aria-pressed={option.value === mode}
                >
                  <strong>{option.label}</strong>
                  <small>{option.hint}</small>
                </button>
              ))}
            </div>
          </div>

          <label className="field">
            <span>Record count</span>
            <div className="stepper">
              <button type="button" onClick={() => setRecordCount((current) => Math.max(3, current - 1))}>
                -
              </button>
              <input
                type="number"
                min={3}
                max={50}
                value={recordCount}
                onChange={(event) => setRecordCount(Number(event.target.value) || 3)}
              />
              <button type="button" onClick={() => setRecordCount((current) => Math.min(50, current + 1))}>
                +
              </button>
            </div>
          </label>

          <button className="primary-action" type="submit" disabled={loading}>
            {loading ? <LoaderCircle className="spin" size={18} /> : <Sparkles size={18} />}
            <span>{loading ? "Processing..." : "Generate dataset"}</span>
          </button>

          {error ? (
            <div className="feedback error" role="alert">
              {error}
            </div>
          ) : null}
        </form>

        <div className="panel results">
          <div className="panel-heading">
            <div>
              <p className="panel-label">Output</p>
              <h2>Usable dataset</h2>
            </div>
            <TableProperties size={18} />
          </div>

          {result ? (
            <>
              <div className="result-meta">
                <div className="meta-chip">
                  <span>Mode</span>
                  <strong>{result.mode}</strong>
                </div>
                <div className="meta-chip">
                  <span>Type</span>
                  <strong>{result.type}</strong>
                </div>
                <div className="meta-chip">
                  <span>Quality</span>
                  <strong>{result.qualityScore}</strong>
                </div>
                <div className="meta-chip">
                  <span>Strategy</span>
                  <strong>{result.source.strategy}</strong>
                </div>
              </div>

              <div className="action-row">
                <button type="button" className="secondary-action" onClick={handleCopyJson}>
                  <Copy size={16} />
                  <span>Copy JSON</span>
                </button>
                <button type="button" className="secondary-action" onClick={handleDownload}>
                  <Download size={16} />
                  <span>Download</span>
                </button>
              </div>

              <div className="schema-row">
                {Object.entries(result.schema).map(([key, value]) => (
                  <div className="schema-chip" key={key}>
                    <span>{key}</span>
                    <strong>{value}</strong>
                  </div>
                ))}
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      {previewKeys.map((key) => (
                        <th key={key}>{key}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {result.items.slice(0, 8).map((item, index) => (
                      <tr key={`${index}-${itemKey(item)}`}>
                        {previewKeys.map((key) => (
                          <td key={key}>{renderCell(item[key])}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="json-block">
                <pre>{formattedJson}</pre>
              </div>

              <div className="diagnostics">
                <h3>Diagnostics</h3>
                <ul>
                  {result.diagnostics.reasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              </div>
            </>
          ) : (
            <div className="empty-state">
              <Globe size={28} />
              <div>
                <h3>Ready when you are</h3>
                <p>Run a URL through the pipeline to preview the extracted or generated dataset here.</p>
              </div>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}

function renderCell(value: JsonObject[string] | undefined) {
  if (value === undefined || value === null) {
    return "—";
  }

  if (typeof value === "object") {
    return JSON.stringify(value);
  }

  return String(value);
}

function itemKey(item: JsonObject) {
  return JSON.stringify(item).slice(0, 80);
}
