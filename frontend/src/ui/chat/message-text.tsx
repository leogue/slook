import type { ReactNode } from 'react';

const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Text with clickable web addresses and the mentions that really notified someone. It only
 * builds React elements from text: nothing in a message can become markup.
 */
export function MessageText({ text, mentions = [] }: { text: string; mentions?: string[] }) {
  // Longest first, so « @Alice Martin » wins over « @Alice ».
  const names = [...mentions].sort((a, b) => b.length - a.length).map((name) => `@${name}`);
  const pattern = new RegExp(['https?://[^\\s<>"]+', ...names.map(literal)].join('|'), 'g');
  const parts: ReactNode[] = [];
  let end = 0;
  for (const match of text.matchAll(pattern)) {
    const [found] = match;
    parts.push(text.slice(end, match.index));
    end = match.index + found.length;
    if (names.includes(found)) {
      parts.push(
        <span
          key={match.index}
          className="rounded-xs bg-primary-container px-1 text-on-primary-container"
        >
          {found}
        </span>,
      );
      continue;
    }
    // Punctuation that ends the sentence is not part of the address.
    const url = found.replace(/[.,;:!?)\]»]+$/, '');
    parts.push(
      <a
        key={match.index}
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="focus-ring rounded-xs break-all text-primary underline underline-offset-2"
      >
        {url}
      </a>,
      found.slice(url.length),
    );
  }
  parts.push(text.slice(end));
  return <>{parts}</>;
}
