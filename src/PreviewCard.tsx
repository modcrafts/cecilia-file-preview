import type { Peer, Segment } from '@acidify/cecilia-plugin-sdk/model';
import {
  type ContentFileContext,
  getCeciliaSdk,
  type RendererExtensionContext,
} from '@acidify/cecilia-plugin-sdk/renderer';
import { Button, Dialog, MessageSegments, Skeleton, Spinner, toast } from '@acidify/cecilia-plugin-sdk/ui';
import { useQuery } from '@tanstack/react-query';
import { type MouseEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';

import { tokenizeLine, tryPrettyJson } from './highlight.ts';
import {
  type FileClassification,
  type FilePreviewConfig,
  formatBytes,
  type MarkdownViewMode,
  type PreviewRequest,
  type PreviewResult,
} from './shared.ts';

export type FileSegment = Extract<Segment, { type: 'file' }>;

const collapsedVisibleLines = 12;
const expandedMaxLines = 200;
const dialogMaxLines = 2000;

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

function ExpandIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="fp-icon" aria-hidden="true">
      <path d="M10 2.5h3.5V6M6 13.5H2.5V10M13.5 2.5 9.25 6.75M2.5 13.5l4.25-4.25" strokeLinecap="round" strokeLinejoin="round" />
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

function ChevronIcon({ rotated }: { rotated: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      className={`fp-icon fp-chevron${rotated ? ' fp-chevron-up' : ''}`}
      aria-hidden="true"
    >
      <path d="M4 6l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function EyeIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="fp-icon" aria-hidden="true">
      <path d="M1.75 8s2.25-4.25 6.25-4.25S14.25 8 14.25 8s-2.25 4.25-6.25 4.25S1.75 8 1.75 8Z" />
      <circle cx="8" cy="8" r="1.75" />
    </svg>
  );
}

function RefreshIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="fp-icon" aria-hidden="true">
      <path d="M13 8a5 5 0 1 1-1.35-3.42M13 2.75v2.75h-2.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function stopBubble(event: MouseEvent) {
  event.stopPropagation();
}

interface CodeLinesViewProps {
  lines: readonly string[];
  totalLines: number;
  maxLines: number;
  syntax: FileClassification['syntax'];
  showLineNumbers: boolean;
  wordWrap: boolean;
}

