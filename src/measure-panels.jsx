/**
 * Isolated layout harness for the pane / panel surfaces. Renders the REAL
 * SplitView and Workspace against stubbed data, so scroll behaviour can be
 * measured without booting all of App.jsx.
 */
import "./index.css";
import "./measure-shim.js";
import React from "react";
import { createRoot } from "react-dom/client";
import SplitView from "./SplitView.jsx";
import { paletteFor } from "./presets.js";

const c = paletteFor("ember", "light");

const TallChat = () => (
  <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
    <div style={{ flex: 1, minHeight: 0, overflow: "auto", padding: 12 }}>
      {Array.from({ length: 60 }, (_, i) => <p key={i}>chat line {i}</p>)}
    </div>
    <div style={{ borderTop: `1px solid ${c.borderSoft}`, padding: 12 }}>
      <textarea rows={2} style={{ width: "100%" }} />
    </div>
  </div>
);

createRoot(document.getElementById("root")).render(
  <div style={{ height: "100vh", display: "flex", flexDirection: "column" }}>
    <SplitView layout="columns" c={c} renderChat={() => <TallChat />} renderProjects={() => <div />} />
  </div>
);
