import * as ScrollArea from "@radix-ui/react-scroll-area";
import { api } from "../api";
import { useEffect, useDeferredValue, useMemo, useState } from "react";
import {
  Archive,
  ChevronRight,
  FolderPlus,
  LibraryBig,
  Network,
  GraduationCap,
  NotebookPen,
  Pin,
  PinOff,
  Pencil,
  Plus,
  Search,
  Settings,
  ChevronsUpDown,
  MessagesSquare,
  ScanSearch,
  PanelLeft,
  FilePlus2,
  Upload,
  SquarePen,
} from "lucide-react";
import type { Conversation, KnowledgeBase } from "../api";
import { Modal } from "./Modal";
import { formatConversationDate } from "./dates";

export type WorkspaceTab =
  "assistant" | "research" | "notes" | "mindMap" | "learning" | "settings";

type LibraryPanelProps = {
  knowledgeBases: KnowledgeBase[];
  selectedId: string | null;
  isLoading: boolean;
  onCreate: () => void;
  onArchive: (knowledgeBase: KnowledgeBase) => void;
  onRename: (knowledgeBase: KnowledgeBase) => void;
  onSelect: (id: string) => void;
};

export function LibraryPanel({
  knowledgeBases,
  selectedId,
  isLoading,
  onCreate,
  onArchive,
  onRename,
  onSelect,
}: LibraryPanelProps) {
  const filter = useStateWithDeferredValue("");
  const visibleKnowledgeBases = useMemo(
    () =>
      knowledgeBases.filter((knowledgeBase) =>
        knowledgeBase.name
          .toLocaleLowerCase()
          .includes(filter.deferred.toLocaleLowerCase()),
      ),
    [filter.deferred, knowledgeBases],
  );

  return (
    <aside className="library-panel" aria-label="知识库列表">
      <label className="library-filter">
        <Search size={15} aria-hidden="true" />
        <input
          aria-label="筛选知识库"
          onChange={(event) => filter.setValue(event.target.value)}
          placeholder="筛选知识库"
          value={filter.value}
        />
      </label>
      <div className="library-list">
        <div className="list-label">
          <span>全部知识库</span>
          <span>{knowledgeBases.length}</span>
        </div>
        {isLoading && <p className="loading-copy">正在读取工作区...</p>}
        {!isLoading && visibleKnowledgeBases.length === 0 && (
          <p className="empty-copy">没有匹配的知识库。</p>
        )}
        {visibleKnowledgeBases.map((knowledgeBase) => (
          <div
            className={
              knowledgeBase.id === selectedId
                ? "library-item-row selected"
                : "library-item-row"
            }
            key={knowledgeBase.id}
          >
            <button
              className="library-item"
              onClick={() => onSelect(knowledgeBase.id)}
              type="button"
            >
              <LibraryBig size={16} aria-hidden="true" />
              <span>{knowledgeBase.name}</span>
              <ChevronRight size={15} aria-hidden="true" />
            </button>
            <div className="library-item-actions">
              <button
                aria-label={`重命名 ${knowledgeBase.name}`}
                className="icon-button subtle"
                onClick={() => onRename(knowledgeBase)}
                title="重命名知识库"
                type="button"
              >
                <Pencil size={14} />
              </button>
              <button
                aria-label={`归档 ${knowledgeBase.name}`}
                className="icon-button subtle danger"
                onClick={() => onArchive(knowledgeBase)}
                title="归档知识库"
                type="button"
              >
                <Archive size={14} />
              </button>
            </div>
          </div>
        ))}
      </div>
      <button className="create-library" onClick={onCreate} type="button">
        <FolderPlus size={16} />
        新建知识库
      </button>
    </aside>
  );
}

function useStateWithDeferredValue(initialValue: string) {
  const [value, setValue] = useState(initialValue);
  // 输入筛选不应让大型知识库列表在每个按键时阻塞界面。
  const deferred = useDeferredValue(value);
  return { deferred, setValue, value };
}

