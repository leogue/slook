import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { buildTimeline, type ChatMessage, DayDivider, MessageGroup, UnreadDivider } from '#ui';

type Entry = { message: ChatMessage; position: 'single' | 'first' | 'middle' | 'last' };

const NEAR = 120;

/**
 * A conversation or a thread. It stays at the bottom while the reader is there, keeps its
 * place when older messages arrive above, and goes to `target` once it is displayed.
 */
export function Timeline({
  messages,
  self,
  firstUnreadId,
  target,
  onTargetShown,
  onReachTop,
  onBottomChange,
  separatorAfterFirst,
  top,
  empty,
  children,
}: {
  messages: ChatMessage[];
  self?: string;
  firstUnreadId?: string;
  target?: string;
  onTargetShown?: () => void;
  onReachTop?: () => void;
  onBottomChange?: (atBottom: boolean) => void;
  /** In a thread: a « N réponses » rule under the root message. */
  separatorAfterFirst?: number;
  top?: ReactNode;
  empty?: ReactNode;
  children: (entry: Entry) => ReactNode;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const bottom = useRef(true);
  const before = useRef<{ first?: string; last?: string; height: number }>({ height: 0 });

  const sections = useMemo(() => {
    if (separatorAfterFirst === undefined) return [buildTimeline(messages, { firstUnreadId })];
    const [root, ...replies] = messages;
    const head = root ? buildTimeline([root]) : [];
    const day = head.find((item) => item.kind === 'day')?.label;
    const tail = buildTimeline(replies);
    // Replies of the same day as the root do not repeat its day label.
    if (tail[0]?.kind === 'day' && tail[0].label === day) tail.shift();
    return [head, tail];
  }, [messages, firstUnreadId, separatorAfterFirst]);

  const first = messages[0]?.id;
  const last = messages.at(-1);
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const previous = before.current;
    const posted = last?.id !== previous.last && last?.authorId === self;
    if (bottom.current || posted) {
      element.scrollTop = element.scrollHeight;
    } else if (first !== previous.first && last?.id === previous.last) {
      element.scrollTop += element.scrollHeight - previous.height;
    }
    before.current = { first, last: last?.id, height: element.scrollHeight };
  });

  // biome-ignore lint/correctness/useExhaustiveDependencies: try again whenever messages arrive
  useEffect(() => {
    const row = target && document.getElementById(`message-${target}`);
    if (!row || !scroller.current?.contains(row)) return;
    bottom.current = false;
    // At once: a slow scroll starts at the bottom, where the next message would hold it back.
    row.scrollIntoView({ block: 'center' });
    row.animate(
      [
        { backgroundColor: 'color-mix(in oklab, var(--color-primary) 20%, transparent)' },
        { backgroundColor: 'transparent' },
      ],
      { duration: 1800, easing: 'ease-out' },
    );
    onTargetShown?.();
  }, [target, messages]);

  function measure() {
    const element = scroller.current;
    if (!element) return;
    if (element.scrollTop < 400) onReachTop?.();
    const atBottom = element.scrollHeight - element.scrollTop - element.clientHeight < NEAR;
    if (atBottom !== bottom.current) {
      bottom.current = atBottom;
      onBottomChange?.(atBottom);
    }
  }
  // A short first page leaves nothing to scroll: ask for more without waiting.
  // biome-ignore lint/correctness/useExhaustiveDependencies: measure after each new page
  useEffect(measure, [messages]);

  return (
    <div
      ref={scroller}
      onScroll={measure}
      className="min-h-0 flex-1 overflow-y-auto px-3 pt-4 pb-6 [overflow-anchor:none]"
    >
      {top}
      {messages.length === 0 ? (
        empty
      ) : (
        <ol aria-label="Messages" className="flex flex-col">
          <SectionItems items={sections[0] ?? []}>{children}</SectionItems>
          {sections[1] && (
            <SectionItems items={sections[1]} separator={separatorAfterFirst}>
              {children}
            </SectionItems>
          )}
        </ol>
      )}
    </div>
  );
}

function SectionItems({
  items,
  separator = 0,
  children,
}: {
  items: ReturnType<typeof buildTimeline>;
  separator?: number;
  children: (entry: Entry) => ReactNode;
}) {
  return (
    <>
      {separator > 0 && (
        <li className="flex items-center gap-3 py-3">
          <span className="text-label-sm text-ink-muted">
            {separator === 1 ? '1 réponse' : `${separator} réponses`}
          </span>
          <span className="h-px flex-1 bg-outline-soft" />
        </li>
      )}
      {items.map((item) => {
        if (item.kind === 'day') return <DayDivider key={item.key} label={item.label} />;
        if (item.kind === 'unread') return <UnreadDivider key={item.key} />;
        return <MessageGroup key={item.key}>{item.messages.map(children)}</MessageGroup>;
      })}
    </>
  );
}
