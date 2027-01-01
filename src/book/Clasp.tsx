import { Eye, EyeOff } from 'lucide-react'
import { useEffect, useImperativeHandle, useRef, useState, type FormEvent, type Ref } from 'react'
import type { Sound } from './sound'
import { calm } from './useTurn'

/** The key slides in, turns, and lets the strap go. */
const IN_MS = 420
const TURN_MS = 480
const FREE_MS = 400
const STUCK_MS = 460
const wait = (ms: number) => new Promise((done) => setTimeout(done, calm() ? 0 : ms))

/** At rest beside the lock, pushed in, not fitting, turning, and the strap hanging free. */
type Phase = 'rest' | 'in' | 'stuck' | 'turn' | 'free'

export interface ClaspHandle {
  /** Turns the key without a password, after the diary was opened another way. */
  open: () => Promise<void>
  focus: () => void
}

export interface ClaspProps {
  /** Tries the password. False when it does not fit. */
  onTry: (password: string) => Promise<boolean>
  /** The strap is off, and the cover can open. */
  onFree: () => void
  onForgot: () => void
  onSound: (sound: Sound) => void
  /** The strap closes over the cover as it appears. */
  snaps: boolean
  /** Hangs open, with no key in it, while the cover falls shut. */
  hanging: boolean
  handle: Ref<ClaspHandle>
}

/** Room for this many teeth. After that, typing files the same ones again. */
const TEETH = 12
/** Made up, so the key shows that you are typing and never what. */
const tooth = () => 7 + Math.round(Math.random() * 13)

/** The strap and brass lock on a locked diary, and the key that opens it. */
export function Clasp({ onTry, onFree, onForgot, onSound, snaps, hanging, handle }: ClaspProps) {
  const [phase, setPhase] = useState<Phase>(snaps || hanging ? 'free' : 'rest')
  const [words, setWords] = useState('')
  const [teeth, setTeeth] = useState<number[]>([])
  const [shown, setShown] = useState(false)
  const [problem, setProblem] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const busy = phase !== 'rest'

  useEffect(() => {
    if (!snaps) return
    // One frame with the strap off, so it can be seen closing.
    const t = setTimeout(() => {
      setPhase('rest')
      onSound('snap')
    }, 60)
    return () => clearTimeout(t)
  }, [onSound, snaps])

  useEffect(() => {
    // On touch screens this would bring up the keyboard unasked.
    if (!hanging && matchMedia('(pointer: fine)').matches) field.current?.focus({ preventScroll: true })
  }, [hanging])

  const release = async () => {
    setPhase('turn')
    onSound('unlock')
    await wait(TURN_MS)
    setPhase('free')
    await wait(FREE_MS)
    onFree()
  }

  useImperativeHandle(handle, () => ({
    open: async () => {
      setPhase('in')
      onSound('key')
      await wait(IN_MS)
      await release()
    },
    focus: () => field.current?.focus({ preventScroll: true }),
  }))

  const turnKey = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    if (!words) {
      setProblem('Type your password first')
      return field.current?.focus()
    }
    setProblem('')
    setPhase('in')
    onSound('key')
    let fits = false
    let why = 'This key does not fit'
    try {
      // Working out the key takes about as long as it takes to slide in.
      ;[fits] = await Promise.all([onTry(words), wait(IN_MS)])
    } catch {
      why = 'Please try once more'
    }
    if (fits) return release()
    setPhase('stuck')
    onSound('stuck')
    await wait(STUCK_MS)
    setPhase('rest')
    setProblem(why)
    field.current?.focus({ preventScroll: true })
    field.current?.select()
  }

  const type = (next: string) => {
    setProblem('')
    setWords(next)
    setTeeth((old) => {
      const now = [...old]
      if (next.length > words.length) {
        for (let i = words.length; i < next.length; i++) now[i % TEETH] = tooth()
        return now
      }
      return now.slice(0, next.length)
    })
  }

  return (
    <form className={`clasp is-${phase}`} onSubmit={(e) => void turnKey(e)} aria-label="Unlock the diary">
      <svg className="strap" viewBox="0 0 92 64" aria-hidden="true">
        <path className="strap-tongue" d="M0 22h22v20H0q-4-10 0-20z" />
        <path className="strap-band" d="M18 5h74v54H18q-7 0-7-7V12q0-7 7-7z" />
        <path className="strap-seam" d="M92 12H24q-5 0-5 5v30q0 5 5 5h68" />
      </svg>
      {hanging ? null : (
        <>
          <div className="key-ring">
            <svg className="key" viewBox="0 0 220 64" aria-hidden="true">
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
          <div className="key-tag">
            <label htmlFor="password">Password</label>
            <span className="key-problem" role="alert">
              {problem}
            </span>
            <div className="key-words">
              <input
                id="password"
                ref={field}
                type={shown ? 'text' : 'password'}
                value={words}
                readOnly={busy}
                onChange={(e) => type(e.target.value)}
                aria-invalid={!!problem}
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="go"
              />
              <button type="button" aria-label={shown ? 'Hide the password' : 'Show the password'} aria-pressed={shown} onClick={() => setShown(!shown)}>
                {shown ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
              </button>
              <button className="key-go">Unlock</button>
            </div>
          </div>
          <svg className="key-thread" viewBox="0 0 472 250" aria-hidden="true">
            <path className="thread-a" />
            <path className="thread-b" />
          </svg>
        </>
      )}
      <svg className="lock-case" viewBox="0 0 100 112" aria-hidden="true">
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
        <path className="lock-line" d="M24 15h58q5 0 5 5v72q0 5-5 5H24q-5 0-5-5V20q0-5 5-5z" />
        {[[28, 24], [78, 24], [28, 88], [78, 88]].map(([x, y]) => (
          <g key={`${x} ${y}`} className="lock-pin">
            <circle cx={x} cy={y} r="4" />
            <path d={`M${x - 2.4} ${y - 2}l4.8 4`} />
          </g>
        ))}
        <circle className="lock-dial" cx="53" cy="56" r="17" />
        <path className="lock-dial-mark" d="M53 43v26" />
      </svg>
      {hanging ? null : (
        <button type="button" className="forgot" onClick={onForgot} disabled={busy}>
          Forgot your password?
        </button>
      )}
    </form>
  )
}