const tabs = [
  ["assistant", "问答助手", MessagesSquare],
  ["notes", "资料与笔记", NotebookPen],
  ["learning", "学习中心", GraduationCap],
  ["research", "检索实验室", ScanSearch],
  ["mindMap", "思维导图", Network],
  ["settings", "运行设置", Settings],
] as const;
type SideProps = LibraryPanelProps & {
  activeTab: WorkspaceTab;
  onNavigate: (t: WorkspaceTab) => void;
  busy: boolean;
  conversations: Conversation[];
  selectedConversationId: string | null;
  onNewConversation: () => void;
  onSelectConversation: (id: string) => void;
  onPin: (c: Conversation) => void;
  onArchiveConversation: (c: Conversation) => void;
  onRenameConversation: (c: Conversation) => void;
};
export function Sidebar(props: SideProps) {
  const [manage, setManage] = useState(false);
  const [filter, setFilter] = useState("");
  const current = props.knowledgeBases.find((k) => k.id === props.selectedId);
  const [matches, setMatches] = useState<string[]>([]);
  const [searchStatus, setSearchStatus] = useState("");
  const term = filter.trim().toLowerCase();
  useEffect(() => {
    let stale = false;
    setMatches([]);
    const id = props.selectedId;
    if (!term || !id) {
      setSearchStatus("");
      return;
    }
    setSearchStatus("搜索正文中…");
    const timer = setTimeout(() => {
      api
        .searchHistory(id, term)
        .then((ids) => {
          if (!stale) {
            setMatches(Array.isArray(ids) ? ids : []);
            setSearchStatus("");
          }
        })
        .catch(() => {
          if (!stale) setSearchStatus("暂时仅搜索标题");
        });
    }, 280);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [term, props.selectedId]);
  const rows = props.conversations
    .filter(
      (c) => c.title.toLowerCase().includes(term) || matches.includes(c.id),
    )
    .sort(
      (a, b) =>
        Number(!!b.pinned) - Number(!!a.pinned) ||
        b.updatedAt.localeCompare(a.updatedAt),
    );
  const nav = tabs.map(([tab, label, Icon]) => (
    <button
      key={tab}
      aria-current={props.activeTab === tab ? "page" : undefined}
      onClick={() => props.onNavigate(tab)}
    >
      <Icon />
      {label}
    </button>
  ));
  return (
    <aside className="side" aria-label="工作区导航">
      <div className="brand">
        <img src="/favicon.svg" width="31" alt="" />
        RAG Notes
      </div>
      <button
        className="switcher"
        aria-label="切换知识库"
        disabled={props.busy}
        onClick={() => setManage(true)}
      >
        <LibraryBig />
        <span>{current?.name ?? "选择知识库"}</span>
        <ChevronsUpDown />
      </button>
      <button
        className="start"
        disabled={!current || props.busy}
        onClick={() => {
          setFilter("");
          props.onNewConversation();
          props.onNavigate("assistant");
        }}
      >
        <SquarePen />
        新建问答
        <Plus />
      </button>
      <nav>{nav.slice(0, -1)}</nav>
      <label className="filter">
        <Search />
        <input
          type="search"
          aria-label="搜索历史问答"
          placeholder="搜索标题和对话内容"
          maxLength={200}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </label>
      <ScrollArea.Root
        className="history-pane"
        type="hover"
        scrollHideDelay={550}
      >
        <ScrollArea.Viewport
          className="history-viewport"
          aria-label="问答历史"
          tabIndex={0}
        >
          <div className="history">
            {searchStatus && <small role="status">{searchStatus}</small>}
            {rows.map((c) => (
              <div
                key={c.id}
                className={
                  props.activeTab === "assistant" &&
                  props.selectedConversationId === c.id
                    ? "chosen"
                    : ""
                }
              >
                <button
                  title={c.title + " · " + formatConversationDate(c.updatedAt)}
                  disabled={props.busy}
                  onClick={() => {
                    props.onSelectConversation(c.id);
                    props.onNavigate("assistant");
                  }}
                >
                  {c.pinned && <Pin aria-hidden="true" />}
                  <span>{c.title}</span>
                </button>
                <button
                  disabled={props.busy}
                  aria-label={(c.pinned ? "取消置顶 " : "置顶 ") + c.title}
                  title={c.pinned ? "取消置顶" : "置顶"}
                  onClick={() => props.onPin(c)}
                >
                  {c.pinned ? <PinOff /> : <Pin />}
                </button>
                <button
                  aria-label={"重命名 " + c.title}
                  disabled={props.busy}
                  onClick={() => props.onRenameConversation(c)}
                >
                  <Pencil />
                </button>
                <button
                  aria-label={"归档 " + c.title}
                  disabled={props.busy}
                  onClick={() => props.onArchiveConversation(c)}
                >
                  <Archive />
                </button>
              </div>
            ))}
            {!rows.length && !searchStatus && (
              <small>{filter ? "没有匹配的问答" : "暂无历史问答"}</small>
            )}
          </div>
        </ScrollArea.Viewport>
        <ScrollArea.Scrollbar className="history-track" orientation="vertical">
          <ScrollArea.Thumb className="history-thumb" />
        </ScrollArea.Scrollbar>
      </ScrollArea.Root>
      {nav.at(-1)}
      {manage && (
        <Modal title="管理知识库" onClose={() => setManage(false)}>
          <LibraryPanel
            {...props}
            onSelect={(id) => {
              setManage(false);
              props.onSelect(id);
              props.onNavigate("assistant");
            }}
            onCreate={() => {
              setManage(false);
              props.onCreate();
            }}
            onRename={(k) => {
              setManage(false);
              props.onRename(k);
            }}
            onArchive={(k) => {
              setManage(false);
              props.onArchive(k);
            }}
          />
        </Modal>
      )}
    </aside>
  );
}
export function WorkspaceHeader({
  activeTab,
  knowledgeBase,
  onCreateNote,
  onUpload,
  onToggle,
}: {
  activeTab: WorkspaceTab;
  knowledgeBase?: KnowledgeBase | null;
  onCreateNote: () => void;
  onUpload: () => void;
  onToggle: () => void;
}) {
  return (
    <header className="bar">
      <button aria-label="切换侧栏" onClick={onToggle}>
        <PanelLeft />
      </button>
      <span>{knowledgeBase?.name ?? "工作区"}</span>
      <ChevronRight />
      <strong>{tabs.find((t) => t[0] === activeTab)?.[1]}</strong>
      {knowledgeBase && (
        <>
          <button aria-label="新建笔记" onClick={onCreateNote}>
            <FilePlus2 />
            <span>新建笔记</span>
          </button>
          <button onClick={onUpload}>
            <Upload />
            导入资料
          </button>
        </>
      )}
    </header>
  );
}
