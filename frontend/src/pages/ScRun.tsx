import { useEffect, useState, type KeyboardEvent } from "react";
import { Link, useParams } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { api, scFileUrl, type Figure, type ScDeRow, type ScMessage, type ScOverview } from "../api";
import { Badge, Markdown, Notice, Tabs } from "../components/common";
import { fmtTime } from "../format";

// One single-cell analysis: progress while it runs, then the results (overview, cell types, composition, differential
// expression per cell type, QC, methods and files) and a chat about them.

type Tab = "overview" | "types" | "composition" | "de" | "qc" | "files" | "chat";
const RUNNING = new Set(["queued", "running"]);
const STEP_LABELS: Record<string, string> = {
  SC01_validate_scrna: "Check the inputs", SC02_cell_qc: "Cell quality control", SC03_doublets: "Doublets",
  SC04_normalise_integrate: "Normalise and integrate the samples", SC05_clusters: "Clusters and UMAP", SC06_markers: "Marker genes",
  SC07_cell_types: "Cell types", SC08_composition: "Cell-type composition", SC09_pseudobulk_de: "Differential expression per cell type",
  SC10_scrna_report: "Methods text",
};
// R writes a one-item list as a plain value in JSON: read lists from the results with this
const asList = (x: unknown): string[] => (x === undefined || x === null ? [] : Array.isArray(x) ? x.map(String) : [String(x)]);
const fmt = (x: string | number | undefined | null, d = 2) => {
  const n = Number(x);
  if (x === undefined || x === null || x === "" || Number.isNaN(n)) return "–";
  return Math.abs(n) > 0 && Math.abs(n) < 1e-3 ? n.toExponential(1) : n.toLocaleString(undefined, { maximumFractionDigits: d });
};

export default function ScRun() {
  const { jobId = "" } = useParams();
  const [ov, setOv] = useState<ScOverview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const [refs, setRefs] = useState<Record<string, string>>({});
  useEffect(() => { api.sc.status().then((s) => setRefs(s.references)).catch(() => undefined); }, []);

  useEffect(() => {
    let live = true, timer = 0;
    const poll = async () => {
      try {
        const o = await api.sc.job(jobId);
        if (!live) return;
        setOv(o);
        if (RUNNING.has(o.status)) timer = window.setTimeout(poll, 3000);
      } catch (e) { if (live) setErr((e as Error).message); }
    };
    poll();
    return () => { live = false; window.clearTimeout(timer); };
  }, [jobId]);

  if (err) return <Notice kind="fail">{err}</Notice>;
  if (!ov) return <p className="muted"><span className="spinner" /> Loading…</p>;
  const done = ov.status === "success" || ov.status === "success_with_errors";
  const pb = ov.pseudobulk;
  const nDe = Object.values(pb?.cell_types ?? {}).reduce((a, c) => a + c.n_significant, 0);

  return (
    <>
      <p className="small"><Link to="/sc">← Single-cell RNA-seq</Link></p>
      <div className="row" style={{ flexWrap: "wrap" }}>
        <h1 style={{ margin: 0 }}>{ov.title}</h1><Badge status={ov.status} />
        <span className="spacer" />
        {done && <a className="button secondary" href={`/api/sc/jobs/${jobId}/download`}>Download results (.zip)</a>}
      </div>
      <p className="muted small">{ov.samples.length} samples · started {fmtTime(ov.created)}{ov.finished ? ` · finished ${fmtTime(ov.finished)}` : ""}
        {" "}· cell types: {refs[String(ov.config.annotation_reference)] ?? String(ov.config.annotation_reference)}{(ov.config.covariates as string[] | undefined)?.length ? " · paired by donor" : ""}</p>

      {!done && <Progress ov={ov} onCancel={async () => setOv({ ...ov, ...(await api.sc.cancel(jobId)) })} />}

      {done && (
        <>
          {ov.status === "success_with_errors" && <Notice kind="warning">Some optional steps did not finish; see Methods &amp; files.</Notice>}
          <div className="tiles">
            <div className="tile"><div className="value">{fmt(ov.summary?.cells?.final ?? ov.summary?.cells?.after_qc, 0)}</div><div className="label">cells analysed (of {fmt(ov.summary?.cells?.input, 0)})</div></div>
            <div className="tile"><div className="value">{fmt(ov.summary?.n_clusters, 0)}</div><div className="label">clusters</div></div>
            <div className="tile"><div className="value">{Object.keys(ov.summary?.cell_types ?? {}).length}</div><div className="label">cell types</div></div>
            <div className="tile"><div className="value">{pb?.tested ? nDe.toLocaleString() : "–"}</div><div className="label">significant genes (all cell types)</div></div>
          </div>
          <Tabs<Tab> active={tab} onChange={setTab} tabs={[
            { id: "overview", label: "Overview" }, { id: "types", label: "Cell types" }, { id: "composition", label: "Composition" },
            { id: "de", label: "Genes per cell type" }, { id: "qc", label: "Quality" }, { id: "files", label: "Methods & files" }, { id: "chat", label: "Ask about the results" }]} />
          {tab === "overview" && <Overview ov={ov} />}
          {tab === "types" && <CellTypes ov={ov} />}
          {tab === "composition" && <Composition ov={ov} />}
          {tab === "de" && <De ov={ov} />}
          {tab === "qc" && <Quality ov={ov} />}
          {tab === "files" && <Files ov={ov} />}
          {tab === "chat" && <Chat jobId={jobId} />}
        </>
      )}
    </>
  );
}

