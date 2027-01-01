import { FlowExport } from "./FlowExport";
import { Picker } from "./ChatPicker";
import { useEffect, useState, useRef } from "react";
import { Background, Controls, ReactFlow, MarkerType } from "@xyflow/react";
import { GraduationCap, ArrowRight, Waypoints } from "lucide-react";
import {
  api,
  type KnowledgeMindMap,
  type Note,
  type MindMapGraph,
} from "../api";
import {
  readLinks,
  changeLinks,
  changeStudy,
  type Link,
  type Entry,
} from "../learning";
import { mapTopics, planLesson, setParent } from "../mastery";
import { FitOnResize, toFlowEdges, toFlowNodes } from "./MindMapPanel";
import { AnswerBlock } from "./VisualAnswer";
import "./mastery.css";

type Props = {
  knowledgeBaseId: string;
  library: string;
  items: Entry[];
  notes: Note[];
  now: Date;
  start: (rows: Entry[]) => void;
  refresh: () => Promise<void>;
};
type Lesson = Awaited<ReturnType<typeof api.teach>>;
const actions = {
  review: "到期回忆",
  probe: "基础诊断",
  repair: "针对纠错",
  transfer: "迁移挑战",
};
const colors = {
  初测: "#466899",
  未测: "#65736e",
  已通过: "#157053",
  仅自评: "#675493",
  到期: "#a06010",
  待巩固: "#ab4621",
};

function canvas(
  base: MindMapGraph | undefined,
  topics: ReturnType<typeof mapTopics>,
  goal: string,
  links: Link[],
  dimensions: Map<string, { width: number; height: number }>,
) {
  const originals = base?.nodes ?? [];
  const ids = new Map(
    originals
      .filter((n) => n.kind !== "root")
      .map((n) => [n.label.trim(), n.id]),
  );
  const extra = [...topics.keys()].filter((name) => !ids.has(name));
  const x = originals.reduce((max, n) => Math.max(max, n.position.x + 265), 0);
  const nodes = [
    ...originals,
    ...extra.map((label, i) => {
      const id = "local:" + i;
      ids.set(label, id);
      return {
        id,
        label,
        kind: "topic",
        position: { x: x + Math.floor(i / 6) * 238, y: (i % 6) * 96 },
      };
    }),
  ];
  const graph = { nodes, edges: base?.edges ?? [] };
  return {
    nodes: toFlowNodes(graph).map((node) => {
      const n = { ...node, measured: dimensions.get(node.id) };
      const name = n.data.label.trim();
      const topic = topics.get(name);
      if (!topic || n.data.kind === "root") return n;
      const color = colors[topic.state];
      return {
        ...n,
        ariaLabel: name + " " + topic.state,
        style: {
          background: name === goal ? "#edfaf4" : "white",
          width: 194,
          padding: "9px 12px",
          borderRadius: 12,
          border: "1px solid " + (name === goal ? "#16755a" : "#dae4de"),
          textAlign: "left" as const,
          boxShadow:
            name === goal ? "0 0 0 3px #bfe2d37a" : "0 2px 6px #18372c08",
        },
        data: {
          ...n.data,
          name,
          label: (
            <>
              <strong title={name}>{name}</strong>
              <span style={{ color }}>
                ●　{topic.state}　
                {topic.quizzes.length ? topic.quizzes.length + " 题" : ""}
              </span>
            </>
          ),
        },
      };
    }),
    edges: [
      ...toFlowEdges(graph),
      ...links.flatMap(([child, parent], i) => {
        const source = ids.get(parent),
          target = ids.get(child);
        return source && target
          ? [
              {
                id: "prereq:" + i,
                type: "smoothstep",
                source,
                target,
                style: {
                  stroke: "#12755a",
                  strokeWidth: 2,
                  strokeDasharray: "5 4",
                },
                markerEnd: { type: MarkerType.ArrowClosed, color: "#12755a" },
              },
            ]
          : [];
      }),
    ],
  };
}

