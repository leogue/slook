/**
 * Emoji catalogue from emojibase-data (MIT), French labels and keywords. Loaded on demand
 * so the 800 KB source stays out of the main bundle. Emoji newer than SUPPORTED_VERSION are
 * left out: many systems would draw them as empty boxes.
 */

export type Emoji = {
  emoji: string;
  label: string;
  /** Variants for skin tones 1 (light) to 5 (dark), when the emoji has them. */
  tones?: [string, string, string, string, string];
  /** Lowercase label without accents, to rank name matches first. */
  name: string;
  /** Lowercase label and keywords without accents, for search. */
  search: string;
};

export type EmojiCategory = { id: string; label: string; emojis: Emoji[] };

const SUPPORTED_VERSION = 16;

/** emojibase groups, people merged into smileys as most pickers do; 2 (components) is skipped. */
const CATEGORIES: { id: string; label: string; groups: number[] }[] = [
  { id: 'smileys', label: 'Smileys et personnes', groups: [0, 1] },
  { id: 'nature', label: 'Animaux et nature', groups: [3] },
  { id: 'food', label: 'Nourriture et boissons', groups: [4] },
  { id: 'travel', label: 'Voyages et lieux', groups: [5] },
  { id: 'activities', label: 'Activités', groups: [6] },
  { id: 'objects', label: 'Objets', groups: [7] },
  { id: 'symbols', label: 'Symboles', groups: [8] },
  { id: 'flags', label: 'Drapeaux', groups: [9] },
];

type Source = {
  emoji: string;
  label: string;
  group?: number;
  order?: number;
  version: number;
  tags?: string[];
  skins?: { emoji: string; tone?: number | number[] }[];
};

export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

let loading: Promise<EmojiCategory[]> | undefined;

export function loadEmojis(): Promise<EmojiCategory[]> {
  loading ??= import('emojibase-data/fr/data.json').then(({ default: data }) => {
    const byGroup = new Map<number, Emoji[]>();
    const sorted = [...(data as Source[])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    for (const entry of sorted) {
      if (entry.group === undefined || entry.version > SUPPORTED_VERSION) continue;
      const single = (entry.skins ?? []).filter((skin) => typeof skin.tone === 'number');
      const tones =
        single.length === 5
          ? (single
              .sort((a, b) => (a.tone as number) - (b.tone as number))
              .map((skin) => skin.emoji) as Emoji['tones'])
          : undefined;
      const list = byGroup.get(entry.group) ?? [];
      list.push({
        emoji: entry.emoji,
        label: entry.label,
        tones,
        name: normalize(entry.label),
        search: normalize([entry.label, ...(entry.tags ?? [])].join(' ')),
      });
      byGroup.set(entry.group, list);
    }
    return CATEGORIES.map(({ id, label, groups }) => ({
      id,
      label,
      emojis: groups.flatMap((group) => byGroup.get(group) ?? []),
    }));
  });
  return loading;
}

/** The emoji to show for the chosen skin tone (0: default yellow). */
export function withTone(emoji: Emoji, tone: number): string {
  return tone > 0 ? (emoji.tones?.[tone - 1] ?? emoji.emoji) : emoji.emoji;
}

const FREQUENT_KEY = 'slook.emoji.frequent';
const TONE_KEY = 'slook.emoji.tone';
const DEFAULT_FREQUENT = ['👍', '❤️', '😂', '🎉', '👀', '🙏', '✅', '🔥', '💯'];

function read<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : (JSON.parse(value) as T);
  } catch {
    return fallback;
  }
}

/** Base emoji (default tone) ordered by use; a local preference, never sent anywhere. */
export function frequentEmojis(): string[] {
  const counts = read<Record<string, number>>(FREQUENT_KEY, {});
  const used = Object.entries(counts)
    .sort(([, a], [, b]) => b - a)
    .map(([emoji]) => emoji);
  return [...new Set([...used, ...DEFAULT_FREQUENT])].slice(0, 18);
}

export function recordUse(base: string) {
  const counts = read<Record<string, number>>(FREQUENT_KEY, {});
  counts[base] = (counts[base] ?? 0) + 1;
  try {
    localStorage.setItem(FREQUENT_KEY, JSON.stringify(counts));
  } catch {
    // Storage may be full or disabled: the picker still works without memory.
  }
}

export function savedTone(): number {
  const tone = read<number>(TONE_KEY, 0);
  return Number.isInteger(tone) && tone >= 0 && tone <= 5 ? tone : 0;
}

export function saveTone(tone: number) {
  try {
    localStorage.setItem(TONE_KEY, JSON.stringify(tone));
  } catch {
    // Same as above.
  }
}

/**
 * Emoji whose label or keywords contain every word of the query, best first: exact name,
 * name starting with the query, name containing it, then keyword matches.
 */
export function searchEmojis(emojis: Emoji[], query: string, limit = 180): Emoji[] {
  const text = normalize(query.trim());
  if (!text) return [];
  const words = text.split(/\s+/);
  const rank = (emoji: Emoji) =>
    emoji.name === text
      ? 0
      : emoji.name.startsWith(text)
        ? 1
        : words.every((word) => emoji.name.includes(word))
          ? 2
          : 3;
  return emojis
    .filter((emoji) => words.every((word) => emoji.search.includes(word)))
    .map((emoji, index) => ({ emoji, index, rank: rank(emoji) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .slice(0, limit)
    .map(({ emoji }) => emoji);
}
