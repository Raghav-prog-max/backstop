import { useState } from "react";

const ENDPOINTS = (batch: string | null) =>
  [
    { path: "/api/health", label: "/api/health" },
    { path: "/api/model", label: "/api/model" },
    { path: "/api/rules", label: "/api/rules" },
    ...(batch
      ? [
          { path: `/api/batches/${batch}/rules`, label: "/api/batches/{id}/rules" },
          { path: `/api/batches/${batch}/cases?limit=2`, label: "/api/batches/{id}/cases?limit=2" },
        ]
      : []),
    { path: "/api/batches", label: "/api/batches" },
  ] as const;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Escape first, then colour: the response is ours, but nothing reaches innerHTML raw. */
function highlight(json: string): string {
  return esc(json).replace(
    /("(?:\\.|[^"\\])*")(\s*:)?|\b(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?|true|false|null)\b/g,
    (_m, str: string | undefined, colon: string | undefined, lit: string | undefined) =>
      str !== undefined
        ? colon
          ? `<span class="k">${str}</span>${colon}`
          : `<span class="s">${str}</span>`
        : `<span class="n">${lit}</span>`,
  );
}

export function Playground({ batchId }: { batchId: string | null }) {
  const endpoints = ENDPOINTS(batchId);
  const [path, setPath] = useState<string>(endpoints[0].path);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ status: number; ms: number; bytes: number; body: string } | null>(
    null,
  );

  const send = async () => {
    setBusy(true);
    const t0 = performance.now();
    try {
      const r = await fetch(path);
      const text = await r.text();
      let body = text;
      try {
        const parsed = JSON.parse(text);
        body = JSON.stringify(parsed, null, 2);
      } catch {
        /* not JSON: show as is */
      }
      const lines = body.split("\n");
      if (lines.length > 60) body = `${lines.slice(0, 60).join("\n")}\n… ${lines.length - 60} more lines`;
      setRes({ status: r.status, ms: Math.round(performance.now() - t0), bytes: text.length, body });
    } catch (e) {
      setRes({ status: 0, ms: Math.round(performance.now() - t0), bytes: 0, body: String(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card">
      <div className="reqbar">
        <span className="verb">GET</span>
        <select value={path} onChange={(e) => setPath(e.target.value)} aria-label="Endpoint">
          {endpoints.map((ep) => (
            <option key={ep.path} value={ep.path}>
              {ep.label}
            </option>
          ))}
        </select>
        <button className="sendbtn" onClick={() => void send()} disabled={busy}>
          {busy ? "Sending…" : "Send request"}
        </button>
      </div>
      <div className="respbar">
        {res ? (
          <>
            <span>
              <b className={res.status >= 200 && res.status < 300 ? "" : "err"}>
                {res.status || "network error"}
              </b>
            </span>
            <span>
              latency <b>{res.ms}ms</b>
            </span>
            <span>
              size <b>{res.bytes < 1024 ? `${res.bytes} B` : `${(res.bytes / 1024).toFixed(1)} KB`}</b>
            </span>
          </>
        ) : (
          <span>awaiting request — runs against this deployment</span>
        )}
      </div>
      {res ? (
        <pre dangerouslySetInnerHTML={{ __html: highlight(res.body) }} />
      ) : (
        <pre>
          <span className="c">// pick an endpoint and send it — read-only, real responses</span>
        </pre>
      )}
    </div>
  );
}
