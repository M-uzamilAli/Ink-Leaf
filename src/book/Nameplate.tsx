import type { HandKey } from '../diary/types'

/** What is written on the cover. */
export interface Owner {
  name: string
  /** What the diary is called. Empty for the usual words. */
  title: string
  /** Written with the pen you use inside. */
  hand: HandKey
  years: string
}

export interface Signing {
  onChange: (name: string) => void
  onDone: () => void
}

/** The paper label on the cover. With `signing`, the name is written straight onto it. */
export function Nameplate({ owner: { name, title, hand, years }, signing }: { owner: Owner; signing?: Signing }) {
  return (
    <div className="nameplate">
      <span className={title ? 'its-title' : undefined} dir="auto">
        {title || 'This diary belongs to'}
      </span>
      {/* Long names are written smaller, so they stay on the label. Measured with the widest handwriting. */}
      <span className={`its-owner hand-${hand}`} style={{ fontSize: `calc(var(--hand) * ${Math.min(1.8, 24 / name.length)})` }} dir="auto">
        {signing ? (
          <input
            value={name}
            onChange={(e) => signing.onChange(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && signing.onDone()}
            placeholder="Write your name"
            aria-label="Your name"
            maxLength={30}
            dir="auto"
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="go"
            // On touch screens this would throw the on-screen keyboard over the book.
            autoFocus={matchMedia('(pointer: fine)').matches}
          />
        ) : (
          name
        )}
      </span>
      <span>{years}</span>
    </div>
  )
}
