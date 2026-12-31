import { useEffect, useState } from "react";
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
          <img src={url} alt="状态转移图" />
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