function Progress({ ov, onCancel }: { ov: ScOverview; onCancel: () => void }) {
  const icon = (s: string) => s === "success" ? "✓" : s === "running" ? <span className="spinner" /> : s === "failed" ? "✗" : "·";
  return (
    <section className="card">
      {ov.error && <Notice kind="fail">{ov.error}</Notice>}
      {RUNNING.has(ov.status) && (
        <div className="row"><strong>{ov.progress}%</strong><span className="muted small">The page updates by itself. Large datasets take tens of minutes.</span>
          <span className="spacer" /><button className="secondary" onClick={onCancel}>Cancel</button></div>
      )}
      <ul className="progress-list">
        {ov.steps.map((s) => (
          <li key={s.name}><span style={{ width: 20 }}>{icon(s.status)}</span>
            <div><strong>{STEP_LABELS[s.name] ?? s.name}</strong>{s.seconds !== null && <span className="muted small"> · {fmt(s.seconds, 0)} s</span>}
              <div className="muted small">{s.description}</div></div></li>))}
      </ul>
      {ov.log_tail.length > 0 && <details className="small"><summary className="muted">Log</summary><pre className="log">{ov.log_tail.join("\n")}</pre></details>}
    </section>
  );
}

function FigureGrid({ jobId, figures }: { jobId: string; figures: Figure[] }) {
  const [zoom, setZoom] = useState<string | null>(null);
  if (!figures.length) return null;
  return (
    <>
      <div className="figures wide">
        {figures.map((f) => (
          <figure className="figure" key={f.path}>
            <img src={scFileUrl(jobId, f.path)} alt={f.title} loading="lazy" onClick={() => setZoom(f.path)} />
            <figcaption><strong>{f.title}</strong>{f.caption} <a href={scFileUrl(jobId, f.path, true)}>Download</a></figcaption>
          </figure>))}
      </div>
      {zoom && <div className="lightbox" onClick={() => setZoom(null)} role="dialog" aria-label="Enlarged figure"><img src={scFileUrl(jobId, zoom)} alt="" /></div>}
    </>
  );
}

const figs = (ov: ScOverview, ...paths: string[]) => (ov.figures ?? []).filter((f) => paths.some((p) => f.path.startsWith(p)));

