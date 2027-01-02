import type { HandKey } from '../diary/types'
import { Gutter } from './Page'

const HANDS: { name: string; hand: HandKey; by: string }[] = [
  { name: 'Shadows Into Light', hand: 'neat', by: 'Kimberly Geswein' },
  { name: 'La Belle Aurore', hand: 'flowing', by: 'Kimberly Geswein' },
  { name: 'Reenie Beanie', hand: 'quick', by: 'James Grieshaber' },
  { name: 'Homemade Apple', hand: 'looped', by: 'Font Diner' },
]
const PARTS = [
  { name: 'Averia Serif Libre', by: 'Dan Sayers' },
  { name: 'Ink strokes, perfect-freehand', by: 'Steve Ruiz' },
  { name: 'Signs on the tools', by: 'Lucide' },
]

const App = () => (
  <div className="end-app">
    <svg viewBox="200 160 160 190" aria-hidden="true">
      <path d="M214 338C240 290 280 232 330 182M236 302c-22-38-8-78 20-102 20 34 12 74-20 102zM262 264c40-4 74 10 88 44-38 14-72-4-88-44z" />
    </svg>
    <h2>Ink-Leaf</h2>
    <p>A diary to write, draw and keep photos in.</p>
    <p>Made by Muzamil Ali</p>
  </div>
)

const Thanks = () => (
  <>
    <h3>Made with thanks to</h3>
    <dl>
      {HANDS.map(({ name, hand, by }) => (
        <div key={name}>
          <dt className={`hand-${hand}`}>{name}</dt>
          <dd>{by}</dd>
        </div>
      ))}
      {PARTS.map(({ name, by }) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{by}</dd>
        </div>
      ))}
    </dl>
  </>
)

/** The same words on a slip of paper, for a diary that is locked. */
export const Credits = () => (
  <div className="end is-slip">
    <App />
    <Thanks />
  </div>
)

/** The very last pages of the book: what this diary is, and who made the things in it. */
export function EndPage({ index, left }: { index: number; left: number }) {
  const side = index % 2 ? 'right' : 'left'
  return (
    <section className={`page ${side}`} style={{ left }} aria-label={side === 'left' ? 'About Ink-Leaf' : 'Credits'}>
      <Gutter side={side} />
      <div className="end">
        {side === 'left' ? (
          <App />
        ) : (
          <>
            {/* With one page showing, both halves share it. */}
            <div className="only-single">
              <App />
            </div>
            <Thanks />
          </>
        )}
      </div>
    </section>
  )
}
