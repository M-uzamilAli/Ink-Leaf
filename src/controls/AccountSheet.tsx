import { useRef, useState, type FormEvent } from 'react'
import { cameByCode, join, logIn, logOut, sendCode, setPassword, useCode } from '../account/account'
import { NoServer, Refused, type Account } from '../account/server'
import { MIN_PASSWORD, WrongKey, type Lock, type Opener } from '../diary/lock'
import { Field } from './LockSheet'
import { Sheet } from './Sheet'

/** Adding an email, opening a diary that is already in an account, getting in with a code, a password, and leaving. */
export type AccountTask = 'email' | 'login' | 'code' | 'password' | 'logout'

interface Props {
  task: AccountTask
  lock: Lock | null
  /** The address a code was just sent to, or the one of this diary. */
  address?: string
  /** There is writing here that will go along. */
  written: boolean
  /** Saves what is still being written. */
  before: () => Promise<boolean>
  /** This browser and the account now hold the same diary. */
  onJoined: (lock: Lock) => Promise<void>
  onLock: (lock: Lock) => void
  onLeft: () => void
  onClose: () => void
}

type Step = 'email' | 'login' | 'code' | 'own' | 'busy' | 'password' | 'done' | 'logout'
const TITLES: Record<Exclude<Step, 'busy' | 'password'>, string> = {
  email: 'Add your email',
  login: 'Open your diary',
  code: 'Check your email',
  own: 'The password it has now',
  done: 'Your diary is locked',
  logout: 'Log out',
}

