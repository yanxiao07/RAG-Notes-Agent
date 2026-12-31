import { useState, type CSSProperties } from "react";
import data from "../experiment.json";
const labels = {
  keyword: "关键词",
  dense: "BGE 向量",
  hybrid: "混合召回",
  rule: "混合 + 规则",
  cross: "本地交叉编码器",
};
const keys = Object.keys(labels) as Array<keyof typeof labels>;
const pct = (value: number) => (100 * value).toFixed(2) + "%";
export function Experiment() {
  const [index, setIndex] = useState(
    Math.max(
      0,
      data.rows.findIndex(
        (r) =>
          !r.expected.includes(r.results.hybrid[0]) &&
          r.expected.includes(r.results.cross[0]),
      ),
    ),
  );
  const row = data.rows[index];
  return (
    <details className="ablation">
      <summary>检索消融实验</summary>
      <p>
        固定样本 · {data.rows.length} 道可回答的合成检索题，排除 {data.excluded}{" "}
        道无答案题。条形长度表示首位命中率。耗时含召回与排序，不含生成。
      </p>
      <section>
        <table aria-label="算法对照">
          <thead>
            <tr>
              {[
                "策略",
                "首位命中",
                "Recall@5",
                "MRR@5",
                "nDCG@5",
                "P50 ms",
                "P95 ms",
              ].map((t) => (
                <th key={t}>{t}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {keys.map((k) => {
              const s = data.summary[k];
              return (
                <tr key={k}>
                  <th scope="row">{labels[k]}</th>
                  <td style={{ "--v": pct(s.top1) } as CSSProperties}>
                    {pct(s.top1)}
                  </td>
                  <td>{pct(s.recall)}</td>
                  <td>{s.mrr.toFixed(4)}</td>
                  <td>{s.ndcg.toFixed(4)}</td>
                  <td>{s.p50}</td>
                  <td>{s.p95}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      <h4>逐题核对</h4>
      <select
        aria-label="查看实验问题"
        value={index}
        onChange={(e) => setIndex(Number(e.target.value))}
      >
        {data.rows.map((r, i) => (
          <option key={r.id} value={i}>
            {r.query}
          </option>
        ))}
      </select>
      <p>标准来源 · {row.expected.join("、")}</p>
      <section>
        <table aria-label="来源排名">
          <tbody>
            {keys.map((k) => (
              <tr key={k}>
                <th>{labels[k]}</th>
                <td>
                  {row.results[k].map((title, i) => (
                    <span
                      key={i}
                      style={{
                        color: row.expected.includes(title)
                          ? "#096645"
                          : "#707b76",
                      }}
                    >
                      {i + 1}. {title}
                      {row.expected.includes(title) ? " ✓" : ""}　
                    </span>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <p>
        独立课程核验 · 共 {data.checks.count} 题。单次检索通过{" "}
        {data.checks.passed[1]} 题，允许一次补检通过 {data.checks.passed[2]}{" "}
        题。以上为离线回放，不反映当前知识库的准确率。
      </p>
    </details>
  );
}
