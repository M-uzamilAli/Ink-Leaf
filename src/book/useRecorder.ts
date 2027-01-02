import { useCallback, useEffect, useRef, useState } from 'react'
import { record, type Recorded, type Recording } from './recorder'
import { hush } from './VoicePiece'

const trouble = (e: unknown) => {
  const name = (e as Error).name
  if (name === 'NotAllowedError') return 'The diary may not use the microphone. Allow it beside the address bar, then try again.'
  if (name === 'NotFoundError') return 'No microphone was found.'
  return 'The microphone could not be used. Another program may be using it.'
}

/** Records one thing at a time. `keep` stores it and lays it on the page; until that has worked, the recording is held on to. */
export function useRecorder(keep: (made: Recorded) => Promise<void>, onTrouble: (words: string) => void) {
  const [recording, setRecording] = useState<Recording | null>(null)
  const [unsaved, setUnsaved] = useState<Recorded | null>(null)
  const now = useRef<Recording | null>(null)
  const held = useRef<Recorded | null>(null)
  const asking = useRef(false)
  const gone = useRef(false)
  /** Settles once the last recording is on the page, or could not be stored. */
  const laid = useRef<Promise<void>>(Promise.resolve())
  const latest = useRef(keep)
  latest.current = keep

  const store = useCallback(async (made: Recorded) => {
    held.current = made
    try {
      await latest.current(made)
      held.current = null
    } catch {
      // Kept as it is, and offered again.
    }
    if (!gone.current) setUnsaved(held.current)
  }, [])

  const start = useCallback(async () => {
    if (asking.current || now.current || held.current) return
    asking.current = true
    hush()
    try {
      const begun = await record()
      // The diary was shut while the browser was still asking.
      if (gone.current) return begun.drop()
      now.current = begun
      setRecording(begun)
      laid.current = begun.done.then(async (made) => {
        now.current = null
        if (gone.current) return
        setRecording(null)
        if (made) await store(made)
      })
    } catch (e) {
      onTrouble(trouble(e))
    } finally {
      asking.current = false
    }
  }, [onTrouble, store])

  /** True once everything said is safely on a page. */
  const stop = useCallback(async () => {
    now.current?.stop()
    await laid.current
    return !held.current
  }, [])
  const again = useCallback(() => held.current && void store(held.current), [store])

  useEffect(() => {
    gone.current = false
    return () => {
      gone.current = true
      now.current?.drop()
    }
  }, [])

  const busy = !!recording || !!unsaved
  useEffect(() => {
    if (!busy) return
    const ask = (e: BeforeUnloadEvent) => e.preventDefault()
    addEventListener('beforeunload', ask)
    return () => removeEventListener('beforeunload', ask)
  }, [busy])

  return { recording, unsaved, start, stop, again }
}
