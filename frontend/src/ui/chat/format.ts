const time = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });
const day = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });

export function formatTime(date: Date): string {
  return time.format(date);
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** « Aujourd’hui », « Hier » or « mardi 15 décembre ». */
export function formatDay(date: Date, now = new Date()): string {
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  if (days === 0) return 'Aujourd’hui';
  if (days === 1) return 'Hier';
  const label = day.format(date);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function formatReplies(count: number): string {
  return count === 1 ? '1 réponse' : `${count} réponses`;
}

/** « d’Alice Martin » or « de Bruno Petit »: French elision before a vowel or a mute h. */
export function ofName(name: string): string {
  return /^[aeiouyhàâäéèêëîïôöùûü]/i.test(name.trim()) ? `d’${name}` : `de ${name}`;
}

const longDay = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' });

/** Tomorrow at 9:00, local time. */
export function tomorrowMorning(now = new Date()): Date {
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9, 0);
  return date;
}

/** Next Monday at 9:00 (a week later if today is Monday). */
export function nextMondayMorning(now = new Date()): Date {
  const days = (8 - now.getDay()) % 7 || 7;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 9, 0);
}

/** « demain à 09:00 », « lundi à 09:00 » within a week, else « le 24 décembre à 14:30 ». */
export function formatSchedule(date: Date, now = new Date()): string {
  const start = (value: Date) =>
    new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const days = Math.round((start(date) - start(now)) / 86_400_000);
  const time = formatTime(date);
  if (days === 0) return `aujourd’hui à ${time}`;
  if (days === 1) return `demain à ${time}`;
  if (days > 1 && days < 7) {
    return `${new Intl.DateTimeFormat('fr-FR', { weekday: 'long' }).format(date)} à ${time}`;
  }
  return `le ${longDay.format(date)} à ${time}`;
}

/** « 820 octets », « 12 Ko », « 3,4 Mo ». */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} octets`;
  const [value, unit] =
    bytes < 1024 * 1024
      ? [bytes / 1024, 'Ko']
      : bytes < 1024 ** 3
        ? [bytes / 1024 ** 2, 'Mo']
        : [bytes / 1024 ** 3, 'Go'];
  return `${value.toLocaleString('fr-FR', { maximumFractionDigits: value < 10 ? 1 : 0 })} ${unit}`;
}
