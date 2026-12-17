import type { Space } from '../app/api';

/** Where to come back to on this device: identifiers only, no content. */
const SPACE = 'slook.last.space';
const CHANNEL = 'slook.last.channel.';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // A convenience only.
  }
}

export const rememberSpace = (space: Space) => write(SPACE, `${space.org}/${space.workspace}`);
export const lastSpace = () => read(SPACE);
export const rememberChannel = (workspace: string, channel: string) =>
  write(CHANNEL + workspace, channel);
export const lastChannel = (workspace: string) => read(CHANNEL + workspace);
