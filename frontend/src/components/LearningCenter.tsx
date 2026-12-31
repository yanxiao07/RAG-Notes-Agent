import {
  lazy,
  Suspense,
  useEffect,
  useState,
  useCallback,
  useRef,
} from "react";
import {
  ArrowUpRight,
  BookOpen,
  CalendarDays,
  Check,
  ChevronRight,
  CircleAlert,
  RotateCw,
  Sparkles,
  Target,
  Trash2,
} from "lucide-react";
import type { Note } from "../api";
import {
  hint,
  variantPrompt,
  changeStudy,
  clearStudy,
  profile,
  readStudy,
  visible,
  type Entry,
} from "../learning";
import { RecallRound } from "./RecallRound";
import "./learning.css";

const Mastery = lazy(() => import("./Mastery"));
type Props = {
  knowledgeBaseId: string | null;
  library: string | null;
  notes: Note[];
  busy: boolean;
  onPractice: (text: string) => void;
  onNotes: () => void;
};

const reasons = ["概念混淆", "审题遗漏", "计算失误", "知识缺口"];
const when = (t: Date) =>
  t.toLocaleString("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
export function LearningCenter({
  knowledgeBaseId,
  library,
  notes,
  busy,
  onPractice,
  onNotes,
}: Props) {
  const [rows, set] = useState<Entry[]>();
  const [now, tick] = useState(new Date());
  const [tab, view] = useState("学习画像");
  const [round, start] = useState<Entry[]>();
  const [filter, select] = useState("待巩固");
  const [query, search] = useState("");
  const [expanded, open] = useState("");
  const [error, warn] = useState("");
  const version = useRef(0);
  const refresh = useCallback(async () => {
    if (!library) return;
    const v = ++version.current;
    try {
      const data = await readStudy(library);
      if (v === version.current) {
        set(data);
        tick(new Date());
        warn("");
      }
    } catch {
      warn("学习记录读取失败，请允许浏览器使用本机存储。");
    }
  }, [library]);
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => tick(new Date()), 15000);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh]);
  if (!library || !knowledgeBaseId) return <p>请先选择资料库。</p>;
  if (!rows) return <p role="status">{error || "正在读取本机学习记录…"}</p>;
  const items = visible(rows, notes);
  const { quizzes, firstRight, pending, mistakes, sorted, due, topics, week } =
    profile(items, now);
  const percent = quizzes.length
    ? Math.round((100 * firstRight) / quizzes.length) + "%"
    : "—";
  const max = Math.max(...week.map((d) => d.count), 1);
  const next = sorted[0];
  const self = items.filter((r) => r.kind === "note");
  const filtered = (
    filter === "待巩固"
      ? pending
      : filter === "已巩固"
        ? mistakes.filter((r) => r.streak >= 2)
        : mistakes
  ).filter((r) =>
    [r.question, r.topic, r.reason]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const recent = items
    .flatMap((r) => r.history)
    .filter((h) => +now - +h.date < 7 * 86400000).length;
  async function change(fn: (all: Entry[]) => Entry[]) {
    try {
      await changeStudy(library!, fn);
      await refresh();
    } catch {
      warn("无法保存修改，请检查浏览器存储。");
    }
  }
  async function clear() {
    if (
      !window.confirm(
        "清空本机当前资料库的错题、画像和复习进度？原对话和笔记会保留。",
      )
    )
      return;
    try {
      await clearStudy(library!);
      view("学习画像");
      await refresh();
    } catch {
      warn("清空失败");
    }
  }
  return (
    <section className="learning-center" aria-label="学习中心">
      <div className="lc-head">
        <div>
          <h1>学习中心</h1>
          <p>
            近 7 天练习 {recent} 次　·　{items.length} 张记忆卡
          </p>
        </div>
        <button onClick={() => void refresh()} aria-label="刷新学习记录">
          <RotateCw size={16} />
        </button>
      </div>
      <nav aria-label="学习视图">
        {["学习画像", "掌握图谱", "错题本", "复习队列"].map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => view(t)}>
            {t}
          </button>
        ))}
      </nav>
      {error && <p role="alert">{error}</p>}
      {tab === "掌握图谱" ? (
        <Suspense fallback={<p>加载图谱…</p>}>
          <Mastery
            knowledgeBaseId={knowledgeBaseId}
            library={library}
            items={items}
            notes={notes}
            now={now}
            start={start}
            refresh={refresh}
          />
        </Suspense>
      ) : tab === "学习画像" ? (
        <>
          <div className="lc-summary">
            <div className="lc-focus">
              <small>
                <CalendarDays />
                现在到期
              </small>
              <b>
                {due.length} <span>张</span>
              </b>
              <p>
                {due.length
                  ? "先回顾最早到期的卡片"
                  : next
                    ? "下次复习　" + when(next.card.due)
                    : "答一道自测题或回忆一篇笔记"}
              </p>
              <button
                onClick={() =>
                  due.length ? start(due) : next ? view("复习队列") : onNotes()
                }
              >
                {due.length
                  ? "开始到期复习"
                  : next
                    ? "查看复习队列"
                    : "去复习笔记"}
                <ChevronRight />
              </button>
            </div>
            <div>
              <small>
                <Target />
                首次正确率
              </small>
              <b>{percent}</b>
              <p>
                首次答对 {firstRight} / {quizzes.length}
              </p>
              <small>仅统计自测题</small>
            </div>
            <div>
              <small>
                <CircleAlert />
                待巩固错题
              </small>
              <b>
                {pending.length} <span>道</span>
              </b>
              <p>
                已巩固 {mistakes.length - pending.length} / {mistakes.length}
              </p>
              <button onClick={() => view("错题本")}>
                回看错题
                <ArrowUpRight />
              </button>
            </div>
          </div>
          <div className="lc-insights">
            <article>
              <h2>主题表现</h2>
              <p>按自测标题分组，待巩固题多的主题优先。</p>
              {topics.length ? (
                topics.map((t) => (
                  <div key={t.topic} className="topic-meter">
                    <div>
                      <strong>{t.topic}</strong>
                      <small>
                        首答 {t.right}/{t.n}
                      </small>
                    </div>
                    <div className="lc-track">
                      <i style={{ width: (100 * t.right) / t.n + "%" }} />
                    </div>
                    <small>
                      {t.weak ? t.weak + " 道待巩固" : "当前无待巩固错题"}
                      {t.n < 3 ? " · 样本较少" : ""}
                    </small>
                  </div>
                ))
              ) : (
                <button
                  disabled={busy}
                  onClick={() =>
                    onPractice(
                      "请围绕【填写知识点】出三道交互式单选题，每道题作答后给出解析。",
                    )
                  }
                >
                  去生成自测题
                  <ArrowUpRight />
                </button>
              )}
              <div className="lc-self">
                <BookOpen />
                <span>笔记回忆 · {self.length} 篇</span>
                <small>
                  最近自评忘记{" "}
                  {self.filter((r) => r.history.at(-1)?.grade === 1).length} 篇
                </small>
              </div>
            </article>
            <article>
              <h2>未来七天</h2>
              <p>按当前排期统计，今天包含逾期卡片。</p>
              <div className="lc-bars">
                {week.map(({ day, count }, i) => (
                  <div key={i}>
                    <b>{count}</b>
                    <i style={{ height: Math.max(3, (84 * count) / max) }} />
                    <small>
                      {i ? day.getMonth() + 1 + "/" + day.getDate() : "今天"}
                    </small>
                  </div>
                ))}
              </div>
            </article>
          </div>
          <div className="lc-coach">
            <Sparkles />
            <div>
              <strong>下一步建议</strong>
              <p>
                {due.length
                  ? "先复习到期卡片，再尝试新题。"
                  : pending.length
                    ? "先复盘「" +
                      pending[0].topic +
                      "」。这道题已错 " +
                      pending[0].wrong +
                      " 次，建议换个情境独立作答。"
                    : "从一个知识点开始，尝试三道不同情境的题，积累首答记录。"}
              </p>
            </div>
            <button
              disabled={busy}
              onClick={() =>
                due.length
                  ? start(due)
                  : onPractice(
                      pending.length
                        ? variantPrompt(pending[0])
                        : "请围绕【填写知识点】出三道不同情境的交互式单选题，作答后展示解析。",
                    )
              }
            >
              {due.length ? "去复习" : pending.length ? "练变式" : "出题"}
              <ArrowUpRight />
            </button>
          </div>
        </>
      ) : tab === "错题本" ? (
        <>
          <div className="lc-filter">
            {["待巩固", "已巩固", "全部"].map((f) => (
              <button
                aria-pressed={filter === f}
                onClick={() => select(f)}
                key={f}
              >
                {f}
              </button>
            ))}
            <input
              aria-label="搜索错题"
              placeholder="搜索题目、主题或错因"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </div>
          <p>
            连续两次到期答对即归入已巩固。提前练习会调整排期，不增加巩固次数。参考答案由模型生成，请核对。出变式题只填入草稿。
          </p>
          {filtered.length > 1 && (
            <button onClick={() => start(filtered)}>
              重练筛选结果 · {filtered.length}
            </button>
          )}
          {!filtered.length && (
            <p className="lc-empty">
              暂无符合条件的错题。聊天自测中首次答错的题会自动收录。
            </p>
          )}
          {filtered.map((q) => (
            <article className="lc-error" key={q.id}>
              <small>
                {q.topic}　·　错 {q.wrong} 次　·　巩固 {Math.min(2, q.streak)}
                /2　·　{q.card.due <= now ? "已到期" : when(q.card.due)}
              </small>
              <h2>{q.question}</h2>
              <div className="lc-actions">
                <button onClick={() => start([q])}>立即重练</button>
                <button
                  onClick={() => open(expanded === q.id ? "" : q.id)}
                  aria-expanded={expanded === q.id}
                >
                  {expanded === q.id ? "收起解析" : "查看解析"}
                </button>
                <button
                  disabled={busy}
                  onClick={() => onPractice(variantPrompt(q))}
                >
                  出变式题
                </button>
                {q.reason && <small>{q.reason}</small>}
              </div>
              {expanded === q.id && (
                <div className="lc-explain">
                  {q.context && <pre>{q.context}</pre>}
                  <p>上次错选 · {q.options[q.picked!]}</p>
                  <strong>参考答案 · {q.options[q.answer]}</strong>
                  <p>{q.explanation}</p>
                  <div className="lc-tip">
                    <Sparkles /> {hint(q)}
                  </div>
                  <small>标记错因</small>
                  <div className="lc-actions">
                    {reasons.map((r) => (
                      <button
                        key={r}
                        aria-pressed={q.reason === r}
                        onClick={() =>
                          void change((all) =>
                            all.map((x) =>
                              x.id === q.id
                                ? {
                                    ...x,
                                    reason: q.reason === r ? undefined : r,
                                  }
                                : x,
                            ),
                          )
                        }
                      >
                        {q.reason === r && <Check />}
                        {r}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </article>
          ))}
        </>
      ) : (
        <>
          <div className="lc-head">
            <h2>
              当前到期 {due.length} / {items.length}
            </h2>
            <button disabled={!due.length} onClick={() => start(due)}>
              开始复习
            </button>
          </div>
          <p>FSRS 根据每次回忆评分调整下一次复习时间。提前练习也会更新排期。</p>
          {!items.length && <button onClick={onNotes}>从笔记开始</button>}
          {sorted.map((r) => (
            <div key={r.id} className="lc-row">
              <div>
                <small>
                  {r.kind === "quiz" ? "自测" : "笔记"} · {r.card.reps} 次练习 ·{" "}
                  {r.card.due <= now ? "已到期" : when(r.card.due)}
                </small>
                <h3>{r.question}</h3>
              </div>
              <button onClick={() => start([r])}>
                {r.card.due <= now ? "复习" : "提前练习"}
              </button>
              <button
                aria-label={"移除 " + r.question}
                onClick={() => {
                  if (window.confirm("从本机学习记录中移除此卡片和答题历史？"))
                    void change((all) => all.filter((x) => x.id !== r.id));
                }}
              >
                <Trash2 />
              </button>
            </div>
          ))}
        </>
      )}
      <footer>
        仅保存在当前浏览器，按资料库区分。共用设备请注意隐私。
        <button onClick={() => void clear()} disabled={!rows.length}>
          清空本库记录
        </button>
      </footer>
      {round && (
        <RecallRound
          library={library}
          cards={round}
          notes={notes}
          close={() => {
            start(undefined);
            void refresh();
          }}
          refresh={() => void refresh()}
        />
      )}
    </section>
  );
}
