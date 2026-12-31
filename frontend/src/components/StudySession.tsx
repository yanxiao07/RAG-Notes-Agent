import { useEffect, useState } from "react";
import { api, type Note, type StudySource } from "../api";
import { Modal } from "./Modal";
import "./study.css";

function SourceList({ id }: { id: string }) {
  const [items, setItems] = useState<StudySource[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    api
      .studySources(id)
      .then((data) => {
        if (active) setItems(data);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [id]);
  if (failed) return <p role="alert">来源读取失败，请稍后重新打开。</p>;
  if (!items) return <p role="status">正在读取原文…</p>;
  if (!items.length) return <p>这条笔记没有可回查的来源记录。</p>;
  return (
    <section className="study-original">
      <h4>对照原文 · 当前版本</h4>
      {items.map((item, i) =>
        item.available ? (
          <article key={i}>
            <b>{item.title}</b> · {item.locator}
            <p>{item.content}</p>
            {item.truncated && <small>仅展示前 8000 字符</small>}
          </article>
        ) : (
          <p key={i}>来源不可用</p>
        ),
      )}
    </section>
  );
}

export function StudySession({
  notes,
  onClose,
}: {
  notes: Note[];
  onClose: () => void;
}) {
  const [queue, setQueue] = useState(notes);
  const [shown, reveal] = useState(false);
  const [repeat, count] = useState(0);
  const current = queue[0];
  function advance(retry: boolean) {
    reveal(false);
    if (retry) count((v) => v + 1);
    setQueue(retry ? [...queue.slice(1), current] : queue.slice(1));
  }
  return (
    <Modal title="主动回忆" className="study" onClose={onClose}>
      <div className="study-body" key={queue.length + "-" + repeat}>
        <div className="study-progress" role="status">
          已掌握 {notes.length - queue.length} / {notes.length} · 重练 {repeat}{" "}
          次
        </div>
        <progress
          max={notes.length}
          value={notes.length - queue.length}
          aria-label="复习进度"
        />
        {current ? (
          <>
            <h3>{current.title}</h3>
            {shown ? (
              <>
                <h4>我的笔记</h4>
                <p>{current.content || "空笔记"}</p>
                <SourceList id={current.id} />
              </>
            ) : (
              <>
                <p>先用自己的话说出要点，再与笔记核对。</p>
              </>
            )}
            <textarea
              aria-label="回忆内容"
              rows={3}
              placeholder="写下你记得的内容（可选，仅本题保留）"
            />
          </>
        ) : (
          <>
            <h3>本轮复习完成</h3>
            <p>
              本轮共复习 {notes.length}{" "}
              条笔记。掌握情况由你自行判断，关闭后不保存。
            </p>
          </>
        )}
      </div>
      <footer>
        {!current ? (
          <button onClick={onClose}>完成</button>
        ) : shown ? (
          <>
            <button onClick={() => advance(true)}>再练一次</button>
            <button onClick={() => advance(false)}>已掌握</button>
          </>
        ) : (
          <button onClick={() => reveal(true)}>查看答案与来源</button>
        )}
      </footer>
    </Modal>
  );
}
