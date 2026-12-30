import { useDeferredValue, useMemo, useState } from "react";
import {
  Bot,
  Archive,
  BookOpenText,
  ChevronRight,
  FolderPlus,
  LibraryBig,
  Network,
  NotebookPen,
  Pencil,
  Plus,
  Search,
  Settings,
  ShieldCheck,
} from "lucide-react";
import type { KnowledgeBase } from "../api";
export type WorkspaceTab =
  "assistant" | "research" | "notes" | "mindMap" | "settings";

type GlobalRailProps = {
  activeTab: WorkspaceTab;
  onNavigate: (tab: WorkspaceTab) => void;
  onReview: () => void;
};

export function GlobalRail({
  activeTab,
  onNavigate,
  onReview,
}: GlobalRailProps) {
  return (
    <aside className="global-rail" aria-label="工作区导航">
      <button
        className="product-mark"
        onClick={() => onNavigate("research")}
        title="知识工作台"
        type="button"
      >
        <BookOpenText size={21} aria-hidden="true" />
      </button>
      <nav className="rail-nav">
        <button
          aria-label="问答助手"
          className={
            activeTab === "assistant" ? "rail-action active" : "rail-action"
          }
          onClick={() => onNavigate("assistant")}
          title="问答助手"
          type="button"
        >
          <Bot size={19} />
        </button>
        <button
          aria-label="研究检索"
          className={
            activeTab === "research" ? "rail-action active" : "rail-action"
          }
          onClick={() => onNavigate("research")}
          title="研究检索"
          type="button"
        >
          <Search size={19} />
        </button>
        <button
          aria-label="笔记资料"
          className={
            activeTab === "notes" ? "rail-action active" : "rail-action"
          }
          onClick={() => onNavigate("notes")}
          title="笔记资料"
          type="button"
        >
          <NotebookPen size={19} />
        </button>
        <button
          aria-label="知识导图"
          className={
            activeTab === "mindMap" ? "rail-action active" : "rail-action"
          }
          onClick={() => onNavigate("mindMap")}
          title="知识导图"
          type="button"
        >
          <Network size={19} />
        </button>
        <button
          aria-label="运行设置"
          className={
            activeTab === "settings" ? "rail-action active" : "rail-action"
          }
          onClick={() => onNavigate("settings")}
          title="运行设置"
          type="button"
        >
          <Settings size={19} />
        </button>
        <button
          aria-label="审批队列"
          className="rail-action"
          onClick={onReview}
          title="审批队列"
          type="button"
        >
          <ShieldCheck size={19} />
        </button>
      </nav>
      <div className="rail-footer" title="本地工作区">
        <span>LN</span>
      </div>
    </aside>
  );
}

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
      <header className="library-header">
        <div>
          <p className="eyebrow">Workspace</p>
          <h1>知识库</h1>
        </div>
        <button
          aria-label="新建知识库"
          className="icon-button subtle"
          onClick={onCreate}
          title="新建知识库"
          type="button"
        >
          <Plus size={18} />
        </button>
      </header>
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

type WorkspaceHeaderProps = {
  activeTab: WorkspaceTab;
  knowledgeBase: KnowledgeBase | null;
  noteCount: number;
  onCreateNote: () => void;
  onSelectTab: (tab: WorkspaceTab) => void;
};

export function WorkspaceHeader({
  activeTab,
  knowledgeBase,
  noteCount,
  onCreateNote,
  onSelectTab,
}: WorkspaceHeaderProps) {
  return (
    <header className="workspace-header">
      <div className="breadcrumb">
        <span>知识库</span>
        <ChevronRight size={14} aria-hidden="true" />
        <strong>{knowledgeBase?.name ?? "未选择知识库"}</strong>
      </div>
      <div className="header-actions">
        <div className="segmented-tabs" role="tablist" aria-label="工作视图">
          <button
            aria-selected={activeTab === "assistant"}
            onClick={() => onSelectTab("assistant")}
            role="tab"
            type="button"
          >
            问答
          </button>
          <button
            aria-selected={activeTab === "research"}
            onClick={() => onSelectTab("research")}
            role="tab"
            type="button"
          >
            检索
          </button>
          <button
            aria-selected={activeTab === "notes"}
            onClick={() => onSelectTab("notes")}
            role="tab"
            type="button"
          >
            笔记 <span>{noteCount}</span>
          </button>
          <button
            aria-selected={activeTab === "mindMap"}
            onClick={() => onSelectTab("mindMap")}
            role="tab"
            type="button"
          >
            导图
          </button>
          <button
            aria-selected={activeTab === "settings"}
            onClick={() => onSelectTab("settings")}
            role="tab"
            type="button"
          >
            设置
          </button>
        </div>
        <button
          className="primary-command"
          disabled={!knowledgeBase}
          onClick={onCreateNote}
          type="button"
        >
          <Plus size={16} />
          新建笔记
        </button>
      </div>
    </header>
  );
}
