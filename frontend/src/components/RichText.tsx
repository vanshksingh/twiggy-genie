import React, { useEffect, useRef, useState } from 'react';

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={`${keyPrefix}_b_${idx++}`} className="font-bold text-stone-900">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={`${keyPrefix}_c_${idx++}`}
          className="px-1.5 py-0.5 rounded-md bg-stone-100 border border-stone-200 text-[13px] font-mono text-orange-700"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={`${keyPrefix}_i_${idx++}`} className="italic text-stone-800">
          {token.slice(1, -1)}
        </em>,
      );
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

export function RichText({ content }: { content: string }) {
  const lines = content.split('\n');
  const blocks: React.ReactNode[] = [];
  let listItems: { ordered: boolean; text: string }[] = [];

  const flushList = (key: string) => {
    if (listItems.length === 0) return;
    const isOrdered = listItems[0].ordered;
    const Tag = isOrdered ? 'ol' : 'ul';
    blocks.push(
      <Tag
        key={key}
        className={`${isOrdered ? 'list-decimal' : 'list-disc'} pl-5 space-y-1 my-1.5`}
      >
        {listItems.map((item, i) => (
          <li key={i} className="leading-relaxed">
            {renderInline(item.text, `${key}_${i}`)}
          </li>
        ))}
      </Tag>,
    );
    listItems = [];
  };

  lines.forEach((rawLine, i) => {
    const trimmed = rawLine.trim();
    const bulletMatch = /^[-*]\s+(.+)/.exec(trimmed);
    const orderedMatch = /^\d+\.\s+(.+)/.exec(trimmed);

    if (bulletMatch) {
      if (listItems.length > 0 && listItems[0].ordered) flushList(`ol_${i}`);
      listItems.push({ ordered: false, text: bulletMatch[1] });
      return;
    }
    if (orderedMatch) {
      if (listItems.length > 0 && !listItems[0].ordered) flushList(`ul_${i}`);
      listItems.push({ ordered: true, text: orderedMatch[1] });
      return;
    }

    flushList(`lst_${i}`);

    if (!trimmed) {
      blocks.push(<div key={`sp_${i}`} className="h-2" />);
    } else {
      blocks.push(
        <p key={`p_${i}`} className="leading-relaxed">
          {renderInline(rawLine, `p_${i}`)}
        </p>,
      );
    }
  });

  flushList('lst_end');

  return <div className="space-y-0.5 break-words">{blocks}</div>;
}

/** Smoothly types out freshly received assistant replies without re-typing old history. */
export function TypewriterRichText({
  content,
  animate,
  onComplete,
}: {
  content: string;
  animate: boolean;
  onComplete?: () => void;
}) {
  const [shownLen, setShownLen] = useState<number>(() => (animate ? 0 : content.length));
  const contentRef = useRef(content);
  const completedRef = useRef(false);
  const onCompleteRef = useRef(onComplete);
  contentRef.current = content;
  onCompleteRef.current = onComplete;

  useEffect(() => {
    if (!animate) {
      setShownLen(content.length);
      return;
    }
    let rafId = 0;
    let last = performance.now();

    const tick = (now: number) => {
      const target = contentRef.current.length;
      const dt = Math.min(now - last, 64);
      if (dt >= 16) {
        last = now;
        setShownLen((prev) => {
          if (prev >= target) return prev;
          const remaining = target - prev;
          // Smoothly catch up faster if a large burst arrives, steady typewriter pace otherwise
          const step = remaining > 120 ? Math.ceil(remaining / 14) : remaining > 40 ? 3 : 2;
          return Math.min(target, prev + step);
        });
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [animate, content.length]);

  useEffect(() => {
    if (animate && content.length > 0 && shownLen >= content.length && !completedRef.current) {
      completedRef.current = true;
      onCompleteRef.current?.();
    }
  }, [animate, content.length, shownLen]);

  const isTyping = animate && shownLen < content.length;
  const visible = content.slice(0, shownLen);

  return (
    <div className={isTyping ? 'typing-caret' : ''}>
      <RichText content={visible} />
    </div>
  );
}
