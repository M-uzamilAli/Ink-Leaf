import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { boxAgain, boxFor, MIN_PASSWORD, openWith, WrongKey, type Keys, type Lock, type Opener } from '../diary/lock'
import { changeLock, eraseDiary, unlockDiary } from '../diary/store'
import { Sheet } from './Sheet'

/** For a diary that was locked before there were accounts: changing the password, taking the lock off, and getting in with the code on paper. */
export type LockTask = 'password' | 'off' | 'forgot'

interface Props {
  task: LockTask
  /** The lock that is on now, if any. */
  lock: Lock | null
  /** Saves what is still being written. */
  before: () => Promise<boolean>
  /** The lock was changed or taken off. */
  onLock: (lock: Lock | null) => void
  /** The code fitted, and a new password was chosen. */
  onRecovered: (lock: Lock, keys: Keys) => void
  onErased: () => void
  onClose: () => void
}

const TITLES: Record<LockTask, string> = {
  password: 'Change the password',
  off: 'Turn off the lock',
  forgot: 'Forgot your password',
}
type Step = 'ask' | 'choose' | 'busy' | 'done' | 'erase'

interface FieldProps {
  label: string
  problem?: string
  secret?: boolean
  value: string
  onChange: (v: string) => void
  autoFocus?: boolean
  hint?: ReactNode
  type?: 'email'
  /** What a password manager may fill in. */
  fill?: string
}
export function Field({ label, problem, secret, value, onChange, autoFocus, hint, type, fill = 'off' }: FieldProps) {
  return (
    <label>
      {label}
      {hint}
      <input
        type={secret ? 'password' : (type ?? 'text')}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={!!problem}
        autoFocus={autoFocus}
        autoComplete={fill}
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
      />
      <span className="problem" role="alert">
        {problem}
      </span>
    </label>
  )
}

