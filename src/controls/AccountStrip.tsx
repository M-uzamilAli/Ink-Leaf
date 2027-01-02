/** A strip at the foot of the desk, for what should not wait until you look in the settings. Writing simply goes on. */
export function AccountStrip({ about, onYes, onLater }: { about: 'keep' | 'came' | 'out'; onYes: () => void; onLater: () => void }) {
  const [words, yes] = {
    keep: ['This diary is only in this browser. Add your email so you never lose it.', 'Add my email'],
    came: ['You came in with a code. Change your password now?', 'Change it'],
    out: ['You are logged out, so new writing stays only in this browser.', 'Log in'],
  }[about]
  return (
    <div className="strip" role="status">
      <p>{words}</p>
      <div>
        <button className="main" onClick={onYes}>
          {yes}
        </button>
        <button className="plain" onClick={onLater}>
          Not now
        </button>
      </div>
    </div>
  )
}