function Overview({ ov }: { ov: ScOverview }) {
  const warnings = asList(ov.summary?.warnings);
  return (
    <>
      <section className="card">
        {(ov.headline ?? []).map((h, i) => <Markdown key={i} text={h} />)}
        {warnings.length > 0 && (
          <details className="small"><summary className="muted">{warnings.length} note{warnings.length > 1 ? "s" : ""} from the code bank's checks</summary>
            <ul>{warnings.map((w) => <li key={w}>{w}</li>)}</ul></details>
        )}
      </section>
      <FigureGrid jobId={ov.id} figures={figs(ov, "SC07_cell_types/umap", "SC05_clusters/umap_condition", "SC09_pseudobulk_de/de_genes")} />
    </>
  );
}

function CellTypes({ ov }: { ov: ScOverview }) {
  const top = ov.markers?.top_markers ?? {};
  return (
    <>
      <section className="card">
        <p className="muted small" style={{ marginTop: 0 }}>Cell types come from the code bank (SingleR against {String(ov.cell_types?.reference ?? "the reference")}): each
          cluster takes the label most of its cells have; below {Math.round(100 * Number(ov.cell_types?.min_fraction ?? 0.5))}% it is "mixed". The marker genes
          let you check a label; if one looks wrong, rerun with another reference rather than relabelling by hand.</p>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Cluster</th><th>Cell type</th><th className="num">Cells</th><th className="num">Cells with this label</th><th>Next label</th><th>Top markers</th></tr></thead>
            <tbody>{(ov.cell_types_per_cluster ?? []).map((r) => (
              <tr key={r.cluster}><td>{r.cluster}</td><td><strong>{r.cell_type}</strong></td><td className="num">{fmt(r.n_cells, 0)}</td>
                <td className="num">{r.fraction ? `${Math.round(100 * Number(r.fraction))}%` : "–"}</td><td className="muted">{r.second || ""}</td>
                <td className="small">{asList(top[r.cluster]).join(", ")}</td></tr>))}
            </tbody>
          </table>
        </div>
      </section>
      <FigureGrid jobId={ov.id} figures={figs(ov, "SC07", "SC05", "SC06")} />
    </>
  );
}

function Composition({ ov }: { ov: ScOverview }) {
  const c = ov.composition;
  const rows = ov.composition_test ?? [];
  const cols = rows.length ? Object.keys(rows[0]).filter((k) => k.startsWith("mean_proportion_")) : [];
  return (
    <>
      <section className="card">
        <p className="muted small" style={{ marginTop: 0 }}>{c?.tested ? `${c.method}. Samples are the replicates.` : c?.reason}</p>
        {rows.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Cell type</th>{cols.map((k) => <th key={k} className="num">{k.replace("mean_proportion_", "")}</th>)}<th className="num">Ratio</th><th className="num">FDR</th><th>Change</th></tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.cell_type}><td>{r.cell_type}</td>{cols.map((k) => <td key={k} className="num">{(100 * Number(r[k])).toFixed(1)}%</td>)}
                  <td className="num">{fmt(r.ratio_test_vs_reference)}</td><td className="num">{fmt(r.fdr, 3)}</td>
                  <td className={r.direction === "more in test" ? "up" : r.direction === "less in test" ? "down" : "muted"}>{r.direction}</td></tr>))}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted small">Proportions add up to 100%: when one cell type expands, the others' shares fall even if their numbers do not.</p>
      </section>
      <FigureGrid jobId={ov.id} figures={figs(ov, "SC08")} />
    </>
  );
}

