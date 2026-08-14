import React, { useEffect, useRef, useState } from "react";
import { AlertCircle, LoaderCircle } from "lucide-react";

const api = window.api;

/**
 * Hosts one custom panel in a sandboxed iframe.
 *
 * The iframe runs on the cdc-panel:// origin with `allow-scripts` only — no
 * same-origin access to the renderer, no Node, no network. Everything it can
 * do goes through postMessage, and the main process authorises each call
 * against the panel's declared permissions.
 */
export default function PanelFrame({ panel, theme }) {
  const ref = useRef(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    const onMessage = async (event) => {
      const frame = ref.current;
      // Only trust messages from this panel's own iframe.
      if (!frame || event.source !== frame.contentWindow) return;
      const msg = event.data;
      if (!msg || typeof msg !== "object") return;

      if (msg.type === "panel:ready") { setReady(true); return; }

      if (msg.type === "panel:request") {
        const res = await api.panels.request(panel.id, msg.method, msg.params);
        frame.contentWindow.postMessage(
          res.ok
            ? { type: "host:response", id: msg.id, ok: true, result: res.result }
            : { type: "host:response", id: msg.id, ok: false, error: res.error, code: res.code },
          "*"
        );
      }
    };

    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [panel.id]);

  // Push theme changes down to the panel.
  useEffect(() => {
    ref.current?.contentWindow?.postMessage({ type: "host:theme", theme }, "*");
  }, [theme, ready]);

  const onLoad = () => {
    ref.current?.contentWindow?.postMessage({ type: "host:init", theme }, "*");
    // Panels that never call ready() still shouldn't show a spinner forever.
    setTimeout(() => setReady(true), 1200);
  };

  if (panel.broken) {
    return (
      <div className="flex h-full flex-col gap-1.5 overflow-auto p-3 text-xs text-destructive">
        <div className="flex items-center gap-1.5 font-semibold">
          <AlertCircle className="size-4" /> Panel failed to load
        </div>
        {(panel.errors || []).map((e, i) => <div key={i} className="text-muted-foreground">{e}</div>)}
      </div>
    );
  }

  return (
    <div className="relative h-full w-full">
      {!ready && (
        <div className="absolute inset-0 flex items-center justify-center text-faint">
          <LoaderCircle className="size-4 animate-spin" />
        </div>
      )}
      <iframe
        ref={ref}
        title={panel.name}
        src={`cdc-panel://${panel.id}/`}
        onLoad={onLoad}
        onError={() => setError("Failed to load panel entry")}
        sandbox="allow-scripts"
        className="h-full w-full border-0 bg-background"
      />
      {error && <div className="absolute inset-x-0 bottom-0 bg-destructive/10 p-2 text-xs text-destructive">{error}</div>}
    </div>
  );
}
