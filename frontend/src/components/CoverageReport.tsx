import type { Citation, EvidenceCoverage } from "../api";
import "./coverage.css";

const labels = {
  found: "有依据",
  added: "补检找到",
  conflict: "有冲突",
  missing: "缺少依据",
};
export function CoverageReport({
  report,
  citations,
  onSelect,
}: {
  report: EvidenceCoverage;
  citations: Citation[];
  onSelect: (c: Citation, field: string) => void;
}) {
  const { cells } = report;
  if (!cells.length) return null;
  const covered = cells.filter(
    (c) => c.state === "found" || c.state === "added",
  ).length;
  const conflicts = cells.filter((c) => c.state === "conflict").length;
  const subjects = [...new Set(cells.map((c) => c.field.split(" · ")[0]))];
  const aspects = [
    ...new Set(cells.map((c) => c.field.split(" · ")[1]).filter(Boolean)),
  ];
  const status = (cell: EvidenceCoverage["cells"][number]) => (
    <div className={"coverage-state " + cell.state}>
      <span>{labels[cell.state]}</span>
      {cell.citations.map((n) => {
        const citation = citations.find((c) => c.citationIndex === n);
        return citation ? (
          <button
            type="button"
            key={n}
            aria-label={cell.field + " 引用 " + n}
            title={citation.title}
            onClick={() => onSelect(citation, cell.field)}
          >
            {n}
          </button>
        ) : null;
      })}
    </div>
  );
  return (
    <section
      aria-label="证据覆盖"
      className={conflicts ? "coverage disputed" : "coverage"}
    >
      <header>
        <strong>证据覆盖</strong>
        <span>
          {conflicts
            ? conflicts + " 项存在冲突"
            : covered + " / " + cells.length + " 项有依据"}
        </span>
      </header>
      {aspects.length ? (
        <div className="coverage-scroll">
          <table>
            <thead>
              <tr>
                <th scope="col">算法</th>
                {aspects.map((a) => (
                  <th key={a} scope="col">
                    {a}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {subjects.map((subject) => (
                <tr key={subject}>
                  <th scope="row">{subject}</th>
                  {aspects.map((a) => {
                    const cell = cells.find(
                      (c) => c.field === subject + " · " + a,
                    );
                    return <td key={a}>{cell ? status(cell) : "—"}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        cells.map((cell) => (
          <div className="coverage-row" key={cell.field}>
            <span>{cell.field}</span>
            {status(cell)}
          </div>
        ))
      )}
      {(report.retried || report.stop) && (
        <footer>
          {report.retried
            ? "已补检 · 新增 " + report.newSources + " 条证据"
            : "未补检"}
          {report.stop && " · " + report.stop}
        </footer>
      )}
    </section>
  );
}
