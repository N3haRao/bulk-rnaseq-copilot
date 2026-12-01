"""Sashimi plot with pyGenomeTracks: run by the site with pyGenomeTracks' own Python, e.g.

    $COPILOT_HOME/envs/pygenometracks/bin/python sashimi_pgt.py --ini tracks.ini --region chr1:500-8900 --out plot.svg

It imports nothing from the site: pyGenomeTracks lives in its own environment (ops/install_pygenometracks.sh).
The site (app/igv.py) writes the tracks file: per sample or group a bedgraph of coverage with a links track overlaid
on it (overlay_previous = yes), so each junction is an arc from the end of one exon to the start of the next.

pyGenomeTracks draws the arcs; this script adds what a sashimi plot needs and pyGenomeTracks does not do:
  * the junction's read count written at the top of its arc (the links file's score column);
  * arc thickness from the reads relative to the track's largest junction (pyGenomeTracks: 0.5 * sqrt(score),
    which gets very thick for deep junctions);
  * a note under the figure.
"""

import argparse
import math

from pygenometracks.tracks.LinksTrack import LinksTrack
from pygenometracks.tracksClass import PlotTracks

_plot, _plot_arcs = LinksTrack.plot, LinksTrack.plot_arcs


def _reads_label(v: float) -> str:
    return f"{v:.0f}" if v >= 10 or float(v).is_integer() else f"{v:.1f}"


def plot(self, ax, chrom_region, region_start, region_end):
    """Before drawing a links track: its largest score in the region (for the arc thickness), and no labels yet."""
    scores = [iv.data[4] for tree in self.interval_tree.values() for iv in tree
              if isinstance(iv.data[4], (int, float)) and not math.isnan(iv.data[4])]
    self._vmax = max(scores or [1.0]) or 1.0
    self._labels = []
    _plot(self, ax, chrom_region, region_start, region_end)
    # labels after all arcs: biggest first, a smaller one is left out when it would sit on a bigger one
    ylim = ax.get_ylim()
    yspan = abs(ylim[1] - ylim[0]) or 1
    xspan = abs(region_end - region_start) or 1
    placed = []
    for c, half_w, h, v in sorted(self._labels, key=lambda t: -t[3]):
        # at the top of the arc; when that is off screen, on the arc where it leaves the view
        x = min(max(c, region_start + 0.03 * xspan), region_end - 0.03 * xspan)
        y = h * math.sqrt(max(0.0, 1 - ((x - c) / half_w) ** 2)) if half_w else h
        if any(abs(x - px) < 0.035 * xspan and abs(y - py) < 0.09 * yspan for px, py in placed):
            continue
        placed.append((x, y))
        ax.text(x, y, _reads_label(v), ha="center", va="center", fontsize=7, color="#222", clip_on=True, zorder=5,
                bbox=dict(boxstyle="round,pad=0.12", fc="white", ec="none", alpha=0.85))


def plot_arcs(self, ax, interval):
    v = interval.data[4]
    if isinstance(v, (int, float)) and not math.isnan(v) and self.properties.get("line_width") is None:
        self.current_line_width = 0.6 + 2.4 * (v / self._vmax)
    _plot_arcs(self, ax, interval)
    width = interval.end - interval.begin
    level = self.properties["compact_arcs_level"]
    height = math.sqrt(width) if level == "1" else 1000 if level == "2" else width
    if isinstance(v, (int, float)) and not math.isnan(v):
        self._labels.append((interval.begin + width / 2, width / 2, height, v))


LinksTrack.plot, LinksTrack.plot_arcs = plot, plot_arcs


def main(argv=None):
    p = argparse.ArgumentParser()
    p.add_argument("--ini", required=True)
    p.add_argument("--region", required=True)          # chr:start-end, 1-based
    p.add_argument("--out", required=True)             # .svg / .png / .pdf
    p.add_argument("--title", default=None)
    p.add_argument("--note", default=None)
    p.add_argument("--width", type=float, default=25.0)   # cm
    p.add_argument("--dpi", type=int, default=200)
    a = p.parse_args(argv)
    chrom, rng = a.region.rsplit(":", 1)
    start, end = (int(x.replace(",", "")) for x in rng.split("-"))
    tracks = PlotTracks(a.ini, fig_width=a.width, dpi=a.dpi, fontsize=8, track_label_width=0.2,
                        plot_regions=[(chrom, start - 1, end)])
    fig = tracks.plot(a.out, chrom, start - 1, end, title=a.title)
    if a.note:
        fig.text(0.01, 0.003, a.note, fontsize=6.5, color="#666", va="bottom")
        fig.savefig(a.out, dpi=a.dpi, transparent=False)


if __name__ == "__main__":
    main()
