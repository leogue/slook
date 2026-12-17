import { clsx } from 'clsx';

type AnimatedCheckProps = {
  shown: boolean;
  /** Icon size in px; the wrapper grows to this width. */
  size: 16 | 18;
  /** The parent's flex gap in px, cancelled while the check is hidden. */
  gap: 4 | 8;
};

const sizes = { 16: 'w-4 [&_svg]:size-4', 18: 'w-[18px] [&_svg]:size-[18px]' };
const hiddenGap = { 4: '-mr-1', 8: '-mr-2' };

/**
 * Selection check of `Segment` and `Chip`. Instead of popping in and pushing the label,
 * it opens its slot with the spring, scales in, then draws its stroke.
 */
export function AnimatedCheck({ shown, size, gap }: AnimatedCheckProps) {
  return (
    <span
      aria-hidden="true"
      className={clsx(
        'inline-flex shrink-0 justify-center overflow-visible',
        'transition-[width,margin,opacity,scale] duration-280 ease-spring motion-reduce:transition-none',
        shown ? [sizes[size], 'opacity-100 scale-100'] : ['w-0 opacity-0 scale-50', hiddenGap[gap]],
        size === 18 && shown && '-ml-1',
      )}
    >
      <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M5 12.5l4.5 4.5L19 7.5"
          pathLength={1}
          className={clsx(
            '[stroke-dasharray:1] transition-[stroke-dashoffset] motion-reduce:transition-none',
            shown
              ? '[stroke-dashoffset:0] delay-75 duration-250 ease-standard'
              : '[stroke-dashoffset:1] duration-100',
          )}
        />
      </svg>
    </span>
  );
}
