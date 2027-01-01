import type { KeyboardEvent, PointerEvent } from 'react'
import { Nameplate, type Owner } from './Nameplate'
import { Gutter } from './Page'

export interface OwnerActions {
  onChange: (change: Partial<Pick<Owner, 'name' | 'title'>>) => void
  /** Closes the book, so the cover can be seen. */
  onDone: () => void
}

// Dragging inside a field selects its words; it must not turn the page.
const keep = (e: PointerEvent) => e.stopPropagation()

/** The page where the words on the cover are written. The label beside it shows them as they will look. */
export function NamePage({ index, left, owner, actions }: { index: number; left: number; owner: Owner; actions?: OwnerActions }) {
  if (index % 2 === 0)
    return (
      <section className="page left" style={{ left }} aria-label="The label on the cover">
        <Gutter side="left" />
        <div className="naming">
          <Nameplate owner={owner} />
        </div>
      </section>
    )
  const field = (key: 'name' | 'title', label: string, placeholder: string) => (
    <label>
      {label}
      <input
        className={`hand-${owner.hand}`}
        value={owner[key]}
        readOnly={!actions}
        onChange={(e) => actions?.onChange({ [key]: e.target.value })}
        onKeyDown={(e: KeyboardEvent) => e.key === 'Enter' && !e.nativeEvent.isComposing && actions?.onDone()}
        onPointerDown={keep}
        placeholder={placeholder}
        maxLength={30}
        dir="auto"
        autoComplete="off"
        spellCheck={false}
      />
    </label>
  )
  return (
    <section className="page right" style={{ left }} aria-label="The name on the cover">
      <Gutter side="right" />
      <div className="naming">
        {/* With one page showing, the label shares it. */}
        <div className="only-single">
          <Nameplate owner={owner} />
        </div>
        {field('name', 'Your name', 'Whose diary is it?')}
        {field('title', 'What the diary is called, if you like', 'This diary belongs to')}
        <button className="main" onClick={actions?.onDone}>
          See it on the cover
        </button>
      </div>
    </section>
  )
}