function De({ ov }: { ov: ScOverview }) {
  const pb = ov.pseudobulk;
  const types = Object.keys(pb?.cell_types ?? {});
  const [ct, setCt] = useState(types[0] ?? "");
  const [q, setQ] = useState("");
  const [sig, setSig] = useState(true);
  const [data, setData] = useState<{ total: number; rows: ScDeRow[] } | null>(null);
  useEffect(() => {
    if (!ct) return;
    const t = window.setTimeout(() => api.sc.de(ov.id, ct, q, sig).then(setData).catch(() => setData(null)), q ? 300 : 0);
    return () => window.clearTimeout(t);
  }, [ov.id, ct, q, sig]);
  if (!pb?.tested) return <Notice kind="info">{pb?.reason ?? "Differential expression was not run."}</Notice>;
  const info = pb.cell_types?.[ct];
  return (
    <>
      <section className="card">
        <p className="muted small" style={{ marginTop: 0 }}>Pseudobulk: each sample's counts are summed per cell type and compared with the main pipeline's DESeq2
          ({pb.significance_rule}; {pb.sign_convention}).</p>
        <div className="row" style={{ flexWrap: "wrap", gap: 10 }}>
          <label className="field"><span>Cell type</span>
            <select value={ct} onChange={(e) => setCt(e.target.value)}>{types.map((t) => <option key={t} value={t}>{t} ({pb.cell_types![t].n_up}↑ {pb.cell_types![t].n_down}↓)</option>)}</select></label>
          <label className="field"><span>Gene</span><input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="search" /></label>
          <label className="small" style={{ alignSelf: "flex-end" }}><input type="checkbox" checked={sig} onChange={(e) => setSig(e.target.checked)} /> significant only</label>
        </div>
        {info && <p className="small muted">{fmt(info.n_cells, 0)} cells; samples: {Object.entries(info.samples).map(([g, n]) => `${g} ${n}`).join(", ")};
          {" "}{fmt(info.n_genes_tested, 0)} genes tested{asList(info.covariates_used).length ? `; design with ${asList(info.covariates_used).join(", ")}` : ""}.</p>}
        {data && (
          <div className="table-wrap" style={{ maxHeight: 480 }}>
            <table>
              <thead><tr><th>Gene</th><th className="num">log2 FC</th><th className="num">padj</th><th className="num">Mean count</th><th>Direction</th></tr></thead>
              <tbody>{data.rows.map((r) => (
                <tr key={r.gene}><td>{r.gene}</td><td className={`num ${Number(r.log2FoldChange) > 0 ? "up" : "down"}`}>{fmt(r.log2FoldChange)}</td>
                  <td className="num">{fmt(r.padj, 3)}</td><td className="num">{fmt(r.baseMean, 0)}</td><td className="muted">{r.direction}</td></tr>))}
              </tbody>
            </table>
            {data.total > data.rows.length && <p className="muted small">Showing {data.rows.length} of {data.total.toLocaleString()}; download the full table under Methods &amp; files.</p>}
            {data.total === 0 && <p className="muted small">No genes{sig ? " significant" : ""}{q ? ` matching "${q}"` : ""}.</p>}
          </div>
        )}
        {pb.not_tested && Object.keys(pb.not_tested).length > 0 && (
          <p className="muted small">Not tested: {Object.entries(pb.not_tested).map(([k, v]) => `${k} (${v})`).join("; ")}.</p>)}
      </section>
      <FigureGrid jobId={ov.id} figures={figs(ov, "SC09")} />
    </>
  );
}

