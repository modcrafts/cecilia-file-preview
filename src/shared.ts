import type { Peer } from '@acidify/cecilia-plugin-sdk/model';

export type PreviewLoadMode = 'auto' | 'manual';
export type MarkdownViewMode = 'rendered' | 'source';
export type FilePreviewKind = 'markdown' | 'json' | 'code' | 'text';

export interface FilePreviewConfig {
  loadMode: PreviewLoadMode;
  defaultMarkdownMode: MarkdownViewMode;
  prettyJson: boolean;
  showLineNumbers: boolean;
  wordWrap: boolean;
  cardWidth: number;
  expandedWidth: number;
  expandedMaxHeight: number;
  maxPreviewKB: number;
  extraExtensions: string[];
}

export const defaultConfig: FilePreviewConfig = {
  loadMode: 'auto',
  defaultMarkdownMode: 'rendered',
  prettyJson: true,
  showLineNumbers: true,
  wordWrap: true,
  cardWidth: 460,
  expandedWidth: 720,
  expandedMaxHeight: 500,
  maxPreviewKB: 100,
  extraExtensions: [],
};

export function normalizeConfig(raw: Record<string, unknown> | undefined): FilePreviewConfig {
  const loadMode: PreviewLoadMode = raw?.loadMode === 'manual' ? 'manual' : 'auto';
  const defaultMarkdownMode: MarkdownViewMode = raw?.defaultMarkdownMode === 'source' ? 'source' : 'rendered';
  const prettyJson = typeof raw?.prettyJson === 'boolean' ? raw.prettyJson : defaultConfig.prettyJson;
  const showLineNumbers = typeof raw?.showLineNumbers === 'boolean' ? raw.showLineNumbers : defaultConfig.showLineNumbers;
  const wordWrap = typeof raw?.wordWrap === 'boolean' ? raw.wordWrap : defaultConfig.wordWrap;
  const rawCardWidth = typeof raw?.cardWidth === 'number' && Number.isFinite(raw.cardWidth) ? raw.cardWidth : defaultConfig.cardWidth;
  const cardWidth = Math.min(760, Math.max(320, Math.round(rawCardWidth)));
  const rawExpandedWidth =
    typeof raw?.expandedWidth === 'number' && Number.isFinite(raw.expandedWidth) ? raw.expandedWidth : defaultConfig.expandedWidth;
  const expandedWidth = Math.max(cardWidth, Math.min(1100, Math.max(460, Math.round(rawExpandedWidth))));
  const rawExpandedMaxHeight =
    typeof raw?.expandedMaxHeight === 'number' && Number.isFinite(raw.expandedMaxHeight)
      ? raw.expandedMaxHeight
      : defaultConfig.expandedMaxHeight;
  const expandedMaxHeight =
    rawExpandedMaxHeight <= 0 ? 0 : Math.min(900, Math.max(200, Math.round(rawExpandedMaxHeight)));
  const rawMaxKB = typeof raw?.maxPreviewKB === 'number' && Number.isFinite(raw.maxPreviewKB) ? raw.maxPreviewKB : defaultConfig.maxPreviewKB;
  const maxPreviewKB = Math.min(512, Math.max(16, Math.round(rawMaxKB)));
  const extraExtensions = Array.isArray(raw?.extraExtensions)
    ? raw.extraExtensions.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : [];
  return {
    loadMode,
    defaultMarkdownMode,
    prettyJson,
    showLineNumbers,
    wordWrap,
    cardWidth,
    expandedWidth,
    expandedMaxHeight,
    maxPreviewKB,
    extraExtensions,
  };
}

export interface FileClassification {
  previewable: boolean;
  kind: FilePreviewKind;
  /** Short display badge such as `JSON`, `Markdown`, `TypeScript`, `YAML`, `Text`. */
  languageLabel: string;
  /** Highlighter dialect used by `src/highlight.ts`. */
  syntax: 'json' | 'markdown' | 'yaml' | 'xml' | 'diff' | 'ini' | 'code' | 'plain';
}

interface ExtensionMeta {
  kind: FilePreviewKind;
  languageLabel: string;
  syntax: FileClassification['syntax'];
}

