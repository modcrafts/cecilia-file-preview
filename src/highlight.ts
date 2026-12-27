import type { FileClassification } from './shared.ts';

export type TokenKind =
  | 'plain'
  | 'key'
  | 'string'
  | 'number'
  | 'keyword'
  | 'comment'
  | 'punct'
  | 'tag'
  | 'attr'
  | 'diff-add'
  | 'diff-del'
  | 'diff-hunk';

export interface HighlightToken {
  kind: TokenKind;
  value: string;
}

const codeKeywords = new Set([
  'as',
  'async',
  'await',
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'def',
  'default',
  'delete',
  'do',
  'elif',
  'else',
  'enum',
  'export',
  'extends',
  'false',
  'False',
  'finally',
  'fn',
  'for',
  'from',
  'func',
  'function',
  'if',
  'impl',
  'import',
  'in',
  'interface',
  'is',
  'let',
  'match',
  'mod',
  'mut',
  'new',
  'nil',
  'None',
  'not',
  'null',
  'of',
  'or',
  'package',
  'private',
  'protected',
  'pub',
  'public',
  'readonly',
  'return',
  'self',
  'static',
  'struct',
  'super',
  'switch',
  'this',
  'throw',
  'trait',
  'true',
  'True',
  'try',
  'type',
  'typeof',
  'undefined',
  'use',
  'var',
  'void',
  'where',
  'while',
  'with',
  'yield',
  'SELECT',
  'FROM',
  'WHERE',
  'INSERT',
  'INTO',
  'UPDATE',
  'SET',
  'DELETE',
  'CREATE',
  'TABLE',
  'INDEX',
  'JOIN',
  'LEFT',
  'RIGHT',
  'INNER',
  'ORDER',
  'GROUP',
  'BY',
  'LIMIT',
  'AND',
  'OR',
  'NOT',
  'NULL',
]);

export function tryPrettyJson(
  text: string,
  truncated: boolean,
): { formatted: string; isValidJson: boolean; differs: boolean } {
  if (truncated) {
    return { formatted: text, isValidJson: false, differs: false };
  }
  const trimmed = text.trim();
  if (!trimmed) {
    return { formatted: text, isValidJson: false, differs: false };
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    const formatted = JSON.stringify(parsed, null, 2);
    return {
      formatted,
      isValidJson: true,
      differs: formatted !== text.trimEnd(),
    };
  } catch {
    return { formatted: text, isValidJson: false, differs: false };
  }
}

const jsonPattern =
  /(\/\/.*$|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\])*")(\s*:)?|(-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)|\b(true|false|null)\b|([{}[\]:,])/g;

function tokenizeJsonLine(line: string): HighlightToken[] {
  const tokens: HighlightToken[] = [];
  let lastIndex = 0;
  jsonPattern.lastIndex = 0;

  for (let match = jsonPattern.exec(line); match !== null; match = jsonPattern.exec(line)) {
    if (match.index > lastIndex) {
      tokens.push({ kind: 'plain', value: line.slice(lastIndex, match.index) });
    }
    const [full, comment, str, colon, num, kw, punct] = match;
    if (comment) {
      tokens.push({ kind: 'comment', value: comment });
    } else if (str !== undefined) {
      if (colon) {
        tokens.push({ kind: 'key', value: str });
        tokens.push({ kind: 'punct', value: colon });
      } else {
        tokens.push({ kind: 'string', value: str });
      }
    } else if (num !== undefined) {
      tokens.push({ kind: 'number', value: num });
    } else if (kw !== undefined) {
      tokens.push({ kind: 'keyword', value: kw });
    } else if (punct !== undefined) {
      tokens.push({ kind: 'punct', value: punct });
    } else if (full) {
      tokens.push({ kind: 'plain', value: full });
    }
    lastIndex = jsonPattern.lastIndex;
  }

  if (lastIndex < line.length) {
    tokens.push({ kind: 'plain', value: line.slice(lastIndex) });
  }
  return tokens;
}