export function AccountSheet({ task, lock, address, written, before, onJoined, onLock, onLeft, onClose }: Props) {
  const [step, setStep] = useState<Step>(task)
  const [email, setEmail] = useState(address ?? '')
  const [code, setCode] = useState('')
  const [now, setNow] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [shown, setShown] = useState(false)
  const [problem, setProblem] = useState<{ at: string; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<[number, number] | null>(null)
  const [resent, setResent] = useState(false)
  /** The code fitted. Kept while the diary here still needs its own password. */
  const got = useRef<[Account, Opener] | null>(null)
  const working = useRef(false)

  /** This diary was locked before it had an account. */
  const own = !!lock?.password && !lock.email
  const needsOld = !!lock?.password && !cameByCode()
  const wrong = (at: string) => (problem?.at === at ? problem.text : undefined)
  const typed = (set: (v: string) => void) => (v: string) => {
    setProblem(null)
    set(v)
  }
  const go = (to: Step) => {
    setProblem(null)
    setNow('')
    setStep(to)
  }

  const run = (from: Step, work: () => Promise<unknown>, refused: { at: string; text?: string } = { at: 'all' }) => async (e?: FormEvent) => {
    e?.preventDefault()
    if (working.current) return
    working.current = true
    setBusy(true)
    setProblem(null)
    try {
      await work()
    } catch (e) {
      setStep(from)
      setProblem(
        e instanceof WrongKey
          ? { at: 'now', text: 'That is not the password.' }
          : e instanceof NoServer
            ? { at: 'all', text: 'The server does not answer. Check your internet, and try again.' }
            : e instanceof Refused
              ? { at: refused.at, text: (e.status === 401 && refused.text) || e.message }
              : { at: 'all', text: 'That did not work. Your diary is just as it was. Please try again.' },
      )
    } finally {
      working.current = false
      setBusy(false)
      setDone(null)
    }
  }

  const enter = async (account: Account, by: Opener, mine?: string) => {
    setStep('busy')
    if (!(await before())) throw new Error('Not saved')
    const joined = await join(account, by, mine, (n, all) => setDone([n, all]))
    await onJoined(joined)
    // Asked once, right after the first code. Later it is up to you.
    if (task === 'email' && !joined.password) go('password')
    else if (task === 'email' && mine !== undefined && !cameByCode()) go('done')
    else onClose()
  }

  const needEmail = () => {
    if (email.trim()) return false
    setProblem({ at: 'email', text: 'Type your email first.' })
    return true
  }
  const send = async () => {
    await sendCode(email)
    setCode('')
    go('code')
  }
  const askCode = run('email', async () => needEmail() || (await send()), { at: 'email' })
  const askFromLogin = run('login', async () => needEmail() || (await send()), { at: 'email' })
  const askAgain = run('code', async () => {
    await send()
    setResent(true)
  })
  const confirm = run(
    'code',
    async () => {
      if (!code.trim()) return setProblem({ at: 'code', text: 'Type the code from the letter.' })
      const account = await useCode(email, code)
      got.current = [account, { server: account.server!.key }]
      if (own) return go('own')
      await enter(...got.current)
    },
    { at: 'code' },
  )
  const logMeIn = run(
    'login',
    async () => {
      if (needEmail()) return
      if (!now) return setProblem({ at: 'now', text: 'Type your password.' })
      const account = await logIn(email, now)
      got.current = [account, { password: now }]
      if (own) return go('own')
      await enter(...got.current)
    },
    { at: 'now', text: 'The email or the password is not right.' },
  )
  const giveOwn = run('own', () => enter(...got.current!, now))

  const choose = run(
    'password',
    async () => {
      if (needsOld && !now) return setProblem({ at: 'now', text: 'Type the password you have now.' })
      if ([...next].length < MIN_PASSWORD) return setProblem({ at: 'next', text: `Use at least ${MIN_PASSWORD} letters or numbers.` })
      if (next !== again) return setProblem({ at: 'again', text: 'The two are not the same.' })
      onLock(await setPassword(next, needsOld ? now : undefined))
      go('done')
    },
    { at: 'all' },
  )
  const leave = run('logout', async () => {
    if (!(await before()) || !(await logOut())) return setProblem({ at: 'all', text: 'Some of your writing is not in your account yet, so you stay logged in. Check your internet, and try again.' })
    onLeft()
  })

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
  const emailField = <Field label="Email" type="email" fill="username" value={email} onChange={typed(setEmail)} problem={wrong('email')} autoFocus={!email} />
  const title = step === 'busy' ? 'One moment' : step === 'password' ? (lock?.password ? 'Change your password' : 'Choose a password') : TITLES[step]

  return (
    <Sheet title={title} onClose={onClose} held={busy}>
      {step === 'email' ? (
        <form className="slip" onSubmit={(e) => void askCode(e)}>
          <p>Your diary is then kept safe in your account, and opens on any device. We send you a code to make sure the address is yours.</p>
          {emailField}
          {general}
          <div className="actions">
            <button className="main" disabled={busy}>
              Send me a code
            </button>
          </div>
        </form>
      ) : step === 'login' ? (
        <form className="slip" onSubmit={(e) => void logMeIn(e)}>
          {written && !lock?.email ? <p>What is written in this browser will be added to it.</p> : null}
          {emailField}
          <Field label="Password" secret={!shown} fill="current-password" value={now} onChange={typed(setNow)} problem={wrong('now')} autoFocus={!!email} />
          {show}
          {general}
          <div className="actions">
            <button className="main" disabled={busy}>
              Open
            </button>
            <button type="button" className="plain" disabled={busy} onClick={() => void askFromLogin()}>
              Forgot? Email me a code
            </button>
          </div>
        </form>
      ) : step === 'code' ? (
        <form className="slip" onSubmit={(e) => void confirm(e)}>
          <p role="status">
            We sent {resent ? 'another' : 'a'} code to <b>{email.trim()}</b>.
          </p>
          <Field key="code" label="Code" fill="one-time-code" value={code} onChange={typed(setCode)} problem={wrong('code')} autoFocus />
          {general}
          <div className="actions">
            <button className="main" disabled={busy}>
              {task === 'email' ? 'Confirm' : 'Open'}
            </button>
            <button type="button" className="plain" disabled={busy} onClick={() => void askAgain()}>
              Send it again
            </button>
          </div>
        </form>
      ) : step === 'own' ? (
        <form className="slip" onSubmit={(e) => void giveOwn(e)}>
          <p>The diary in this browser is locked. Type its password, so it can go into your account.</p>
          <Field key="own" label="Password" secret={!shown} fill="current-password" value={now} onChange={typed(setNow)} problem={wrong('now')} autoFocus />
          {show}
          {general}
          <div className="actions">
            <button className="main" disabled={busy}>
              Next
            </button>
          </div>
        </form>
      ) : step === 'busy' ? (
        <div className="slip" role="status">
          <p>Your diary and your account are being made the same. Keep this window open.</p>
          <progress value={done?.[0]} max={done?.[1]} />
        </div>
      ) : step === 'password' ? (
        <form className="slip" onSubmit={(e) => void choose(e)}>
          {needsOld ? (
            <Field key="now" label="The password you have now" secret={!shown} fill="current-password" value={now} onChange={typed(setNow)} problem={wrong('now')} autoFocus />
          ) : null}
          <Field
            key="next"
            label={lock?.password ? 'New password' : 'Password'}
            hint={<span className="note">Three or four words together are easy to remember and hard to guess.</span>}
            secret={!shown}
            fill="new-password"
            value={next}
            onChange={typed(setNext)}
            problem={wrong('next')}
            autoFocus={!needsOld}
          />
          <Field key="again" label="The same again" secret={!shown} fill="new-password" value={again} onChange={typed(setAgain)} problem={wrong('again')} />
          {show}
          {general}
          <div className="actions">
            <button className="main" disabled={busy}>
              Save
            </button>
          </div>
        </form>
      ) : step === 'logout' ? (
        <form className="slip" onSubmit={(e) => void leave(e)}>
          <p>Your diary stays in your account, and this browser forgets it. To open it here again you log in.</p>
          {general}
          <div className="actions">
            <button className="main" disabled={busy}>
              Log out
            </button>
            <button type="button" className="plain" disabled={busy} onClick={onClose}>
              Stay
            </button>
          </div>
        </form>
      ) : (
        <div className="slip">
          <p>It asks for your password when you close it, reload the page, or leave it alone for five minutes. If you forget it, we email you a code.</p>
          <div className="actions">
            <button className="main" onClick={onClose} autoFocus>
              Back to my diary
            </button>
          </div>
        </div>
      )}
    </Sheet>
  )
}