const extensionMap: Readonly<Record<string, ExtensionMeta>> = {
  // Markdown
  '.md': { kind: 'markdown', languageLabel: 'Markdown', syntax: 'markdown' },
  '.markdown': { kind: 'markdown', languageLabel: 'Markdown', syntax: 'markdown' },
  '.mdx': { kind: 'markdown', languageLabel: 'MDX', syntax: 'markdown' },

  // JSON
  '.json': { kind: 'json', languageLabel: 'JSON', syntax: 'json' },
  '.jsonc': { kind: 'json', languageLabel: 'JSONC', syntax: 'json' },
  '.json5': { kind: 'json', languageLabel: 'JSON5', syntax: 'json' },
  '.jsonl': { kind: 'code', languageLabel: 'JSONL', syntax: 'json' },
  '.ndjson': { kind: 'code', languageLabel: 'NDJSON', syntax: 'json' },

  // Config & structured text
  '.yaml': { kind: 'code', languageLabel: 'YAML', syntax: 'yaml' },
  '.yml': { kind: 'code', languageLabel: 'YAML', syntax: 'yaml' },
  '.toml': { kind: 'code', languageLabel: 'TOML', syntax: 'ini' },
  '.ini': { kind: 'code', languageLabel: 'INI', syntax: 'ini' },
  '.cfg': { kind: 'code', languageLabel: 'CFG', syntax: 'ini' },
  '.conf': { kind: 'code', languageLabel: 'CONF', syntax: 'ini' },
  '.env': { kind: 'code', languageLabel: 'ENV', syntax: 'ini' },
  '.properties': { kind: 'code', languageLabel: 'Properties', syntax: 'ini' },
  '.xml': { kind: 'code', languageLabel: 'XML', syntax: 'xml' },
  '.html': { kind: 'code', languageLabel: 'HTML', syntax: 'xml' },
  '.htm': { kind: 'code', languageLabel: 'HTML', syntax: 'xml' },
  '.svg': { kind: 'code', languageLabel: 'SVG', syntax: 'xml' },
  '.diff': { kind: 'code', languageLabel: 'Diff', syntax: 'diff' },
  '.patch': { kind: 'code', languageLabel: 'Patch', syntax: 'diff' },

  // Plain text / logs / tabular
  '.txt': { kind: 'text', languageLabel: 'Text', syntax: 'plain' },
  '.log': { kind: 'text', languageLabel: 'Log', syntax: 'plain' },
  '.csv': { kind: 'text', languageLabel: 'CSV', syntax: 'plain' },
  '.tsv': { kind: 'text', languageLabel: 'TSV', syntax: 'plain' },

  // Programming languages
  '.js': { kind: 'code', languageLabel: 'JavaScript', syntax: 'code' },
  '.mjs': { kind: 'code', languageLabel: 'JavaScript', syntax: 'code' },
  '.cjs': { kind: 'code', languageLabel: 'JavaScript', syntax: 'code' },
  '.jsx': { kind: 'code', languageLabel: 'JSX', syntax: 'code' },
  '.ts': { kind: 'code', languageLabel: 'TypeScript', syntax: 'code' },
  '.mts': { kind: 'code', languageLabel: 'TypeScript', syntax: 'code' },
  '.cts': { kind: 'code', languageLabel: 'TypeScript', syntax: 'code' },
  '.tsx': { kind: 'code', languageLabel: 'TSX', syntax: 'code' },
  '.py': { kind: 'code', languageLabel: 'Python', syntax: 'code' },
  '.go': { kind: 'code', languageLabel: 'Go', syntax: 'code' },
  '.rs': { kind: 'code', languageLabel: 'Rust', syntax: 'code' },
  '.java': { kind: 'code', languageLabel: 'Java', syntax: 'code' },
  '.kt': { kind: 'code', languageLabel: 'Kotlin', syntax: 'code' },
  '.kts': { kind: 'code', languageLabel: 'Kotlin', syntax: 'code' },
  '.c': { kind: 'code', languageLabel: 'C', syntax: 'code' },
  '.h': { kind: 'code', languageLabel: 'C/C++', syntax: 'code' },
  '.cpp': { kind: 'code', languageLabel: 'C++', syntax: 'code' },
  '.cc': { kind: 'code', languageLabel: 'C++', syntax: 'code' },
  '.hpp': { kind: 'code', languageLabel: 'C++', syntax: 'code' },
  '.cs': { kind: 'code', languageLabel: 'C#', syntax: 'code' },
  '.swift': { kind: 'code', languageLabel: 'Swift', syntax: 'code' },
  '.rb': { kind: 'code', languageLabel: 'Ruby', syntax: 'code' },
  '.php': { kind: 'code', languageLabel: 'PHP', syntax: 'code' },
  '.lua': { kind: 'code', languageLabel: 'Lua', syntax: 'code' },
  '.sh': { kind: 'code', languageLabel: 'Shell', syntax: 'code' },
  '.bash': { kind: 'code', languageLabel: 'Bash', syntax: 'code' },
  '.zsh': { kind: 'code', languageLabel: 'Zsh', syntax: 'code' },
  '.ps1': { kind: 'code', languageLabel: 'PowerShell', syntax: 'code' },
  '.bat': { kind: 'code', languageLabel: 'Batch', syntax: 'code' },
  '.sql': { kind: 'code', languageLabel: 'SQL', syntax: 'code' },
  '.css': { kind: 'code', languageLabel: 'CSS', syntax: 'code' },
  '.scss': { kind: 'code', languageLabel: 'SCSS', syntax: 'code' },
  '.less': { kind: 'code', languageLabel: 'Less', syntax: 'code' },
  '.vue': { kind: 'code', languageLabel: 'Vue', syntax: 'xml' },
  '.svelte': { kind: 'code', languageLabel: 'Svelte', syntax: 'xml' },
  '.dockerfile': { kind: 'code', languageLabel: 'Dockerfile', syntax: 'code' },
};

