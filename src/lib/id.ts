/**
 * Sortable-ish unique id. Time prefix keeps rows roughly insertion-ordered in
 * indexes; the random suffix avoids collisions within the same millisecond.
 */
export function newId(): string {
  const time = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 10);
  return `${time}${rand}`;
}