function Quality({ ov }: { ov: ScOverview }) {
  const rows = ov.qc_per_sample ?? [];
  return (
    <>
      <section className="card">
        <p className="muted small" style={{ marginTop: 0 }}>{ov.qc?.rule}.</p>
        {(Array.isArray(ov.qc?.flags) ? ov.qc!.flags : []).map((f) => <Notice key={f.sample_id + f.flag} kind="warning">{f.message}</Notice>)}
        <div className="table-wrap">
          <table>
            <thead><tr><th>Sample</th><th className="num">Cells before</th><th className="num">After QC</th><th className="num">Removed</th>
              <th className="num">Median UMIs</th><th className="num">Median genes</th><th className="num">Median % mito</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.sample_id}><td>{r.sample_id}</td><td className="num">{fmt(r.cells_before, 0)}</td><td className="num">{fmt(r.cells_after, 0)}</td>
                <td className="num">{(100 * Number(r.removed_fraction)).toFixed(1)}%</td><td className="num">{fmt(r.median_counts, 0)}</td>
                <td className="num">{fmt(r.median_genes, 0)}</td><td className="num">{fmt(r.median_mito_pct, 1)}</td></tr>))}
            </tbody>
          </table>
        </div>
        {ov.doublets && <p className="small">Doublets: {fmt(ov.doublets.n_doublets, 0)} ({(100 * Number(ov.doublets.doublet_rate ?? 0)).toFixed(1)}%), {ov.doublets.method}{ov.doublets.removed ? ", removed" : ""}.</p>}
      </section>
      <FigureGrid jobId={ov.id} figures={figs(ov, "SC02", "SC03", "SC04")} />
    </>
  );
}

function Files({ ov }: { ov: ScOverview }) {
  return (
    <>
      <section className="card">
        <h2>Downloads</h2>
        <ul>
          {(ov.tables ?? []).map((t) => <li key={t.path}><a href={scFileUrl(ov.id, t.path, true)}>{t.label}</a> <span className="muted small">{t.path}</span></li>)}
          <li><a href={`/api/sc/jobs/${ov.id}/download`}>Everything (.zip)</a> <span className="muted small">all tables, figures, logs and provenance</span></li>
          <li><a href={`/api/sc/jobs/${ov.id}/object`}>The Seurat object (.rds)</a> <span className="muted small">raw counts, normalised data, clusters, UMAP and cell types, for your own work in R</span></li>
        </ul>
      </section>
      {ov.methods_md && <section className="card"><Markdown text={ov.methods_md} /></section>}
      {ov.validation && (
        <section className="card"><h2>Input check</h2>
          <ul className="check-list">{(Array.isArray(ov.validation.checks) ? ov.validation.checks : []).map((c) => <li key={c.id + c.message}><Badge status={c.status} /><span>{c.message}</span></li>)}</ul>
        </section>)}
    </>
  );
}

function Chat({ jobId }: { jobId: string }) {
  const [t, setT] = useState<ScMessage[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api.sc.chat(jobId).then((r) => setT(r.transcript)).catch(() => undefined); }, [jobId]);
  async function ask() {
    const text = q.trim();
    if (!text || busy) return;
    setBusy(true); setErr(null); setT([...t, { role: "user", text }]); setQ("");
    try { setT((await api.sc.ask(jobId, text)).transcript); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ask(); } };
  return (
    <section className="card">
      <p className="muted small" style={{ marginTop: 0 }}>Ask about these results, for example "which cell types respond most?" or "is ISG15 up in monocytes?".
        The assistant answers from this analysis's result files. It explains the code bank's cell types and QC flags; it does not assign its own.</p>
      {err && <Notice kind="fail">{err}</Notice>}
      <div className="chat-log">
        {t.map((m, i) => m.role === "user" ? <div key={i} className="msg user">{m.text}</div>
          : m.role === "guardrail" ? <Notice key={i} kind="warning">{m.text}</Notice>
          : <div key={i} className="msg assistant md"><ReactMarkdown remarkPlugins={[remarkGfm]}>{m.text}</ReactMarkdown>
              {(m.files?.length ?? 0) > 0 && <p className="muted small">From: {m.files!.join(", ")}</p>}</div>)}
        {busy && <div className="msg assistant muted"><span className="spinner" /> Reading the results…</div>}
      </div>
      <div className="chat-input">
        <textarea rows={2} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} placeholder="Ask a question" aria-label="Question" />
        <button onClick={ask} disabled={!q.trim() || busy}>Send</button>
      </div>
    </section>
  );
}