const exactFilenameMap: Readonly<Record<string, ExtensionMeta>> = {
  dockerfile: { kind: 'code', languageLabel: 'Dockerfile', syntax: 'code' },
  makefile: { kind: 'code', languageLabel: 'Makefile', syntax: 'code' },
  readme: { kind: 'text', languageLabel: 'Text', syntax: 'plain' },
  license: { kind: 'text', languageLabel: 'Text', syntax: 'plain' },
  '.gitignore': { kind: 'text', languageLabel: 'Gitignore', syntax: 'ini' },
  '.editorconfig': { kind: 'code', languageLabel: 'EditorConfig', syntax: 'ini' },
  '.env': { kind: 'code', languageLabel: 'ENV', syntax: 'ini' },
};

function normalizeExtension(ext: string): string {
  const trimmed = ext.trim().toLowerCase();
  if (!trimmed) return '';
  return trimmed.startsWith('.') ? trimmed : `.${trimmed}`;
}

export function classifyFileName(fileName: string, extraExtensions: readonly string[] = []): FileClassification {
  const base = fileName.trim().split(/[\\/]/).at(-1) ?? '';
  const lower = base.toLowerCase();
  if (!lower) {
    return { previewable: false, kind: 'text', languageLabel: 'Text', syntax: 'plain' };
  }

  const exact = exactFilenameMap[lower];
  if (exact) return { previewable: true, ...exact };

  const dotIndex = lower.lastIndexOf('.');
  if (dotIndex > 0) {
    const ext = lower.slice(dotIndex);
    const known = extensionMap[ext];
    if (known) return { previewable: true, ...known };

    for (const extra of extraExtensions) {
      if (normalizeExtension(extra) === ext) {
        return {
          previewable: true,
          kind: 'code',
          languageLabel: ext.slice(1).toUpperCase(),
          syntax: 'code',
        };
      }
    }
  }

  return { previewable: false, kind: 'text', languageLabel: 'Text', syntax: 'plain' };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(mb >= 100 ? 0 : 1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export interface PreviewRequest {
  peer: Peer;
  fileId: string;
  hash: string | null;
  outgoing: boolean;
  name: string;
  size: number;
  maxBytes: number;
}

export type PreviewResult =
  | {
      status: 'ok';
      text: string;
      truncated: boolean;
      previewBytes: number;
      totalBytes: number;
      encoding: 'utf-8' | 'gb18030';
      lineCount: number;
    }
  | {
      status: 'binary';
      reason: string;
    }
  | {
      status: 'unavailable';
      reason: string;
    };
