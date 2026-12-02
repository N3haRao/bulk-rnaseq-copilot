import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, type Job, type ScJob } from "../api";
import { Badge, Notice } from "../components/common";
import { fmtTime } from "../format";

export default function Runs() {
  const [runs, setRuns] = useState<Job[] | null>(null);
  const [sc, setSc] = useState<ScJob[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.runs().then(setRuns).catch((e) => setError((e as Error).message));
    api.sc.jobs().then(setSc).catch(() => undefined);
  }, []);

  if (error) return <Notice kind="fail">{error}</Notice>;
  if (!runs) return <p><span className="spinner" /> Loading…</p>;
  return (
    <>
      <h1>My analyses</h1>
      {runs.length === 0 && sc.length === 0 && <p className="muted">No analyses yet. <Link to="/">Start one</Link>.</p>}
      {runs.length > 0 && (
        <section className="card">
          <h2>Bulk RNA-seq</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Comparison</th><th>Dataset</th><th>Accounting for</th><th>Started</th><th>Status</th></tr></thead>
              <tbody>
                {runs.map((j) => (
                  <tr key={j.id}>
                    <td><Link to={`/runs/${j.id}`}>{j.settings.test_level} vs {j.settings.reference_level}</Link></td>
                    <td>{j.dataset}</td>
                    <td>{j.settings.covariates.join(", ") || "–"}</td>
                    <td>{fmtTime(j.created)}</td>
                    <td><Badge status={j.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {sc.length > 0 && (
        <section className="card">
          <h2>Single-cell RNA-seq</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Analysis</th><th>Samples</th><th>Cell types from</th><th>Started</th><th>Status</th></tr></thead>
              <tbody>
                {sc.map((j) => (
                  <tr key={j.id}>
                    <td><Link to={`/sc/${j.id}`}>{j.title}</Link></td>
                    <td>{j.samples?.length ?? "–"}{(j.config?.covariates as string[] | undefined)?.length ? " (paired)" : ""}</td>
                    <td>{String(j.config?.annotation_reference ?? "auto")}</td>
                    <td>{fmtTime(j.created)}</td>
                    <td><Badge status={j.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
