import React, { useEffect, useState, useCallback } from "react";

/**
 * Inspect overlay.
 *
 * Toggled with Ctrl/Cmd+Shift+I. Draws a labelled boundary around every
 * element carrying data-region="Name", with its measured size in pixels and
 * the share of the window it occupies.
 *
 * Purely diagnostic — it renders nothing and costs nothing when inactive, and
 * never intercepts pointer events.
 */
export default function InspectOverlay({ active, onClose }) {
  const [regions, setRegions] = useState([]);
  const [hover, setHover] = useState(null);

  const measure = useCallback(() => {
    if (!active) return;
    const nodes = [...document.querySelectorAll("[data-region]")];
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    setRegions(nodes.map((el, i) => {
      const r = el.getBoundingClientRect();
      return {
        key: `${el.dataset.region}-${i}`,
        name: el.dataset.region,
        kind: el.dataset.regionKind || "region",
        top: r.top, left: r.left, width: r.width, height: r.height,
        pctW: ((r.width / vw) * 100).toFixed(0),
        pctH: ((r.height / vh) * 100).toFixed(0),
        pctArea: (((r.width * r.height) / (vw * vh)) * 100).toFixed(1),
      };
    }).filter((r) => r.width > 0 && r.height > 0));
  }, [active]);

  useEffect(() => {
    if (!active) { setRegions([]); return; }
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(document.body);
    window.addEventListener("resize", measure);
    const t = setInterval(measure, 500); // catches layout changes from state
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
      clearInterval(t);
    };
  }, [active, measure]);

  if (!active) return null;

  const palette = ["#B0472B", "#3C6B39", "#2F5D8A", "#8A5A2B", "#6B3F7A", "#B8862B"];

  return (
    <div className="pointer-events-none fixed inset-0 z-[9999]">
      {regions.map((r, i) => {
        const colour = palette[i % palette.length];
        const isHover = hover === r.key;
        return (
          <div key={r.key}>
            <div
              style={{
                position: "absolute",
                top: r.top, left: r.left, width: r.width, height: r.height,
                border: `2px solid ${colour}`,
                background: isHover ? `${colour}22` : `${colour}0D`,
                borderRadius: 4,
                transition: "background .1s",
              }}
            />
            <div
              onMouseEnter={() => setHover(r.key)}
              onMouseLeave={() => setHover(null)}
              style={{
                position: "absolute",
                top: Math.max(0, r.top + 2),
                left: Math.max(0, r.left + 2),
                background: colour,
                color: "#fff",
                fontSize: 10,
                fontWeight: 700,
                fontFamily: "ui-monospace, Menlo, monospace",
                padding: "2px 5px",
                borderRadius: 3,
                pointerEvents: "auto",
                whiteSpace: "nowrap",
                lineHeight: 1.35,
                boxShadow: "0 1px 3px rgba(0,0,0,.3)",
              }}
            >
              {r.name}
              <span style={{ opacity: 0.75, fontWeight: 500 }}>
                {"  "}{Math.round(r.width)}×{Math.round(r.height)}
                {"  "}{r.pctArea}% of window
              </span>
            </div>
          </div>
        );
      })}

      <div
        style={{
          position: "absolute", bottom: 12, right: 12,
          background: "rgba(20,18,16,.92)", color: "#F5F1EA",
          padding: "10px 14px", borderRadius: 10, fontSize: 12,
          fontFamily: "-apple-system, BlinkMacSystemFont, sans-serif",
          pointerEvents: "auto", boxShadow: "0 8px 24px rgba(0,0,0,.35)",
          maxWidth: 300,
        }}
      >
        <div style={{ fontWeight: 700, marginBottom: 4 }}>Inspect mode</div>
        <div style={{ opacity: 0.8, lineHeight: 1.5 }}>
          {regions.length} regions · window {window.innerWidth}×{window.innerHeight}
        </div>
        <div style={{ opacity: 0.6, marginTop: 6, fontSize: 11 }}>
          Ctrl/Cmd+Shift+I to toggle
        </div>
        <button
          onClick={onClose}
          style={{
            marginTop: 8, width: "100%", padding: "5px 0", borderRadius: 6,
            border: "1px solid rgba(255,255,255,.25)", background: "transparent",
            color: "#F5F1EA", fontSize: 11.5, cursor: "pointer",
          }}
        >
          Close
        </button>
      </div>
    </div>
  );
}
