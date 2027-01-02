import { ArrowRight, Eye, EyeOff, X } from 'lucide-react'
import { useEffect, useImperativeHandle, useRef, useState, type FormEvent, type Ref } from 'react'
import type { Sound } from './sound'
import { calm } from './useTurn'

/** The key slides in, turns, the strap comes away, and the cover draws back to its own size. */
const IN_MS = 420
const TURN_MS = 460
const FREE_MS = 240
const LEAVE_MS = 340
const STUCK_MS = 460
const wait = (ms: number) => new Promise((done) => setTimeout(done, calm() ? 0 : ms))

type Phase = 'rest' | 'in' | 'stuck' | 'turn' | 'free' | 'leave'

export interface UnlockHandle {
  /** Turns the key without a password, after the diary was opened another way. */
  open: () => Promise<void>
}

interface Props {
  /** Tries the password. False when it does not fit. */
  onTry: (password: string) => Promise<boolean>
  /** The lock is off, and the cover can open. */
  onFree: () => void
  onForgot: () => void
  /** Back to the closed book. */
  onBack: () => void
  onSound: (sound: Sound) => void
  /** The cover is the whole book on a phone, and half of it elsewhere. */
  single: boolean
  handle: Ref<UnlockHandle>
}

/** Room for this many teeth. After that, typing files the same ones again. */
const TEETH = 12
/** Made up, so the key shows that you are typing and never what. */
const tooth = () => 7 + Math.round(Math.random() * 13)

/** The cover seen from close by: only its lock, the key, and a line for the password. */
export function Unlock({ onTry, onFree, onForgot, onBack, onSound, single, handle }: Props) {
  const [phase, setPhase] = useState<Phase>('rest')
  const [words, setWords] = useState('')
  const [teeth, setTeeth] = useState<number[]>([])
  const [shown, setShown] = useState(false)
  const [problem, setProblem] = useState('')
  const [missed, setMissed] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const busy = phase !== 'rest'

  useEffect(() => {
    if (!dialog.current!.open) dialog.current!.showModal()
    field.current?.focus()
  }, [])

  const release = async () => {
    setPhase('turn')
    onSound('unlock')
    await wait(TURN_MS)
    setPhase('free')
    await wait(FREE_MS)
    setPhase('leave')
    await wait(LEAVE_MS)
    onFree()
  }

  useImperativeHandle(handle, () => ({
    open: async () => {
      setProblem('')
      setPhase('in')
      onSound('key')
      await wait(IN_MS)
      await release()
    },
  }))

  const turnKey = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || !words) return
    setProblem('')
    setPhase('in')
    onSound('key')
    let fits = false
    let why = 'This key does not fit'
    try {
      // Working out the key takes about as long as it takes to slide in.
      ;[fits] = await Promise.all([onTry(words), wait(IN_MS)])
    } catch {
      why = 'That did not work. Please try again'
    }
    if (fits) return release()
    setPhase('stuck')
    onSound('stuck')
    await wait(STUCK_MS)
    setPhase('rest')
    setProblem(why)
    setMissed(true)
    field.current?.focus()
    field.current?.select()
  }

  const type = (next: string) => {
    setProblem('')
    setWords(next)
    setTeeth((old) => {
      const now = [...old]
      if (next.length <= words.length) return now.slice(0, next.length)
      for (let i = words.length; i < next.length; i++) now[i % TEETH] = tooth()
      return now
    })
  }

  return (
    <dialog
      ref={dialog}
      className={`unlock is-${phase}${single ? ' from-single' : ''}`}
      aria-label="Unlock the diary"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) onBack()
      }}
      onClick={(e) => e.target === e.currentTarget && !busy && onBack()}
    >
      <button className="unlock-back" aria-label="Back to the cover" title="Back to the cover" disabled={busy} onClick={onBack}>
        <X aria-hidden="true" />
      </button>
      <div className="lock-works" aria-hidden="true">
        <div className="strap" />
        <div className="key-ring">
          <svg className="key" viewBox="0 0 220 64">
            {/* Seen from its edge, halfway through the turn. */}
            <path className="key-edge" d="M8 29h48v6H8zM146 29h66l4 3-4 3h-66z" />
            <g className="key-flat">
              <path className="key-bow" fillRule="evenodd" d="M30 4a28 28 0 1 1 0 56 28 28 0 0 1 0-56zm-4 15a13 13 0 1 0 0 26 13 13 0 0 0 0-26z" />
              <path className="key-shine" d="M12 20A22 22 0 0 1 44 15" />
              <path className="key-blade" d="M134 25h74l8 7-5 5h-77z" />
              {Array.from({ length: TEETH }, (_, i) => (
                <rect key={i} className="key-tooth" x={140 + i * 5.6} y="35" width="5.9" height={20} style={{ scale: `1 ${(teeth[i] ?? 0) / 20}` }} />
              ))}
              <path className="key-groove" d="M138 30h68" />
            </g>
            <path className="key-stem" d="M54 27h82v10H54z" />
            <path className="key-collar" d="M56 23h7v18h-7zM67 25h4v14h-4zM124 23h7v18h-7z" />
            <path className="key-shine" d="M73 29.5h49" />
          </svg>
        </div>
        <svg className="lock-case" viewBox="0 0 100 112">
          <defs>
            <linearGradient id="brass" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#e9cf86" />
              <stop offset=".38" stopColor="#c89f4c" />
              <stop offset=".58" stopColor="#d8b567" />
              <stop offset="1" stopColor="#94692a" />
            </linearGradient>
            <linearGradient id="brass-round" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#8c6428" />
              <stop offset=".3" stopColor="#edd692" />
              <stop offset="1" stopColor="#7a5520" />
            </linearGradient>
          </defs>
          <path className="lock-plate" d="M18 6h70q8 0 8 8v84q0 8-8 8H18q-8 0-8-8V14q0-8 8-8z" />
          <path className="lock-mouth" d="M2 40h10v32H2q-2-16 0-32z" />
          <circle className="lock-dial" cx="53" cy="56" r="17" />
          <path className="lock-dial-mark" d="M53 43v26" />
        </svg>
      </div>
      <form className="unlock-words" onSubmit={(e) => void turnKey(e)}>
        <div className={`unlock-line${problem ? ' is-wrong' : ''}`}>
          <input
            ref={field}
            type={shown ? 'text' : 'password'}
            value={words}
            readOnly={busy}
            onChange={(e) => type(e.target.value)}
            placeholder="Password"
            aria-label="Password"
            aria-invalid={!!problem}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
          />
          {words ? (
            <button type="button" className="show-words" aria-label={shown ? 'Hide the password' : 'Show the password'} aria-pressed={shown} onClick={() => setShown(!shown)}>
              {shown ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
            </button>
          ) : null}
          <button className="turn-key" aria-label="Unlock" disabled={!words}>
            <ArrowRight aria-hidden="true" />
          </button>
        </div>
        <p role="alert">{problem}</p>
        {/* Offered once it is needed. */}
        {missed ? (
          <button type="button" className="forgot" onClick={onForgot} disabled={busy}>
            Forgot your password?
          </button>
        ) : null}
      </form>
    </dialog>
  )
}
