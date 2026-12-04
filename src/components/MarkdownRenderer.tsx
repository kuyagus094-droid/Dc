import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';

interface MarkdownRendererProps {
  content: string;
  isUserBubble?: boolean;
}

function isSafeUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function renderInline(text: string, isUserBubble: boolean): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRegex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\([^)]+\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];

    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={keyIdx++}
          className={`px-1.5 py-0.5 rounded text-[0.85em] font-mono ${
            isUserBubble
              ? 'bg-white/20 text-white'
              : 'bg-zinc-200/80 dark:bg-white/[0.08] text-zinc-900 dark:text-zinc-100'
          }`}
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={keyIdx++} className="font-semibold">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={keyIdx++} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    } else if (token.startsWith('[')) {
      const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (linkMatch && isSafeUrl(linkMatch[2])) {
        nodes.push(
          <a
            key={keyIdx++}
            href={linkMatch[2]}
            target="_blank"
            rel="noopener noreferrer"
            className={`underline underline-offset-2 ${
              isUserBubble ? 'text-white' : 'text-[#5865F2] dark:text-[#7C88FF]'
            }`}
          >
            {linkMatch[1]}
          </a>
        );
      } else {
        nodes.push(token);
      }
    }

    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(code).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <div className="my-2.5 max-w-full min-w-0 rounded-xl overflow-hidden border border-zinc-200 dark:border-white/[0.08] bg-[#0B0C0F] text-zinc-100">
      <div className="flex items-center justify-between px-3 py-1.5 bg-[#14161A] border-b border-white/[0.06] text-xs text-zinc-400">
        <span className="font-mono truncate">{language || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 px-2 py-1 rounded hover:bg-white/[0.08] text-zinc-300 transition-colors cursor-pointer shrink-0"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="p-3 overflow-x-auto max-w-full text-xs leading-relaxed font-mono">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({ content, isUserBubble = false }) => {
  const blocks: Array<{ type: 'code'; lang: string; code: string } | { type: 'text'; text: string }> = [];
  const fenceRegex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
  let last = 0;
  let match: RegExpExecArray | null;

  while ((match = fenceRegex.exec(content)) !== null) {
    if (match.index > last) {
      blocks.push({ type: 'text', text: content.slice(last, match.index) });
    }
    blocks.push({ type: 'code', lang: match[1] || 'text', code: match[2].replace(/\n$/, '') });
    last = fenceRegex.lastIndex;
  }

  if (last < content.length) {
    blocks.push({ type: 'text', text: content.slice(last) });
  }

  return (
    <div className="space-y-1.5 text-[14px] leading-relaxed break-words min-w-0 max-w-full">
      {blocks.map((block, bIdx) => {
        if (block.type === 'code') {
          return <CodeBlock key={bIdx} language={block.lang} code={block.code} />;
        }

        const lines = block.text.split('\n');
        return (
          <div key={bIdx} className="space-y-1">
            {lines.map((line, lIdx) => {
              const trimmed = line.trim();
              if (!trimmed) return <div key={lIdx} className="h-1.5" />;

              if (trimmed.startsWith('### ')) {
                return (
                  <h4 key={lIdx} className="font-display font-semibold text-sm pt-1">
                    {renderInline(trimmed.slice(4), isUserBubble)}
                  </h4>
                );
              }
              if (trimmed.startsWith('## ')) {
                return (
                  <h3 key={lIdx} className="font-display font-semibold text-base pt-1">
                    {renderInline(trimmed.slice(3), isUserBubble)}
                  </h3>
                );
              }
              if (trimmed.startsWith('# ')) {
                return (
                  <h2 key={lIdx} className="font-display font-bold text-lg pt-1">
                    {renderInline(trimmed.slice(2), isUserBubble)}
                  </h2>
                );
              }

              if (/^[-*•]\s+/.test(trimmed)) {
                return (
                  <div key={lIdx} className="flex items-start gap-2 pl-1">
                    <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-current opacity-60 shrink-0" />
                    <span>{renderInline(trimmed.replace(/^[-*•]\s+/, ''), isUserBubble)}</span>
                  </div>
                );
              }

              if (/^\d+\.\s+/.test(trimmed)) {
                const numMatch = /^(\d+\.)\s+(.*)$/.exec(trimmed);
                if (numMatch) {
                  return (
                    <div key={lIdx} className="flex items-start gap-2 pl-1">
                      <span className="font-mono text-xs mt-0.5 opacity-75 shrink-0">{numMatch[1]}</span>
                      <span>{renderInline(numMatch[2], isUserBubble)}</span>
                    </div>
                  );
                }
              }

              return <p key={lIdx}>{renderInline(line, isUserBubble)}</p>;
            })}
          </div>
        );
      })}
    </div>
  );
};