function CodeLinesView({ lines, totalLines, maxLines, syntax, showLineNumbers, wordWrap }: CodeLinesViewProps) {
  const visible = lines.length > maxLines ? lines.slice(0, maxLines) : lines;
  const omitted = totalLines - visible.length;

  return (
    <div className={`fp-code-wrap selectable${wordWrap ? ' fp-wrap' : ''}`}>
      <table className="fp-code-table">
        <tbody>
          {visible.map((line, idx) => {
            const tokens = tokenizeLine(line, syntax);
            return (
              <tr key={idx} className="fp-code-row">
                {showLineNumbers && (
                  <td className="fp-line-no select-none" aria-hidden="true">
                    {idx + 1}
                  </td>
                )}
                <td className="fp-line-code">
                  {tokens.length === 0
                    ? '\u200b'
                    : tokens.map((token, tIdx) =>
                        token.kind === 'plain' ? (
                          <span key={tIdx}>{token.value}</span>
                        ) : (
                          <span key={tIdx} className={`fp-tok-${token.kind}`}>
                            {token.value}
                          </span>
                        ),
                      )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {omitted > 0 && (
        <div className="fp-omitted-hint select-none">还有 {omitted.toLocaleString('zh-CN')} 行未在此处展开，可点击全屏查看或下载完整文件</div>
      )}
    </div>
  );
}

interface FullscreenPreviewDialogProps {
  fileName: string;
  classification: FileClassification;
  peer: Peer;
  data: Extract<PreviewResult, { status: 'ok' }>;
  config: FilePreviewConfig;
  initialMarkdownMode: MarkdownViewMode;
  initialPrettyJson: boolean;
  initialWordWrap: boolean;
  onClose: () => void;
}

function FullscreenPreviewDialog({
  fileName,
  classification,
  peer,
  data,
  config,
  initialMarkdownMode,
  initialPrettyJson,
  initialWordWrap,
  onClose,
}: FullscreenPreviewDialogProps) {
  const [mdMode, setMdMode] = useState<MarkdownViewMode>(initialMarkdownMode);
  const [prettyJson, setPrettyJson] = useState(initialPrettyJson);
  const [wordWrap, setWordWrap] = useState(initialWordWrap);
  const [copied, setCopied] = useState(false);

  const jsonInfo = useMemo(
    () => (classification.kind === 'json' ? tryPrettyJson(data.text, data.truncated) : null),
    [classification.kind, data.text, data.truncated],
  );

  const displayText =
    classification.kind === 'json' && prettyJson && jsonInfo?.isValidJson ? jsonInfo.formatted : data.text;
  const lines = useMemo(() => (displayText.length === 0 ? [] : displayText.split('\n')), [displayText]);

  const handleCopy = () => {
    getCeciliaSdk()
      .clipboard.writeText(displayText)
      .then(() => {
        setCopied(true);
        toast('已复制预览内容');
        window.setTimeout(() => setCopied(false), 1500);
      })
      .catch(() => toast.danger('复制失败'));
  };

  return (
    <Dialog
      isOpen
      onClose={onClose}
      title={
        <div className="fp-dialog-title">
          <span className="fp-dialog-filename" title={fileName}>
            {fileName}
          </span>
          <span className="fp-badge">{classification.languageLabel}</span>
          <span className="fp-meta-text">
            {lines.length.toLocaleString('zh-CN')} 行 · {formatBytes(data.totalBytes)}
          </span>
        </div>
      }
      footer={
        <div className="fp-dialog-footer">
          <div className="fp-dialog-footer-left">
            {data.truncated && (
              <span className="fp-trunc-inline">
                仅展示前 {formatBytes(data.previewBytes)} / 共 {formatBytes(data.totalBytes)}
              </span>
            )}
          </div>
          <div className="fp-dialog-footer-actions">
            {classification.kind === 'markdown' && (
              <Button
                variant="secondary"
                size="sm"
                onPress={() => setMdMode((m) => (m === 'rendered' ? 'source' : 'rendered'))}
              >
                {mdMode === 'rendered' ? '查看源码' : '渲染视图'}
              </Button>
            )}
            {classification.kind === 'json' && jsonInfo?.isValidJson && jsonInfo.differs && (
              <Button variant="secondary" size="sm" onPress={() => setPrettyJson((p) => !p)}>
                {prettyJson ? '原始文本' : '格式化 JSON'}
              </Button>
            )}
            {(classification.kind !== 'markdown' || mdMode === 'source') && (
              <Button variant="secondary" size="sm" onPress={() => setWordWrap((w) => !w)}>
                {wordWrap ? '取消换行' : '自动换行'}
              </Button>
            )}
            <Button variant="secondary" size="sm" onPress={handleCopy}>
              {copied ? '已复制' : '复制内容'}
            </Button>
            <Button variant="primary" size="sm" onPress={onClose}>
              关闭
            </Button>
          </div>
        </div>
      }
      className="fp-dialog"
    >
      <div className="fp-dialog-body">
        {classification.kind === 'markdown' && mdMode === 'rendered' ? (
          <div className="fp-md-view selectable">
            <MessageSegments segments={[{ type: 'markdown', content: data.text }]} peer={peer} outgoing={false} />
          </div>
        ) : (
          <CodeLinesView
            lines={lines}
            totalLines={lines.length}
            maxLines={dialogMaxLines}
            syntax={classification.syntax}
            showLineNumbers={config.showLineNumbers}
            wordWrap={wordWrap}
          />
        )}
      </div>
    </Dialog>
  );
}

export interface InlineFilePreviewCardProps {
  ctx: RendererExtensionContext;
  segment: FileSegment;
  fileContext: ContentFileContext;
  classification: FileClassification;
  config: FilePreviewConfig;
  inline?: boolean;
  renderDefault: () => ReactNode;
}

export function InlineFilePreviewCard({
  ctx,
  segment,
  fileContext,
  classification,
  config,
  inline = false,
  renderDefault,
}: InlineFilePreviewCardProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(false);
  const [manualTriggered, setManualTriggered] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [mdMode, setMdMode] = useState<MarkdownViewMode>(config.defaultMarkdownMode);
  const [prettyJson, setPrettyJson] = useState(config.prettyJson);
  const [wordWrap, setWordWrap] = useState(config.wordWrap);
  const [copied, setCopied] = useState(false);

  // Sync defaults when user changes plugin settings.
  useEffect(() => {
    setMdMode(config.defaultMarkdownMode);
  }, [config.defaultMarkdownMode]);
  useEffect(() => {
    setPrettyJson(config.prettyJson);
  }, [config.prettyJson]);
  useEffect(() => {
    setWordWrap(config.wordWrap);
  }, [config.wordWrap]);

  // Viewport-aware lazy loading so scrolling through history only fetches visible files.
  useEffect(() => {
    if (inView || config.loadMode !== 'auto') return;
    const node = containerRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: '200px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [config.loadMode, inView]);

  const maxBytes = config.maxPreviewKB * 1024;
  const shouldLoad = Boolean(segment.fileId) && (config.loadMode === 'auto' ? inView : manualTriggered);

  const requestPayload: PreviewRequest = useMemo(
    () => ({
      peer: fileContext.peer,
      fileId: segment.fileId,
      hash: segment.hash,
      outgoing: fileContext.outgoing,
      name: segment.name,
      size: segment.size,
      maxBytes,
    }),
    [fileContext.outgoing, fileContext.peer, maxBytes, segment.fileId, segment.hash, segment.name, segment.size],
  );

  const query = useQuery({
    queryKey: ctx.rpc.queryKey('preview', [
      fileContext.peer.scene,
      fileContext.peer.uin,
      segment.fileId,
      segment.hash ?? '',
      maxBytes,
    ]),
    queryFn: ({ signal }) => ctx.rpc.query<PreviewResult>('preview', requestPayload, { signal }),
    enabled: shouldLoad,
    staleTime: 10 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
    retry: false,
  });

  const data = query.data;
  const okData = data?.status === 'ok' ? data : undefined;

  const jsonInfo = useMemo(
    () => (okData && classification.kind === 'json' ? tryPrettyJson(okData.text, okData.truncated) : null),
    [classification.kind, okData],
  );

  const displayText =
    okData && classification.kind === 'json' && prettyJson && jsonInfo?.isValidJson
      ? jsonInfo.formatted
      : (okData?.text ?? '');

  const lines = useMemo(() => (displayText.length === 0 ? [] : displayText.split('\n')), [displayText]);
  const isLongCode = lines.length > collapsedVisibleLines;
  const isLongMarkdown = (okData?.lineCount ?? 0) > 8 || (okData?.text.length ?? 0) > 420;
  const isCollapsible = classification.kind === 'markdown' && mdMode === 'rendered' ? isLongMarkdown : isLongCode;

  const handleCopy = (event: MouseEvent) => {
    event.stopPropagation();
    if (!okData) return;
    getCeciliaSdk()
      .clipboard.writeText(displayText)
      .then(() => {
        setCopied(true);
        toast('已复制预览内容');
        window.setTimeout(() => setCopied(false), 1500);
      })
      .catch(() => toast.danger('复制失败'));
  };

  const openFullscreen = (event: MouseEvent) => {
    event.stopPropagation();
    if (!okData) return;
    const key = `file-preview:${fileContext.peer.scene}:${fileContext.peer.uin}:${segment.fileId}`;
    ctx.overlays.open(key, ({ close }) => (
      <FullscreenPreviewDialog
        fileName={segment.name}
        classification={classification}
        peer={fileContext.peer}
        data={okData}
        config={config}
        initialMarkdownMode={mdMode}
        initialPrettyJson={prettyJson}
        initialWordWrap={wordWrap}
        onClose={close}
      />
    ));
  };

  // Manual trigger bar before loading
  if (config.loadMode === 'manual' && !manualTriggered) {
    return (
      <div ref={containerRef} className={`fp-card fp-card-compact${inline ? ' fp-card-inline' : ''}`}>
        <div className="fp-manual-bar">
          <span className="fp-badge">{classification.languageLabel}</span>
          <button
            type="button"
            className="fp-action-btn fp-action-primary"
            onClick={(event) => {
              event.stopPropagation();
              setManualTriggered(true);
            }}
          >
            <EyeIcon />
            <span>内联预览</span>
          </button>
        </div>
        <div className="fp-footer">{renderDefault()}</div>
      </div>
    );
  }

  // Binary file detected -> seamlessly render original FileCard without clutter
  if (data?.status === 'binary') {
    return <>{renderDefault()}</>;
  }

  return (
    <div ref={containerRef} className={`fp-card${inline ? ' fp-card-inline' : ''}`}>
      {/* Header toolbar */}
      <div className="fp-header select-none" onClick={stopBubble}>
        <div className="fp-header-left">
          <span className="fp-badge">{classification.languageLabel}</span>
          {okData && (
            <span className="fp-meta-text">
              {lines.length.toLocaleString('zh-CN')} 行
              {okData.encoding === 'gb18030' ? ' · GB18030' : ''}
            </span>
          )}
          {query.isFetching && !okData && (
            <span className="fp-loading-inline">
              <Spinner size="sm" />
              <span>加载预览…</span>
            </span>
          )}
        </div>

        {okData && (
          <div className="fp-header-actions">
            {classification.kind === 'markdown' && (
              <button
                type="button"
                className={`fp-action-btn${mdMode === 'source' ? ' fp-action-active' : ''}`}
                title={mdMode === 'rendered' ? '切换到 Markdown 源码' : '切换到 Markdown 渲染视图'}
                onClick={(event) => {
                  event.stopPropagation();
                  setMdMode((m) => (m === 'rendered' ? 'source' : 'rendered'));
                }}
              >
                {mdMode === 'rendered' ? '源码' : '渲染'}
              </button>
            )}
            {classification.kind === 'json' && jsonInfo?.isValidJson && jsonInfo.differs && (
              <button
                type="button"
                className={`fp-action-btn${prettyJson ? ' fp-action-active' : ''}`}
                title={prettyJson ? '切换到原始文本' : '自动缩进格式化 JSON'}
                onClick={(event) => {
                  event.stopPropagation();
                  setPrettyJson((p) => !p);
                }}
              >
                {prettyJson ? '原始' : '美化'}
              </button>
            )}
            {(classification.kind !== 'markdown' || mdMode === 'source') && (
              <button
                type="button"
                className={`fp-icon-btn${wordWrap ? ' fp-action-active' : ''}`}
                title={wordWrap ? '关闭自动换行' : '开启自动换行'}
                aria-label={wordWrap ? '关闭自动换行' : '开启自动换行'}
                onClick={(event) => {
                  event.stopPropagation();
                  setWordWrap((w) => !w);
                }}
              >
                <WrapIcon />
              </button>
            )}
            <button
              type="button"
              className="fp-icon-btn"
              title="复制预览内容"
              aria-label="复制预览内容"
              onClick={handleCopy}
            >
              {copied ? <CheckIcon /> : <CopyIcon />}
            </button>
            <button
              type="button"
              className="fp-icon-btn"
              title="弹窗全屏查看"
              aria-label="弹窗全屏查看"
              onClick={openFullscreen}
            >
              <ExpandIcon />
            </button>
          </div>
        )}
      </div>

      {/* Preview body */}
      {!shouldLoad || (query.isPending && !data) ? (
        <div className="fp-skeleton-body" aria-hidden="true">
          <Skeleton className="fp-skel-line fp-skel-w70" />
          <Skeleton className="fp-skel-line fp-skel-w90" />
          <Skeleton className="fp-skel-line fp-skel-w55" />
          <Skeleton className="fp-skel-line fp-skel-w80" />
        </div>
      ) : query.isError || data?.status === 'unavailable' ? (
        <div className="fp-error-bar select-none" onClick={stopBubble}>
          <span className="fp-error-text">
            {data?.status === 'unavailable'
              ? data.reason
              : query.error instanceof Error && query.error.message
                ? query.error.message
                : '暂时无法加载文件预览'}
          </span>
          <button
            type="button"
            className="fp-action-btn"
            onClick={(event) => {
              event.stopPropagation();
              void query.refetch();
            }}
          >
            <RefreshIcon />
            <span>重试</span>
          </button>
        </div>
      ) : okData ? (
        <>
          <div
            className={`fp-body${expanded ? ' fp-body-expanded' : ' fp-body-collapsed'}${
              !expanded && isCollapsible ? ' fp-body-faded' : ''
            }`}
            onClick={stopBubble}
          >
            {okData.text.length === 0 ? (
              <div className="fp-empty select-none">（空文件）</div>
            ) : classification.kind === 'markdown' && mdMode === 'rendered' ? (
              <div className="fp-md-view selectable">
                <MessageSegments
                  segments={[{ type: 'markdown', content: okData.text }]}
                  peer={fileContext.peer}
                  outgoing={false}
                />
              </div>
            ) : (
              <CodeLinesView
                lines={lines}
                totalLines={lines.length}
                maxLines={expanded ? expandedMaxLines : collapsedVisibleLines}
                syntax={classification.syntax}
                showLineNumbers={config.showLineNumbers}
                wordWrap={wordWrap}
              />
            )}
          </div>

          {(isCollapsible || okData.truncated) && (
            <div className="fp-subbar select-none" onClick={stopBubble}>
              {isCollapsible ? (
                <button
                  type="button"
                  className="fp-expand-btn"
                  onClick={(event) => {
                    event.stopPropagation();
                    setExpanded((e) => !e);
                  }}
                >
                  <ChevronIcon rotated={expanded} />
                  <span>
                    {expanded
                      ? '收起预览'
                      : `展开全部（共 ${lines.length.toLocaleString('zh-CN')} 行）`}
                  </span>
                </button>
              ) : (
                <span />
              )}
              {okData.truncated && (
                <span className="fp-trunc-badge" title="文件超过单次预览上限，完整内容请下载查看">
                  仅显示前 {formatBytes(okData.previewBytes)} / {formatBytes(okData.totalBytes)}
                </span>
              )}
            </div>
          )}
        </>
      ) : null}

      {/* Native Cecilia FileCard fused seamlessly as the footer bar */}
      <div className="fp-footer">{renderDefault()}</div>
    </div>
  );
}
