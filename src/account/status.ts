import { useSyncExternalStore } from 'react'

export interface Status {
  /** Whether there is a server to keep a diary on. Null until it has been asked. */
  server: boolean | null
  /** The account of the diary in this browser. */
  email: string | null
  /** False when the server wants you to log in again. */
  signedIn: boolean | null
  /** When everything here was last on the server too. */
  at: Date | null
  trouble: 'offline' | 'full' | null
}

let status: Status = { server: null, email: null, signedIn: null, at: null, trouble: null }
const watchers = new Set<() => void>()
export const statusNow = () => status
export function tell(change: Partial<Status>) {
  status = { ...status, ...change }
  watchers.forEach((fn) => fn())
}
const watch = (fn: () => void) => {
  watchers.add(fn)
  return () => void watchers.delete(fn)
}
export const useStatus = () => useSyncExternalStore(watch, statusNow)
