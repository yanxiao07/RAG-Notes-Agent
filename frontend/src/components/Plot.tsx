import { DiagramViewer } from "./StudyGraph";
import { createPortal } from "react-dom";
import { useState, useEffect, useRef } from "react";
import { init, use } from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import { LineChart, BarChart, PieChart, ScatterChart } from "echarts/charts";
import {
  TooltipComponent,
  GridComponent,
  LegendComponent,
} from "echarts/components";
import type { Chart } from "./VisualAnswer";
use([
  CanvasRenderer,
  LineChart,
  BarChart,
  PieChart,
  ScatterChart,
  TooltipComponent,
  GridComponent,
  LegendComponent,
]);
export default function Plot({
  chart,
  kind,
}: {
  chart: Chart;
  kind: Chart["kind"];
}) {
  const [preview, setPreview] = useState("");
  const snapshot = useRef<() => string>(() => "");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current!;
    const plot = init(el);
    const { columns, rows } = chart;
    const pie = kind === "pie",
      scatter = kind === "scatter";
    plot.setOption({
      animation: false,
      color: [
        "#127963",
        "#e39338",
        "#456cc5",
        "#bd6278",
        "#8059ad",
        "#749144",
        "#298faf",
      ],
      tooltip: {
        renderMode: "richText",
        confine: true,
        trigger: pie || scatter ? "item" : "axis",
      },
      legend: { type: "scroll", top: 6 },
      ...(pie
        ? {}
        : {
            grid: {
              left: 12,
              right: 22,
              bottom: 16,
              top: 55,
              containLabel: true,
            },
            xAxis: scatter
              ? { type: "value", scale: true }
              : {
                  type: "category",
                  data: rows.map((r) => String(r[0])),
                  axisLabel: { width: 75, overflow: "truncate" },
                },
            yAxis: { type: "value" },
          }),
      series: columns.slice(1).map((name, i) => ({
        type: kind,
        name,
        barMaxWidth: 58,
        symbolSize: 9,
        ...(pie
          ? {
              radius: ["30%", "57%"],
              center: ["50%", "57%"],
              label: { show: false },
            }
          : {}),
        data: rows.map((r) =>
          pie
            ? { name: String(r[0]), value: r[1] }
            : scatter
              ? [r[0], r[i + 1]]
              : r[i + 1],
        ),
      })),
    });
    snapshot.current = () =>
      plot.getDataURL({
        type: "png",
        pixelRatio: Math.min(
          3,
          4096 / Math.max(plot.getWidth(), plot.getHeight()),
        ),
        backgroundColor: "#fff",
      });
    const observer = new ResizeObserver(() => plot.resize());
    observer.observe(el);
    return () => {
      observer.disconnect();
      plot.dispose();
    };
  }, [chart, kind]);
  return (
    <>
      {" "}
      <div
        className="visual-chart"
        role="img"
        aria-label={chart.columns.join(" · ")}
        ref={ref}
      />
      <div className="turn-tools">
        <button type="button" onClick={() => setPreview(snapshot.current())}>
          放大查看图表
        </button>
        <button
          type="button"
          onClick={() => {
            const a = document.createElement("a");
            a.href = snapshot.current();
            a.download = "chart.png";
            a.click();
          }}
        >
          导出 PNG
        </button>
      </div>
      {preview &&
        createPortal(
          <DiagramViewer
            title="数据图表"
            format="png"
            src={preview}
            close={() => setPreview("")}
          />,
          document.body,
        )}
    </>
  );
}
