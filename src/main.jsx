import React from "react";
import "./index.css";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import AnnotateLayer from "./AnnotateLayer.jsx";

// AnnotateLayer sits beside App, not inside it, so it keeps working whichever
// view, panel or pop-out window is showing - and App.jsx stays untouched.
createRoot(document.getElementById("root")).render(
  <>
    <App />
    <AnnotateLayer />
  </>
);
