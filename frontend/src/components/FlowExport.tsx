import { useRef, useState } from "react";
import { getViewportForBounds, Panel, useReactFlow } from "@xyflow/react";
import { Download } from "lucide-react";

export function FlowExport() {
  const flow = useReactFlow();
  const ref = useRef<HTMLButtonElement>(null);
  const [state, setState] = useState("");
  async function download() {
    const viewport = ref.current
      ?.closest(".react-flow")
      ?.querySelector<HTMLElement>(".react-flow__viewport");
    const nodes = flow.getNodes();
    if (!viewport || !nodes.length) return;
    setState("导出中…");
    try {
      const { toPng } = await import("html-to-image");
      const bounds = flow.getNodesBounds(nodes);
      const scale = Math.min(
        2,
        4096 / (Math.max(bounds.width, bounds.height) + 120),
      );
      const width = Math.ceil((bounds.width + 120) * scale),
        height = Math.ceil((bounds.height + 120) * scale);
      const { x, y, zoom } = getViewportForBounds(
        bounds,
        width,
        height,
        0.001,
        2,
        0.1,
      );
      const a = document.createElement("a");
      a.href = await toPng(viewport, {
        backgroundColor: "#fff",
        width,
        height,
        pixelRatio: 1,
        skipFonts: true,
        style: {
          width: width + "px",
          height: height + "px",
          transform: "translate(" + x + "px," + y + "px) scale(" + zoom + ")",
        },
      });
      a.download = "knowledge-map.png";
      a.click();
      setState("");
    } catch {
      setState("导出失败，重试");
    }
  }
  return (
    <Panel position="top-right">
      <button
        type="button"
        ref={ref}
        disabled={state === "导出中…"}
        onClick={download}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 5,
          background: "white",
          color: "#146654",
          padding: "7px 10px",
          border: "1px solid #d7e6df",
          borderRadius: 10,
          cursor: "pointer",
        }}
      >
        <Download size={15} />
        {state || "导出 PNG"}
      </button>
    </Panel>
  );
}
