import { type Peer, peerKey } from '@acidify/cecilia-plugin-sdk/model';
import { getCeciliaSdk, type RendererExtensionContext } from '@acidify/cecilia-plugin-sdk/renderer';
import { Dialog, MessageSegments, type PluginTabItem, Spinner, Tabs, toast } from '@acidify/cecilia-plugin-sdk/ui';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { tokenizeLine, tryPrettyJson } from './highlight.ts';
import {
  type FileClassification,
  type FilePreviewConfig,
  formatBytes,
  type MarkdownViewMode,
  type PreviewRequest,
  type PreviewResult,
} from './shared.ts';

const initialDialogLines = 1500;
const lineLoadStep = 2000;

const markdownTabItems: readonly PluginTabItem[] = [
  { id: 'rendered', label: '渲染' },
  { id: 'source', label: '源码' },
];

const jsonTabItems: readonly PluginTabItem[] = [
  { id: 'pretty', label: '美化' },
  { id: 'raw', label: '原始' },
];

function SearchIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="fp-icon" aria-hidden="true">
      <circle cx="7" cy="7" r="4.5" />
      <path d="m10.5 10.5 3 3" strokeLinecap="round" />
    </svg>
  );
}

function CopyIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="fp-icon" aria-hidden="true">
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
      <path d="M10.5 5.5V3.5a1.5 1.5 0 0 0-1.5-1.5h-5.5a1.5 1.5 0 0 0-1.5 1.5v5.5a1.5 1.5 0 0 0 1.5 1.5h2" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" className="fp-icon" aria-hidden="true">
      <path d="M3.25 8.5 6.5 11.75 12.75 4.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function WrapIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="fp-icon" aria-hidden="true">
      <path d="M2.5 4h11M2.5 8h8a2 2 0 1 1 0 4H8.5m1.5-1.5L8.5 12l1.5 1.5M2.5 12h3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function LineNoIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="fp-icon" aria-hidden="true">
      <path d="M6.5 4h7M6.5 8h7M6.5 12h7M2.5 4h1.5M2.5 8h1.5M2.5 12h1.5" strokeLinecap="round" />
    </svg>
  );
}

function MaximizeIcon({ maximized }: { maximized: boolean }) {
  if (maximized) {
    return (
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="fp-icon" aria-hidden="true">
        <path d="M6 2.5V6H2.5M10 13.5V10h3.5M6 6 2.5 2.5M10 10l3.5 3.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="fp-icon" aria-hidden="true">
      <path d="M10 2.5h3.5V6M6 13.5H2.5V10M13.5 2.5 9.25 6.75M2.5 13.5l4.25-4.25" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" className="fp-icon" aria-hidden="true">
      <path d="m4 4 8 8M12 4l-8 8" strokeLinecap="round" />
    </svg>
  );
}

function ArrowIcon({ direction }: { direction: 'up' | 'down' }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" className="fp-icon" aria-hidden="true">
      {direction === 'up' ? (
        <path d="M4 10l4-4 4 4" strokeLinecap="round" strokeLinejoin="round" />
      ) : (
        <path d="M4 6l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
      )}
    </svg>
  );
}

/** Splits a plain text piece around case-insensitive occurrences of `needle` for search highlighting. */
function renderHighlightedValue(value: string, needleLower: string, isCurrentLine: boolean) {
  if (!needleLower) return value;
  const lower = value.toLowerCase();
  if (!lower.includes(needleLower)) return value;

  const parts: (string | { text: string; key: number })[] = [];
  let cursor = 0;
  let key = 0;
  while (cursor < value.length) {
    const idx = lower.indexOf(needleLower, cursor);
    if (idx === -1) {
      parts.push(value.slice(cursor));
      break;
    }
    if (idx > cursor) parts.push(value.slice(cursor, idx));
    parts.push({ text: value.slice(idx, idx + needleLower.length), key: key++ });
    cursor = idx + needleLower.length;
  }

  return parts.map((part, idx) =>
    typeof part === 'string' ? (
      <span key={idx}>{part}</span>
    ) : (
      <mark key={idx} className={isCurrentLine ? 'fp-mark fp-mark-active' : 'fp-mark'}>
        {part.text}
      </mark>
    ),
  );
}

