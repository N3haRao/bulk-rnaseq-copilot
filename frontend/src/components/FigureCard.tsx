import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import Chart, { type ChartSpec } from "./Chart";

// One code bank figure: the interactive version when the server can build it from the figure's table, with the
// code bank's own PNG one click away (and always downloadable, for papers). The chart data is fetched when the card
// scrolls into view.

export type FigureItem = { key: string; title: string; caption?: string; png: string; download: string };

const specUrl = (png: string) => png.replace("/files/", "/figspec/");

// A chart that fails to draw (unexpected data) shows the code bank's image instead of breaking the page
class Fallback extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e: unknown) { console.warn("Interactive figure failed; showing the image instead.", e); }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

export function FigureCard({ f }: { f: FigureItem }) {
  const ref = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(false);
  const [spec, setSpec] = useState<ChartSpec | null | undefined>(undefined);
  const [mode, setMode] = useState<"chart" | "image">("chart");
  const [zoom, setZoom] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || visible) return;
    if (!("IntersectionObserver" in window)) { setVisible(true); return; }
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) setVisible(true); }, { rootMargin: "300px" });
    io.observe(el);
    return () => io.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    let live = true;
    fetch(specUrl(f.png)).then((r) => (r.ok ? r.json() : { spec: null })).then((d) => { if (live) setSpec(d.spec ?? null); })
      .catch(() => { if (live) setSpec(null); });
    return () => { live = false; };
  }, [visible, f.png]);

  const showChart = spec && mode === "chart";
  return (
    <figure className={`figure-card${showChart ? " interactive" : ""}`} ref={ref}>
      <div className="figure-head">
        <strong>{f.title}</strong>
        <span className="spacer" />
        {spec && (
          <div className="seg" role="group" aria-label="Figure view">
            <button type="button" className={mode === "chart" ? "on" : ""} onClick={() => setMode("chart")}>Interactive</button>
            <button type="button" className={mode === "image" ? "on" : ""} onClick={() => setMode("image")}>Code bank figure</button>
          </div>
        )}
        <a className="small" href={f.download} title="The code bank's figure (PNG), for papers">PNG</a>
      </div>
      {showChart ? <Fallback fallback={<img src={f.png} alt={f.title} />}><Chart spec={spec} name={f.key.replace(/\.png$/, "").replace(/[^A-Za-z0-9]+/g, "_")} source={f.png} /></Fallback>
        : spec !== undefined ? <img src={f.png} alt={f.title} loading="lazy" onClick={() => setZoom(true)} title="Click to enlarge" />
        : <div className="figure-placeholder muted small"><span className="spinner" /> Loading…</div>}
      {f.caption && <figcaption>{f.caption}</figcaption>}
      {zoom && <div className="lightbox" onClick={() => setZoom(false)} role="dialog" aria-label="Enlarged figure"><img src={f.png} alt="" /></div>}
    </figure>
  );
}

export function FigureCards({ items, empty }: { items: FigureItem[]; empty?: string }) {
  if (!items.length) return empty ? <p className="muted">{empty}</p> : null;
  return <div className="figure-cards">{items.map((f) => <FigureCard key={f.key} f={f} />)}</div>;
}