export default function Mastery({
  knowledgeBaseId,
  library,
  items,
  notes,
  now,
  start,
  refresh,
}: Props) {
  const dimensions = useRef(
    new Map<string, { width: number; height: number }>(),
  );
  const [maps, load] = useState<KnowledgeMindMap[]>();
  const [mapId, select] = useState("");
  const [links, setLinks] = useState<Link[]>([]);
  const [selected, choose] = useState("");
  const [manual, add] = useState<string[]>([]);
  const [lesson, show] = useState<
    Lesson & { topic: string; attempt: number }
  >();
  const [saved, undo] = useState("");
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  const [lookup, check] = useState(false);
  useEffect(() => {
    let active = true;
    void Promise.all([api.listMindMaps(knowledgeBaseId), readLinks(library)])
      .then(([data, stored]) => {
        if (active) {
          load(data.items);
          select(data.items[0]?.id ?? "");
          setLinks(stored);
        }
      })
      .catch(() => {
        if (active) {
          load([]);
          warn("未能载入导图或先修关系，暂按本地练习显示。");
        }
      });
    return () => {
      active = false;
    };
  }, [library, knowledgeBaseId]);
  const map = maps?.find((m) => m.id === mapId);
  const base = map?.graph;
  const topics = mapTopics(items, base, now, [
    ...notes.map((n) => n.title.trim()),
    ...manual,
  ]);
  const names = [...topics.keys()].sort((a, b) => a.localeCompare(b, "zh"));
  const ranked = [...topics.values()];
  const earliest = ranked
    .filter((t) => t.due.length)
    .sort((a, b) => +a.due[0].card.due - +b.due[0].card.due)[0];
  const weakest = ranked
    .filter((t) => t.weak.length)
    .sort((a, b) => b.weak.length - a.weak.length)[0];
  const goal = topics.has(selected)
    ? selected
    : (earliest?.topic ?? weakest?.topic ?? names[0]);
  const plan = goal ? planLesson(topics, goal, links) : null;
  const data = plan && topics.get(plan.topic);
  function target(next: string) {
    choose(next);
    show(undefined);
    undo("");
    warn("");
  }
  async function parent(next: string) {
    wait(true);
    try {
      await changeLinks(library, (old) => setParent(old, goal, next));
      setLinks(await readLinks(library));
      target(goal);
    } catch (e) {
      warn(e instanceof Error ? e.message : "保存先修关系失败。");
    } finally {
      wait(false);
    }
  }
  async function teach() {
    if (!plan) return;
    choose(goal);
    const { topic, strategy, focus, due } = plan;
    if (strategy === "review") {
      start(due);
      return;
    }
    wait(true);
    warn("");
    try {
      const result = await api.teach(knowledgeBaseId, {
        topic,
        strategy,
        focus,
        useLibrary: lookup,
      });
      show({ ...result, topic, attempt: (lesson?.attempt ?? 0) + 1 });
      undo("");
    } catch (e) {
      warn(e instanceof Error ? e.message : "生成失败，可先复习原题。");
    } finally {
      wait(false);
    }
  }
  async function discard() {
    try {
      await changeStudy(library, (rows) =>
        rows.filter((r) => r.id !== saved || r.card.reps !== 1),
      );
      await refresh();
      undo("");
      show(undefined);
    } catch {
      warn("记录更新失败，请刷新。");
    }
  }
  if (!maps) return <p role="status">正在整理本库知识点…</p>;
  const opts = names.map((name) => ({
    value: name,
    label: name,
    hint: topics.get(name)?.state,
    icon: GraduationCap,
  }));
  const parentName = new Map(links).get(goal);
  return (
    <div className="mastery">
      <div className="mapbar">
        {maps.length > 0 && (
          <Picker
            label="选择思维导图"
            value={mapId}
            disabled={busy}
            options={[
              ...maps.map((m) => ({
                value: m.id,
                label: m.title,
                icon: Waypoints,
              })),
              { value: "", label: "仅学习记录与笔记", icon: Waypoints },
            ]}
            onChange={(id) => {
              dimensions.current.clear();
              select(id);
              target("");
            }}
          />
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const input = e.currentTarget.elements.namedItem(
              "topic",
            ) as HTMLInputElement;
            const text = input.value.trim();
            if (text) {
              add((old) => (old.includes(text) ? old : [...old, text]));
              target(text);
              input.value = "";
            }
          }}
        >
          <input
            name="topic"
            placeholder="输入想学的知识点"
            aria-label="新知识点"
            maxLength={100}
            disabled={busy}
          />
          <button disabled={busy}>设为目标</button>
        </form>
      </div>
      {error && <p role="alert">{error}</p>}
      {!plan || !data ? (
        <p>
          请输入一个目标，或从「思维导图」创建课程结构。答题后会自动保留该知识点。
        </p>
      ) : (
        <>
          <div className="map-grid">
            <article>
              <h2>
                <Waypoints />
                知识掌握度　<small>{names.length} 个主题</small>
              </h2>
              <div className="skill-flow">
                <ReactFlow
                  key={JSON.stringify([mapId, names])}
                  {...canvas(base, topics, goal, links, dimensions.current)}
                  onNodesChange={(changes) => {
                    for (const change of changes)
                      if (change.type === "dimensions" && change.dimensions)
                        dimensions.current.set(change.id, change.dimensions);
                  }}
                  nodesDraggable={false}
                  nodesConnectable={false}
                  fitView
                  minZoom={0.12}
                  fitViewOptions={{ padding: 0.14, maxZoom: 1.1 }}
                  onNodeClick={(_, node) => {
                    if (!busy && "name" in node.data)
                      target(String(node.data.name));
                  }}
                >
                  <FitOnResize />
                  <Controls showInteractive={false} />
                  <FlowExport />
                  <Background gap={18} color="#c9d9d0" />
                </ReactFlow>
              </div>
              <p>
                实线为导图结构，虚线为手动确认的先修关系。按同名主题合并学习记录。
              </p>
              <details>
                <summary>如何判断掌握程度？</summary>
                <p>
                  未测或仅自评不代表能力低。只有一道自测标为初测。至少两道自测、没有待巩固错题和到期任务才标为已通过。到期优先回忆。
                </p>
              </details>
            </article>
            <article className="coach-plan">
              <h2>
                <GraduationCap /> 教学 Agent
              </h2>
              <div>
                学习目标
                <Picker
                  label="学习目标"
                  options={opts}
                  value={goal}
                  disabled={busy}
                  onChange={target}
                />
              </div>
              <div>
                直接先修
                <Picker
                  label="直接先修"
                  options={[
                    { value: "", label: "未指定", icon: Waypoints },
                    ...opts.filter((o) => o.value !== goal),
                  ]}
                  value={parentName ?? ""}
                  disabled={busy}
                  onChange={(value) => void parent(value)}
                />
              </div>
              <div className="tutor-path">
                {plan.path.map((t) => (
                  <span
                    key={t}
                    aria-current={t === plan.topic ? "step" : undefined}
                  >
                    {t}
                  </span>
                ))}
              </div>
              <div aria-live="polite">
                <strong>
                  {data.state} · {plan.topic}
                </strong>
                <p>
                  首答正确 {data.right}/{data.quizzes.length}　待巩固{" "}
                  {data.weak.length}　到期 {data.due.length}
                </p>
                <p>{plan.reason}</p>
              </div>
              {plan.strategy !== "review" && (
                <>
                  <label className="tutor-check">
                    <input
                      type="checkbox"
                      checked={lookup}
                      disabled={busy}
                      onChange={(e) => check(e.target.checked)}
                    />
                    结合本库资料
                  </label>
                  <small>
                    发送当前主题{plan.focus ? "、错选与提示" : ""}
                    {lookup ? "及最多三段资料" : ""}至已配置模型。
                  </small>
                </>
              )}
              <button
                className="teach-next"
                disabled={busy}
                onClick={() => void teach()}
              >
                {busy ? "处理中…" : actions[plan.strategy]}
                <ArrowRight size={16} />
              </button>
              {!!data.items.length && !data.due.length && (
                <button disabled={busy} onClick={() => start(data.items)}>
                  本地重练
                </button>
              )}
            </article>
          </div>
          {lesson && (
            <article className="tutor-lesson" key={lesson.attempt}>
              <small>
                本轮微课 · {lesson.topic}
                {" · "}　
                {lesson.usage.reported
                  ? lesson.usage.totalTokens + " Token"
                  : "用量未报告"}
              </small>
              <p>{lesson.lesson}</p>
              {lesson.source ? (
                <blockquote>
                  {lesson.source.quote}
                  <br />
                  {lesson.source.title} · {lesson.source.locator}
                </blockquote>
              ) : (
                <small>未匹配到资料原句</small>
              )}
              <section className="visual-answer">
                <AnswerBlock
                  b={lesson.quiz}
                  library={library}
                  topic={lesson.topic}
                  context=""
                  onRecorded={(id) => {
                    undo(id);
                    void refresh();
                  }}
                />
              </section>
              <small>
                讲解与答案由模型生成，请核对。原句匹配不保证推导正确。
              </small>
              {saved && (
                <div className="lc-actions">
                  <strong>已更新学习路径</strong>
                  <button disabled={busy} onClick={() => void discard()}>
                    撤销本题记录
                  </button>
                </div>
              )}
            </article>
          )}
        </>
      )}
    </div>
  );
}