export interface FullscreenViewerProps {
  ctx: RendererExtensionContext;
  fileName: string;
  classification: FileClassification;
  peer: Peer;
  fullRequest: PreviewRequest;
  initialData: Extract<PreviewResult, { status: 'ok' }>;
  needsFullFetch: boolean;
  config: FilePreviewConfig;
  initialMarkdownMode: MarkdownViewMode;
  initialPrettyJson: boolean;
  initialWordWrap: boolean;
  onClose: () => void;
}

export function FullscreenViewer({
  ctx,
  fileName,
  classification,
  peer,
  fullRequest,
  initialData,
  needsFullFetch,
  config,
  initialMarkdownMode,
  initialPrettyJson,
  initialWordWrap,
  onClose,
}: FullscreenViewerProps) {
  const fullQuery = useQuery({
    queryKey: ctx.rpc.queryKey('preview', [
      peerKey(fullRequest.peer),
      fullRequest.fileId,
      fullRequest.hash ?? '',
      fullRequest.maxBytes,
    ]),
    queryFn: ({ signal }) => ctx.rpc.query<PreviewResult>('preview', fullRequest, { signal }),
    enabled: needsFullFetch,
    staleTime: 10 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
    retry: false,
  });

  const data = fullQuery.data?.status === 'ok' ? fullQuery.data : initialData;
  const isUpgrading = needsFullFetch && fullQuery.isFetching && fullQuery.data?.status !== 'ok';
  const upgradeFailedReason =
    needsFullFetch && !fullQuery.isFetching
      ? fullQuery.data?.status === 'unavailable'
        ? fullQuery.data.reason
        : fullQuery.isError
          ? fullQuery.error instanceof Error && fullQuery.error.message
            ? fullQuery.error.message
            : '完整内容拉取失败'
          : null
      : null;

  const [open, setOpen] = useState(true);
  const [mdMode, setMdMode] = useState<MarkdownViewMode>(initialMarkdownMode);
  const [prettyJson, setPrettyJson] = useState(initialPrettyJson);
  const [showLineNumbers, setShowLineNumbers] = useState(config.showLineNumbers);
  const [wordWrap, setWordWrap] = useState(initialWordWrap);
  const [maximized, setMaximized] = useState(false);
  const [resizing, setResizing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [renderedLimit, setRenderedLimit] = useState(initialDialogLines);

  const closingRef = useRef(false);
  const closeTimerRef = useRef<number>(undefined);
  const resizeTimerRef = useRef<number>(undefined);

  // In-viewer find state
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef(new Map<number, HTMLTableRowElement>());
  const copyTimerRef = useRef<number>(undefined);

  useEffect(
    () => () => {
      window.clearTimeout(copyTimerRef.current);
      window.clearTimeout(closeTimerRef.current);
      window.clearTimeout(resizeTimerRef.current);
    },
    [],
  );

  const toggleMaximized = () => {
    setMaximized((m) => !m);
    if (getCeciliaSdk().env.getReducedMotion()) return;
    setResizing(true);
    window.clearTimeout(resizeTimerRef.current);
    resizeTimerRef.current = window.setTimeout(() => setResizing(false), 200);
  };

  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setOpen(false);
    if (getCeciliaSdk().env.getReducedMotion()) {
      onClose();
      return;
    }
    // Wait briefly for HeroUI Modal's 100ms exit transition before unmounting the overlay.
    closeTimerRef.current = window.setTimeout(onClose, 120);
  }, [onClose]);

  const jsonInfo = useMemo(
    () => (classification.kind === 'json' ? tryPrettyJson(data.text, data.truncated) : null),
    [classification.kind, data.text, data.truncated],
  );

  const displayText =
    classification.kind === 'json' && prettyJson && jsonInfo?.isValidJson ? jsonInfo.formatted : data.text;
  const lines = useMemo(() => (displayText.length === 0 ? [] : displayText.split('\n')), [displayText]);

  const isMarkdownRendered = classification.kind === 'markdown' && mdMode === 'rendered';
  const needleLower = searchOpen ? searchQuery.trim().toLowerCase() : '';

  const matchedLineIndices = useMemo(() => {
    if (!needleLower) return [];
    const hits: number[] = [];
    for (let i = 0; i < lines.length; i += 1) {
      if ((lines[i] ?? '').toLowerCase().includes(needleLower)) {
        hits.push(i);
      }
    }
    return hits;
  }, [lines, needleLower]);

  // Keep activeMatchIdx within bounds when query changes.
  useEffect(() => {
    setActiveMatchIdx(0);
  }, [needleLower]);

  const activeLineIndex =
    matchedLineIndices.length > 0 ? matchedLineIndices[activeMatchIdx % matchedLineIndices.length] : undefined;

  // Expand renderedLimit automatically when jumping to a match below current render cap, then scroll into view.
  useEffect(() => {
    if (activeLineIndex === undefined || isMarkdownRendered) return;
    if (activeLineIndex >= renderedLimit) {
      setRenderedLimit(activeLineIndex + 200);
      return;
    }
    const row = rowRefs.current.get(activeLineIndex);
    if (row) {
      row.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [activeLineIndex, isMarkdownRendered, renderedLimit]);

  const openSearch = () => {
    // Searching inside Markdown jumps to source view so exact line highlighting and navigation work seamlessly.
    if (isMarkdownRendered) {
      setMdMode('source');
    }
    setSearchOpen(true);
    window.requestAnimationFrame(() => {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    });
  };

  const closeSearch = () => {
    setSearchOpen(false);
    setSearchQuery('');
  };

  const stepMatch = (delta: number) => {
    if (matchedLineIndices.length === 0) return;
    setActiveMatchIdx((curr) => (curr + delta + matchedLineIndices.length) % matchedLineIndices.length);
  };

  // Keyboard shortcuts inside the viewer: Ctrl/Cmd+F opens find; Esc closes find first while Dialog handles modal Esc.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        event.stopPropagation();
        openSearch();
        return;
      }
      if (event.key === 'Escape' && searchOpen) {
        event.preventDefault();
        event.stopPropagation();
        closeSearch();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isMarkdownRendered, searchOpen]);

  const handleCopy = () => {
    if (isUpgrading) return;
    getCeciliaSdk()
      .clipboard.writeText(displayText)
      .then(() => {
        setCopied(true);
        toast(data.truncated ? `已复制前 ${formatBytes(data.previewBytes)} 内容` : '已复制文件内容');
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = window.setTimeout(() => setCopied(false), 1500);
      })
      .catch(() => toast.danger('复制失败'));
  };

  const visibleLines = useMemo(
    () => (lines.length > renderedLimit ? lines.slice(0, renderedLimit) : lines),
    [lines, renderedLimit],
  );
  const tokenizedLines = useMemo(
    () => (isMarkdownRendered ? [] : visibleLines.map((line) => tokenizeLine(line, classification.syntax))),
    [classification.syntax, isMarkdownRendered, visibleLines],
  );
  const remainingLines = lines.length - visibleLines.length;
  const modKeyLabel = getCeciliaSdk().env.platform === 'darwin' ? '⌘F' : 'Ctrl+F';

  return (
    <Dialog
      isOpen={open}
      onClose={requestClose}
      isDismissable={!searchOpen}
      scroll="inside"
      chrome="none"
      className={`fp-viewer${maximized ? ' fp-viewer-max' : ''}${resizing ? ' fp-viewer-resizing' : ''}`}
    >
      {/* Top bar */}
      <header className="fp-viewer-header select-none">
        <div className="fp-viewer-title-group">
          <span className="fp-badge">{classification.languageLabel}</span>
          <h2 className="fp-viewer-filename" title={fileName}>
            {fileName}
          </h2>
            <span className="fp-meta-group">
              <span className="fp-meta-text">
                {lines.length.toLocaleString('zh-CN')}
                {data.truncated ? '+' : ''} 行
              </span>
              <span className="fp-meta-text">{formatBytes(data.totalBytes)}</span>
              {data.encoding === 'gb18030' && <span className="fp-meta-text">GB18030</span>}
            </span>
            {isUpgrading && (
              <span className="fp-loading-inline">
                <Spinner size="sm" />
                <span>加载完整内容…</span>
              </span>
            )}
          </div>

          <div className="fp-viewer-toolbar">
            {classification.kind === 'markdown' && (
              <Tabs
                size="sm"
                aria-label="Markdown 视图模式"
                selectedKey={mdMode}
                onSelectionChange={(key) => {
                  const next = key as MarkdownViewMode;
                  setMdMode(next);
                  if (next === 'rendered' && searchOpen) closeSearch();
                }}
                items={markdownTabItems}
              />
            )}

            {classification.kind === 'json' && jsonInfo?.isValidJson && jsonInfo.differs && (
              <Tabs
                size="sm"
                aria-label="JSON 格式模式"
                selectedKey={prettyJson ? 'pretty' : 'raw'}
                onSelectionChange={(key) => setPrettyJson(key === 'pretty')}
                items={jsonTabItems}
              />
            )}

            <div className="fp-viewer-divider" aria-hidden="true" />

            <button
              type="button"
              className={`fp-icon-btn fp-viewer-btn${searchOpen ? ' fp-action-active' : ''}`}
              title={`在文件内查找 (${modKeyLabel})`}
              aria-label="在文件内查找"
              onClick={() => (searchOpen ? closeSearch() : openSearch())}
            >
              <SearchIcon />
            </button>

            {!isMarkdownRendered && (
              <>
                <button
                  type="button"
                  className={`fp-icon-btn fp-viewer-btn${showLineNumbers ? ' fp-action-active' : ''}`}
                  title={showLineNumbers ? '隐藏行号' : '显示行号'}
                  aria-label={showLineNumbers ? '隐藏行号' : '显示行号'}
                  onClick={() => setShowLineNumbers((v) => !v)}
                >
                  <LineNoIcon />
                </button>
                <button
                  type="button"
                  className={`fp-icon-btn fp-viewer-btn${wordWrap ? ' fp-action-active' : ''}`}
                  title={wordWrap ? '关闭自动换行' : '开启自动换行'}
                  aria-label={wordWrap ? '关闭自动换行' : '开启自动换行'}
                  onClick={() => setWordWrap((w) => !w)}
                >
                  <WrapIcon />
                </button>
              </>
            )}

            <button
              type="button"
              className="fp-action-btn fp-viewer-copy-btn"
              disabled={isUpgrading}
              title={isUpgrading ? '正在加载完整内容…' : '复制全部预览内容'}
              onClick={handleCopy}
            >
              {copied ? <CheckIcon /> : <CopyIcon />}
              <span>{copied ? '已复制' : '复制'}</span>
            </button>

            <button
              type="button"
              className="fp-icon-btn fp-viewer-btn"
              title={maximized ? '还原窗口大小' : '铺满窗口'}
              aria-label={maximized ? '还原窗口大小' : '铺满窗口'}
              onClick={toggleMaximized}
            >
              <MaximizeIcon maximized={maximized} />
            </button>

            <button
              type="button"
              className="fp-icon-btn fp-viewer-btn fp-viewer-close"
              title="关闭 (Esc)"
              aria-label="关闭"
              onClick={requestClose}
            >
              <CloseIcon />
            </button>
          </div>
        </header>

        {/* Optional find bar */}
        {searchOpen && (
          <div className="fp-searchbar select-none">
            <SearchIcon />
            <input
              ref={searchInputRef}
              type="text"
              className="fp-search-input"
              value={searchQuery}
              placeholder="在当前文件中查找… (Enter 下一个 / Shift+Enter 上一个)"
              onChange={(event) => setSearchQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  if (event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  stepMatch(event.shiftKey ? -1 : 1);
                } else if (event.key === 'Escape') {
                  event.preventDefault();
                  event.stopPropagation();
                  closeSearch();
                }
              }}
            />
            {needleLower && (
              <span className="fp-search-count">
                {matchedLineIndices.length > 0
                  ? `${(activeMatchIdx % matchedLineIndices.length) + 1} / ${matchedLineIndices.length} 行`
                  : '无匹配'}
              </span>
            )}
            <button
              type="button"
              className="fp-icon-btn"
              disabled={matchedLineIndices.length === 0}
              title="上一个匹配 (Shift+Enter)"
              aria-label="上一个匹配"
              onClick={() => stepMatch(-1)}
            >
              <ArrowIcon direction="up" />
            </button>
            <button
              type="button"
              className="fp-icon-btn"
              disabled={matchedLineIndices.length === 0}
              title="下一个匹配 (Enter)"
              aria-label="下一个匹配"
              onClick={() => stepMatch(1)}
            >
              <ArrowIcon direction="down" />
            </button>
            <button
              type="button"
              className="fp-icon-btn"
              title="关闭查找 (Esc)"
              aria-label="关闭查找"
              onClick={closeSearch}
            >
              <CloseIcon />
            </button>
          </div>
        )}

        {/* Scrollable reading surface */}
        <div ref={bodyRef} data-scrollbar={!open || resizing ? 'none' : undefined} className="fp-viewer-body">
          {data.text.length === 0 ? (
            <div className="fp-viewer-empty select-none">（空文件）</div>
          ) : isMarkdownRendered ? (
            <div className="fp-viewer-prose selectable">
              <MessageSegments segments={[{ type: 'markdown', content: data.text }]} peer={peer} outgoing={false} />
            </div>
          ) : (
            <div className={`fp-code-wrap fp-viewer-code selectable${wordWrap ? ' fp-wrap' : ''}`}>
              <table className="fp-code-table">
                <tbody>
                  {tokenizedLines.map((tokens, idx) => {
                    const isActiveRow = activeLineIndex === idx;
                    return (
                      <tr
                        key={idx}
                        ref={(el) => {
                          if (el) rowRefs.current.set(idx, el);
                          else rowRefs.current.delete(idx);
                        }}
                        className={`fp-code-row${isActiveRow ? ' fp-code-row-match' : ''}`}
                      >
                        {showLineNumbers && (
                          <td className="fp-line-no fp-viewer-line-no select-none" aria-hidden="true">
                            {idx + 1}
                          </td>
                        )}
                        <td className="fp-line-code fp-viewer-line-code">
                          {tokens.length === 0
                            ? '\u200b'
                            : tokens.map((token, tIdx) => {
                                const rendered = needleLower
                                  ? renderHighlightedValue(token.value, needleLower, isActiveRow)
                                  : token.value;
                                return token.kind === 'plain' ? (
                                  <span key={tIdx}>{rendered}</span>
                                ) : (
                                  <span key={tIdx} className={`fp-tok-${token.kind}`}>
                                    {rendered}
                                  </span>
                                );
                              })}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {remainingLines > 0 && (
                <div className="fp-loadmore-bar select-none">
                  <span>还有 {remainingLines.toLocaleString('zh-CN')} 行未渲染</span>
                  <button
                    type="button"
                    className="fp-action-btn fp-action-primary"
                    onClick={() => setRenderedLimit((n) => n + lineLoadStep)}
                  >
                    再加载 {Math.min(remainingLines, lineLoadStep).toLocaleString('zh-CN')} 行
                  </button>
                  <button
                    type="button"
                    className="fp-action-btn"
                    onClick={() => setRenderedLimit(lines.length)}
                  >
                    显示全部
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Compact status bar */}
        <footer className="fp-viewer-statusbar select-none">
          <div className="fp-viewer-status-left">
            {upgradeFailedReason ? (
              <span className="fp-viewer-status-error">
                <span>完整内容拉取失败：{upgradeFailedReason}</span>
                <button
                  type="button"
                  className="fp-omitted-link"
                  onClick={() => void fullQuery.refetch()}
                >
                  重试
                </button>
              </span>
            ) : data.truncated ? (
              <span className="fp-trunc-pill">
                仅预览前 {formatBytes(data.previewBytes)} / 共 {formatBytes(data.totalBytes)}，完整内容请下载查看
              </span>
            ) : (
              <span className="fp-meta-group">
                <span>完整文件</span>
                <span>{data.encoding.toUpperCase()}</span>
              </span>
            )}
          </div>
        <div className="fp-viewer-status-right">
          <span>{modKeyLabel} 查找</span>
          <span>Esc 关闭</span>
        </div>
      </footer>
    </Dialog>
  );
}
