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

/** The paper label on the cover. Until there is a name, `onName` offers to write one. */
export function Nameplate({ owner: { name, title, hand, years }, onName }: { owner: Owner; onName?: () => void }) {
  return (
    <div className="nameplate">
      <span className={title ? 'its-title' : undefined} dir="auto">
        {title || 'This diary belongs to'}
      </span>
      {/* Long names are written smaller, so they stay on the label. Measured with the widest handwriting. */}
      <span className={`its-owner hand-${hand}`} style={{ fontSize: `calc(var(--hand) * ${Math.min(1.8, 24 / name.length)})` }} dir="auto">
        {name || (onName ? <button onClick={onName}>Write your name</button> : null)}
      </span>
      <span>{years}</span>
    </div>
  )
}
