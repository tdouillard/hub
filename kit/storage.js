/* localStorage, or null when the browser blocks it: reading the property itself throws then (cookies refused in Safari). */
export function browserStorage() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

/* Runs `task` alone across the tabs of this browser (Safari before 15.4 has no locks: the task then just runs). */
export function withLock(name, task) {
  const locks = globalThis.navigator?.locks;
  return locks?.request ? locks.request(name, task) : task();
}