function tokenizeYamlLine(line: string): HighlightToken[] {
  const trimmed = line.trimStart();
  if (trimmed.startsWith('#')) {
    return [{ kind: 'comment', value: line }];
  }
  const keyMatch = /^(\s*(?:-\s+)?)([^#:\n]+?)(:)(\s*)(.*)$/.exec(line);
  if (!keyMatch) {
    return tokenizeCodeLine(line);
  }
  const [, indent = '', key = '', colon = ':', space = '', rest = ''] = keyMatch;
  const tokens: HighlightToken[] = [];
  if (indent) tokens.push({ kind: 'plain', value: indent });
  tokens.push({ kind: 'key', value: key });
  tokens.push({ kind: 'punct', value: colon });
  if (space) tokens.push({ kind: 'plain', value: space });
  if (rest) {
    tokens.push(...tokenizeCodeLine(rest));
  }
  return tokens;
}

function tokenizeIniLine(line: string): HighlightToken[] {
  const trimmed = line.trimStart();
  if (trimmed.startsWith('#') || trimmed.startsWith(';')) {
    return [{ kind: 'comment', value: line }];
  }
  if (/^\s*\[[^\]]+\]\s*$/.test(line)) {
    return [{ kind: 'tag', value: line }];
  }
  const kvMatch = /^(\s*)([^=\s#;]+)(\s*=\s*)(.*)$/.exec(line);
  if (!kvMatch) {
    return [{ kind: 'plain', value: line }];
  }
  const [, indent = '', key = '', eq = '=', val = ''] = kvMatch;
  const tokens: HighlightToken[] = [];
  if (indent) tokens.push({ kind: 'plain', value: indent });
  tokens.push({ kind: 'key', value: key });
  tokens.push({ kind: 'punct', value: eq });
  if (val) tokens.push(...tokenizeCodeLine(val));
  return tokens;
}

const xmlPattern = /(<!--[\s\S]*?-->)|(<\/?[A-Za-z_][\w:.-]*)|(\/?>)|([A-Za-z_:][\w:.-]*)(=)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/g;

function tokenizeXmlLine(line: string): HighlightToken[] {
  const tokens: HighlightToken[] = [];
  let lastIndex = 0;
  xmlPattern.lastIndex = 0;

  for (let match = xmlPattern.exec(line); match !== null; match = xmlPattern.exec(line)) {
    if (match.index > lastIndex) {
      tokens.push({ kind: 'plain', value: line.slice(lastIndex, match.index) });
    }
    const [full, comment, openTag, closeTag, attrName, eq, str] = match;
    if (comment) tokens.push({ kind: 'comment', value: comment });
    else if (openTag) tokens.push({ kind: 'tag', value: openTag });
    else if (closeTag) tokens.push({ kind: 'tag', value: closeTag });
    else if (attrName && eq) {
      tokens.push({ kind: 'attr', value: attrName });
      tokens.push({ kind: 'punct', value: eq });
    } else if (str) tokens.push({ kind: 'string', value: str });
    else if (full) tokens.push({ kind: 'plain', value: full });
    lastIndex = xmlPattern.lastIndex;
  }

  if (lastIndex < line.length) {
    tokens.push({ kind: 'plain', value: line.slice(lastIndex) });
  }
  return tokens;
}

function tokenizeDiffLine(line: string): HighlightToken[] {
  if (line.startsWith('@@')) return [{ kind: 'diff-hunk', value: line }];
  if (line.startsWith('+++') || line.startsWith('---')) return [{ kind: 'tag', value: line }];
  if (line.startsWith('+')) return [{ kind: 'diff-add', value: line }];
  if (line.startsWith('-')) return [{ kind: 'diff-del', value: line }];
  return [{ kind: 'plain', value: line }];
}

const mdInlinePattern = /(`[^`]+`)|(\*\*[^*]+\*\*|\*[^*]+\*)|(\[[^\]]+\]\([^)]+\))/g;

function tokenizeMarkdownLine(line: string): HighlightToken[] {
  if (/^\s*#{1,6}\s/.test(line)) {
    return [{ kind: 'tag', value: line }];
  }
  if (/^\s*```/.test(line)) {
    return [{ kind: 'keyword', value: line }];
  }
  if (/^\s*>\s?/.test(line)) {
    return [{ kind: 'comment', value: line }];
  }
  const tokens: HighlightToken[] = [];
  let lastIndex = 0;
  mdInlinePattern.lastIndex = 0;
  for (let match = mdInlinePattern.exec(line); match !== null; match = mdInlinePattern.exec(line)) {
    if (match.index > lastIndex) {
      tokens.push({ kind: 'plain', value: line.slice(lastIndex, match.index) });
    }
    const [full, code, emph, link] = match;
    if (code) tokens.push({ kind: 'string', value: code });
    else if (emph) tokens.push({ kind: 'keyword', value: emph });
    else if (link) tokens.push({ kind: 'attr', value: link });
    else if (full) tokens.push({ kind: 'plain', value: full });
    lastIndex = mdInlinePattern.lastIndex;
  }
  if (lastIndex < line.length) {
    tokens.push({ kind: 'plain', value: line.slice(lastIndex) });
  }
  return tokens;
}

const codePattern =
  /(\/\/.*$|\/\*[\s\S]*?\*\/|#.*$|--\s.*$)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\b(0x[0-9a-fA-F]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\b|\b([A-Za-z_]\w*)\b/g;

function tokenizeCodeLine(line: string): HighlightToken[] {
  const tokens: HighlightToken[] = [];
  let lastIndex = 0;
  codePattern.lastIndex = 0;

  for (let match = codePattern.exec(line); match !== null; match = codePattern.exec(line)) {
    if (match.index > lastIndex) {
      tokens.push({ kind: 'plain', value: line.slice(lastIndex, match.index) });
    }
    const [full, comment, str, num, ident] = match;
    if (comment) {
      tokens.push({ kind: 'comment', value: comment });
    } else if (str !== undefined) {
      tokens.push({ kind: 'string', value: str });
    } else if (num !== undefined) {
      tokens.push({ kind: 'number', value: num });
    } else if (ident !== undefined) {
      tokens.push({ kind: codeKeywords.has(ident) ? 'keyword' : 'plain', value: ident });
    } else if (full) {
      tokens.push({ kind: 'plain', value: full });
    }
    lastIndex = codePattern.lastIndex;
  }

  if (lastIndex < line.length) {
    tokens.push({ kind: 'plain', value: line.slice(lastIndex) });
  }
  return tokens;
}

export function tokenizeLine(line: string, syntax: FileClassification['syntax']): HighlightToken[] {
  if (line.length === 0) return [];
  switch (syntax) {
    case 'json':
      return tokenizeJsonLine(line);
    case 'yaml':
      return tokenizeYamlLine(line);
    case 'ini':
      return tokenizeIniLine(line);
    case 'xml':
      return tokenizeXmlLine(line);
    case 'diff':
      return tokenizeDiffLine(line);
    case 'markdown':
      return tokenizeMarkdownLine(line);
    case 'code':
      return tokenizeCodeLine(line);
    case 'plain':
      return [{ kind: 'plain', value: line }];
  }
}