export function LockSheet({ task, lock, before, onLock, onRecovered, onErased, onClose }: Props) {
  const [step, setStep] = useState<Step>('ask')
  const [now, setNow] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [shown, setShown] = useState(false)
  const [proof, setProof] = useState('')
  const [problem, setProblem] = useState<{ at: string; text: string } | null>(null)
  const [done, setDone] = useState<[number, number] | null>(null)
  const working = useRef(false)

  const wrong = (at: string) => (problem?.at === at ? problem.text : undefined)
  const typed = (set: (v: string) => void) => (v: string) => {
    setProblem(null)
    set(v)
  }
  const by: Opener = task === 'forgot' ? { code: now } : { password: now }

  /** Runs one slow step at a time, and stays on this slip if it fails. */
  const run = (from: Step, work: () => Promise<Step | void>, failed: string) => async (e: FormEvent) => {
    e.preventDefault()
    if (working.current) return
    working.current = true
    try {
      const to = await work()
      if (to) setStep(to)
    } catch (e) {
      setStep(from)
      setProblem(
        e instanceof WrongKey
          ? { at: 'now', text: task === 'forgot' ? 'This code does not fit. Check each letter against your paper.' : 'That is not the password.' }
          : { at: 'all', text: failed },
      )
    } finally {
      working.current = false
      setDone(null)
    }
  }

  const ask = run(
    'ask',
    async () => {
      if (!now) return setProblem({ at: 'now', text: task === 'forgot' ? 'Type your code first.' : 'Type your password first.' })
      await openWith(lock!, by)
      if (task === 'password' || task === 'forgot') return 'choose'
      setStep('busy')
      if (!(await before())) throw new Error('Not saved')
      await unlockDiary((n, all) => setDone([n, all]))
      onLock(null)
      return 'done'
    },
    'The lock could not be taken off. Nothing has changed, and your diary is still locked.',
  )

  const choose = run(
    'choose',
    async () => {
      if ([...next].length < MIN_PASSWORD) return setProblem({ at: 'next', text: `Use at least ${MIN_PASSWORD} letters or numbers.` })
      if (next !== again) return setProblem({ at: 'again', text: 'The two are not the same.' })
      setStep('busy')
      const changed = { ...lock!, password: await boxAgain(boxFor(lock!, by), by, { password: next }) }
      const keys = await openWith(changed, { password: next })
      await changeLock(lock!, changed)
      if (task === 'forgot') return onRecovered(changed, keys)
      onLock(changed)
      return 'done'
    },
    'The password could not be changed. The old one still works.',
  )

  const erase = run(
    'erase',
    async () => {
      if (proof.trim().toLowerCase() !== 'erase') return setProblem({ at: 'proof', text: 'Type the word erase to go on.' })
      await eraseDiary()
      onErased()
    },
    'The diary could not be erased. Nothing was removed.',
  )

  const general = (
    <p className="problem" role="alert">
      {wrong('all')}
    </p>
  )
  const show = (
    <label className="tick">
      <input type="checkbox" checked={shown} onChange={(e) => setShown(e.target.checked)} />
      Show what I type
    </label>
  )

  return (
    <Sheet title={step === 'erase' ? 'Start a new diary' : TITLES[task]} onClose={onClose} held={step === 'busy'}>
      {step === 'ask' ? (
        <form className="slip" onSubmit={(e) => void ask(e)}>
          {task === 'forgot' ? <p>Type the recovery code you wrote on paper when you locked this diary. Then you can choose a new password.</p> : null}
          {task === 'off' ? <p>Anyone using this browser will be able to read your diary again.</p> : null}
          <Field
            key="now"
            label={task === 'forgot' ? 'Recovery code' : task === 'password' ? 'The password you have now' : 'Password'}
            secret={task !== 'forgot' && !shown}
            value={now}
            onChange={typed(setNow)}
            problem={wrong('now')}
            autoFocus
          />
          {task === 'forgot' ? null : show}
          {general}
          <div className="actions">
            <button className="main">{task === 'off' ? 'Turn off the lock' : 'Next'}</button>
            {task === 'forgot' ? (
              <button
                type="button"
                className="plain"
                onClick={() => {
                  setProblem(null)
                  setStep('erase')
                }}
              >
                I lost the code too
              </button>
            ) : null}
          </div>
        </form>
      ) : step === 'choose' ? (
        <form className="slip" onSubmit={(e) => void choose(e)}>
          <Field
            key="next"
            label="New password"
            hint={<span className="note">Three or four words together are easy to remember and hard to guess.</span>}
            secret={!shown}
            value={next}
            onChange={typed(setNext)}
            problem={wrong('next')}
            autoFocus
          />
          <Field key="again" label="The same again" secret={!shown} value={again} onChange={typed(setAgain)} problem={wrong('again')} />
          {show}
          {general}
          <div className="actions">
            <button className="main">Save the new password</button>
          </div>
        </form>
      ) : step === 'busy' ? (
        <div className="slip" role="status">
          <p>{task === 'off' ? 'Taking the lock off. Keep this window open.' : 'One moment.'}</p>
          <progress value={done?.[0]} max={done?.[1]} />
        </div>
      ) : step === 'erase' ? (
        <form className="slip" onSubmit={(e) => void erase(e)}>
          <p>Without the password or the code, this diary can never be opened. You can erase it and start again.</p>
          <p>Every page, drawing and photo in it will be gone for good.</p>
          <Field key="erase" label="Type erase to go on" value={proof} onChange={typed(setProof)} problem={wrong('proof')} autoFocus />
          {general}
          <div className="actions">
            <button className="main danger">Erase this diary</button>
            <button type="button" className="plain" onClick={onClose}>
              Keep it
            </button>
          </div>
        </form>
      ) : (
        <div className="slip">
          <p>{task === 'off' ? 'The lock is off.' : 'The new password works from now on.'}</p>
          <div className="actions">
            <button className="main" onClick={onClose} autoFocus>
              Done
            </button>
          </div>
        </div>
      )}
    </Sheet>
  )
}
