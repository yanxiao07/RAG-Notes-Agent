import { createPortal } from "react-dom";
import { TransformWrapper, TransformComponent } from "react-zoom-pan-pinch";
import { Maximize2, Minus, Plus, X, Scan } from "lucide-react";
import { useEffect, useState, useRef } from "react";
import "./study-chat.css";

function graph(source: string) {
  if (source.length > 6000) throw Error();
  const data = JSON.parse(source);
  const nodes = new Map<string, string>();
  function label(x: unknown) {
    if (typeof x !== "string" || x.length > 48 || /[\x00-\x1f]/.test(x))
      throw Error();
    return JSON.stringify(x);
  }
  function node(x: string) {
    label(x);
    if (!x.trim()) throw Error();
    if (!nodes.has(x)) nodes.set(x, "n" + nodes.size);
    return nodes.get(x);
  }
  const start = node(data.start);
  if (
    !Array.isArray(data.edges) ||
    !data.edges.length ||
    data.edges.length > 40
  )
    throw Error();
  const edges = data.edges.map((edge: unknown) => {
    if (!Array.isArray(edge) || edge.length !== 3) throw Error();
    return (
      node(edge[0]) +
      " -> " +
      node(edge[2]) +
      " [label=" +
      label(edge[1]) +
      "];"
    );
  });
  if (nodes.size > 20) throw Error();
  const declarations = Array.from(
    nodes,
    ([name, id]) =>
      id +
      " [label=" +
      label(name) +
      (id === start ? ',fillcolor="#dcf2e9",color="#13715a"' : "") +
      "];",
  );
  return (
    'digraph {rankdir=LR; graph [pad=0.24,nodesep=0.4,ranksep=0.75];node [fontname="sans-serif",shape=circle,style=filled,color="#91aba4",fillcolor="#f7faf9",penwidth=1.5];edge [fontname="sans-serif",color="#36524a",arrowsize=0.7]; entry[shape=point,width=0.08];entry -> ' +
    start +
    ";" +
    declarations.join("") +
    edges.join("") +
    "}"
  );
}
let renderer: Promise<import("@viz-js/viz").Viz> | undefined;
export function StudyGraph({ source }: { source: string }) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let active = true;
    async function draw() {
      try {
        const dot = graph(source);
        renderer ??= import("@viz-js/viz").then((v) => v.instance());
        const svg = (await renderer).renderString(dot, { format: "svg" });
        if (active)
          setUrl("data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg));
      } catch {
        if (active) setUrl("");
      }
    }
    void draw();
    return () => {
      active = false;
    };
  }, [source]);
  if (url === undefined) return <p role="status">正在绘制状态图…</p>;
  return (
    <figure className="study-graph">
      {url ? (
        <>
          <figcaption>
            状态转移图
            <a href={url} download="diagram.svg">
              下载 SVG
            </a>
          </figcaption>
          <button
            className="diagram-open"
            type="button"
            aria-label="放大查看状态转移图"
            onClick={() => setOpen(true)}
          >
            <img src={url} alt="状态转移图" />
            <span>
              <Maximize2 size={15} />
              放大查看
            </span>
          </button>
          {open &&
            createPortal(
              <DiagramViewer src={url} close={() => setOpen(false)} />,
              document.body,
            )}
        </>
      ) : (
        <p>图形数据不完整，已显示原文。</p>
      )}
      <details open={!url}>
        <summary>查看图形数据</summary>
        <pre>{source}</pre>
      </details>
    </figure>
  );
}

export function DiagramViewer({
  src,
  close,
  title = "状态转移图",
  format = "svg",
}: {
  src: string;
  close: () => void;
  title?: string;
  format?: "svg" | "png";
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [scale, setScale] = useState(100);
  useEffect(() => {
    const d = dialog.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-label="图解阅读器"
      className="diagram-viewer"
      onCancel={close}
    >
      <TransformWrapper
        minScale={1}
        maxScale={16}
        centerOnInit
        onTransform={(_, s) => setScale(Math.round(s.scale * 100))}
      >
        {({ zoomIn, zoomOut, resetTransform }) => (
          <>
            <header>
              <strong>{title}</strong>
              <a download={"diagram." + format} href={src}>
                下载 {format.toUpperCase()}
              </a>
              <button aria-label="关闭图解" onClick={close}>
                <X />
              </button>
            </header>
            <TransformComponent
              wrapperStyle={{ width: "100%", height: "100%", minHeight: 0 }}
              contentStyle={{ width: "100%", height: "100%" }}
            >
              <img draggable={false} src={src} alt={"放大的" + title} />
            </TransformComponent>
            <footer>
              <button
                aria-label="缩小图解"
                disabled={scale <= 100}
                onClick={() => zoomOut(0.4)}
              >
                <Minus />
              </button>
              <output>{scale}%</output>
              <button
                aria-label="放大图解"
                disabled={scale >= 1600}
                onClick={() => zoomIn(0.4)}
              >
                <Plus />
              </button>
              <button aria-label="适应窗口" onClick={() => resetTransform()}>
                <Scan />
              </button>
              <small>滚轮或双指缩放 · 拖动平移</small>
            </footer>
          </>
        )}
      </TransformWrapper>
    </dialog>
  );
}
