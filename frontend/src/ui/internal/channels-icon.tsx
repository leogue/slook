import type { SVGProps } from 'react';

/**
 * A slanted hash in a rounded square: the « Canaux » section. Drawn for 16px: a softer,
 * larger frame and a smaller hash with a finer stroke, so it breathes at that size. The hash
 * leans like the channel icons below it.
 */
export function ChannelsIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...props}>
      <rect x="2.75" y="2.75" width="18.5" height="18.5" rx="6" />
      <path d="M10.6 8.25l-.9 7.5M14.3 8.25l-.9 7.5M8.6 10.6h7.1M8.3 13.4h7.1" strokeWidth="1.75" />
    </svg>
  );
}
