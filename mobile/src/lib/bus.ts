// Small in-app events: a message to show, a session that ended.
type Handler = (detail: unknown) => void
const handlers = new Map<string, Set<Handler>>()
export function on(name: string, run: Handler) {
  const all = handlers.get(name) ?? new Set<Handler>()
  handlers.set(name, all.add(run))
  return () => { all.delete(run) }
}
export const emit = (name: string, detail?: unknown) => { handlers.get(name)?.forEach((run) => run(detail)) }
