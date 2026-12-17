import { clsx } from 'clsx';
import { Calendar, Clock, NavArrowDown, Send } from 'iconoir-react';
import {
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type TextareaHTMLAttributes,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Button } from '../components/button';
import { Dialog } from '../components/dialog';
import { Menu, type MenuHandle } from '../components/menu';
import { TextField } from '../components/text-field';
import { formatSchedule, nextMondayMorning, tomorrowMorning } from './format';

/** Grows a textarea with its content, up to its CSS max-height. */
export function useAutosize(value: string) {
  const ref = useRef<HTMLTextAreaElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the height follows the value
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${element.scrollHeight}px`;
  }, [value]);
  return ref;
}

/** Enter sends, Shift+Enter breaks the line; never while an IME composes a character. */
export function isSendKey(event: KeyboardEvent<HTMLTextAreaElement>): boolean {
  return event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing;
}

export type ComposerProps = Omit<
  TextareaHTMLAttributes<HTMLTextAreaElement>,
  'value' | 'onChange' | 'onSubmit'
> & {
  /** Accessible name of the field, e.g. « Message dans #produit ». */
  label: string;
  onSend: (text: string) => void;
  /** Adds the « Programmer l’envoi » menu to the send button. */
  onSchedule?: (text: string, at: Date) => void;
  /** Controlled draft, e.g. to put back a cancelled scheduled message. */
  value?: string;
  onValueChange?: (value: string) => void;
  /** Extra actions on the left of the send button. */
  actions?: ReactNode;
  className?: string;
};

/** Furthest date accepted for a scheduled message. */
const MAX_SCHEDULE_DAYS = 120;

const pad = (value: number) => String(value).padStart(2, '0');
const dateInput = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const timeInput = (date: Date) => `${pad(date.getHours())}:${pad(date.getMinutes())}`;

export function Composer({
  label,
  onSend,
  onSchedule,
  value,
  onValueChange,
  actions,
  placeholder,
  className,
  ...rest
}: ComposerProps) {
  const [own, setOwn] = useState('');
  const text = value ?? own;
  const setText = (next: string) => {
    if (value === undefined) setOwn(next);
    onValueChange?.(next);
  };
  const field = useAutosize(text);
  const menu = useRef<MenuHandle>(null);
  const [custom, setCustom] = useState(false);
  const empty = text.trim().length === 0;

  function send(event?: FormEvent) {
    event?.preventDefault();
    if (empty) return;
    onSend(text.trim());
    setText('');
    field.current?.focus();
  }

  function schedule(at: Date) {
    if (empty || !onSchedule) return;
    onSchedule(text.trim(), at);
    setText('');
    field.current?.focus();
  }

  const tomorrow = tomorrowMorning();
  const monday = nextMondayMorning();
  const capitalize = (label: string) => label.charAt(0).toUpperCase() + label.slice(1);

  return (
    <form
      onSubmit={send}
      className={clsx(
        'flex items-end gap-1 rounded-xl bg-surface-container-high p-2 transition-shadow duration-150 ease-standard focus-within:inset-ring-2 focus-within:inset-ring-focus motion-reduce:transition-none',
        className,
      )}
    >
      <textarea
        ref={field}
        rows={1}
        aria-label={label}
        placeholder={placeholder}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (isSendKey(event)) send(event);
        }}
        className="max-h-60 min-h-10 flex-1 resize-none bg-transparent px-3 py-2 text-body-lg text-ink outline-none placeholder:text-ink-muted"
        {...rest}
      />
      {actions}
      {/*
        One pill split in two: send, then the scheduling menu. Absent while the draft is empty,
        it opens in width and grows in when typing starts, and closes the same way.
      */}
      <div
        inert={empty}
        className={clsx(
          'flex h-10 shrink-0 items-center overflow-hidden rounded-pill bg-primary text-on-primary',
          '[transition:width_220ms_var(--ease-standard),margin_220ms_var(--ease-standard),opacity_150ms_var(--ease-standard),scale_280ms_var(--ease-spring)] motion-reduce:transition-none',
          empty
            ? '-ml-1 w-0 scale-75 opacity-0'
            : ['scale-100 opacity-100', onSchedule ? 'w-[77px]' : 'w-10'],
        )}
      >
        <button
          type="submit"
          aria-label="Envoyer"
          disabled={empty}
          className={clsx(
            'state-layer motion-shape focus-ring inline-flex h-10 items-center justify-center rounded-pill enabled:active:rounded-sm',
            'shrink-0',
            onSchedule ? 'w-11 rounded-r-xs pl-1' : 'w-10',
          )}
        >
          <Send className="icon" aria-hidden="true" />
        </button>
        {onSchedule && (
          <>
            <span aria-hidden="true" className="h-5 w-px shrink-0 bg-on-primary/35" />
            <button
              type="button"
              aria-label="Programmer l’envoi"
              aria-haspopup="menu"
              disabled={empty}
              onClick={(event) => menu.current?.open(event.currentTarget, 'end')}
              className="state-layer motion-shape focus-ring inline-flex h-10 w-8 shrink-0 items-center justify-center rounded-l-xs rounded-r-pill pr-1 enabled:active:rounded-sm [&_.icon]:size-4"
            >
              <NavArrowDown className="icon" aria-hidden="true" />
            </button>
            <Menu
              ref={menu}
              label="Programmer l’envoi"
              title="Programmer l’envoi"
              items={[
                {
                  label: capitalize(formatSchedule(tomorrow)),
                  icon: Clock,
                  onSelect: () => schedule(tomorrow),
                },
                {
                  label: capitalize(formatSchedule(monday)),
                  icon: Clock,
                  onSelect: () => schedule(monday),
                },
                'separator',
                { label: 'Heure personnalisée…', icon: Calendar, onSelect: () => setCustom(true) },
              ]}
            />
            {/* A form may not sit in another form: the dialog lives in the body. */}
            {createPortal(
              <CustomSchedule
                open={custom}
                onClose={() => setCustom(false)}
                onConfirm={(at) => {
                  setCustom(false);
                  schedule(at);
                }}
              />,
              document.body,
            )}
          </>
        )}
      </div>
    </form>
  );
}

function CustomSchedule({
  open,
  onClose,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: (at: Date) => void;
}) {
  const now = new Date();
  const max = new Date(now.getTime() + MAX_SCHEDULE_DAYS * 86_400_000);
  const proposal = new Date(now.getTime() + 60 * 60_000);
  const [date, setDate] = useState(dateInput(proposal));
  const [time, setTime] = useState(timeInput(proposal));
  const [error, setError] = useState<string>();

  function confirm(event: FormEvent) {
    event.preventDefault();
    const at = new Date(`${date}T${time}`);
    if (Number.isNaN(at.getTime()) || at.getTime() <= Date.now()) {
      setError('Choisissez une date et une heure à venir.');
    } else if (at > max) {
      setError(`Choisissez une date dans les ${MAX_SCHEDULE_DAYS} prochains jours.`);
    } else {
      setError(undefined);
      onConfirm(at);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Programmer l’envoi"
      description="Le message partira à l’heure choisie, selon le fuseau de cet appareil."
      closeLabel="Fermer"
    >
      <form noValidate onSubmit={confirm} className="mt-6 grid gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            data-autofocus
            label="Date"
            type="date"
            min={dateInput(now)}
            max={dateInput(max)}
            value={date}
            onChange={(event) => setDate(event.target.value)}
            required
          />
          <TextField
            label="Heure"
            type="time"
            value={time}
            onChange={(event) => setTime(event.target.value)}
            error={error}
            required
          />
        </div>
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="text" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit">Programmer</Button>
        </div>
      </form>
    </Dialog>
  );
}
