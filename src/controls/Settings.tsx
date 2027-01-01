import { Download, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { restoreBackup, saveBackup } from '../diary/backup'
import type { CoverKey, HandKey, Haste } from '../diary/types'
import { Sheet } from './Sheet'

const COVERS: { key: CoverKey; name: string }[] = [
  { key: 'rose', name: 'Rose and olive' },
  { key: 'persimmon', name: 'Persimmon and teal' },
]
const HASTES: { key: Haste; name: string }[] = [
  { key: 'off', name: 'Off' },
  { key: 'light', name: 'Light' },
  { key: 'natural', name: 'Natural' },
  { key: 'strong', name: 'Strong' },
]

interface Props {
  cover: CoverKey
  onCover: (c: CoverKey) => void
  hand: HandKey
  haste: Haste
  onHaste: (h: Haste) => void
  sound: boolean
  onSound: (on: boolean) => void
  beforeBackup: () => Promise<boolean>
  onRestored: () => void
  onName: () => void
  onAbout: () => void
  onClose: () => void
}

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`

export function Settings({ cover, onCover, hand, haste, onHaste, sound, onSound, beforeBackup, onRestored, onName, onAbout, onClose }: Props) {
  const file = useRef<HTMLInputElement>(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  const run = async (work: () => Promise<string>, failed: string) => {
    setBusy(true)
    try {
      setMessage(await work())
    } catch {
      setMessage(failed)
    }
    setBusy(false)
  }

  return (
    <Sheet title="Settings" onClose={onClose}>
      <fieldset>
        <legend>Cover</legend>
        <div className="choices two">
          {COVERS.map((c) => (
            <label key={c.key} className="choice">
              <input type="radio" name="cover" checked={cover === c.key} onChange={() => onCover(c.key)} />
              <span className="mini-book" data-cover={c.key} aria-hidden="true" />
              {c.name}
            </label>
          ))}
        </div>
        <button className="plain" onClick={onName}>
          Change the name on the cover
        </button>
      </fieldset>
      <fieldset>
        <legend>When you type fast</legend>
        <div className="choices two">
          {HASTES.map((h) => (
            <label key={h.key} className="choice">
              <input type="radio" name="haste" checked={haste === h.key} onChange={() => onHaste(h.key)} />
              <span data-haste={h.key} aria-hidden="true">
                <span className={`haste-sample pace-2 hand-${hand}`}>in a rush</span>
              </span>
              {h.name}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>Sound</legend>
        <label className="tick">
          <input type="checkbox" checked={sound} onChange={(e) => onSound(e.target.checked)} />
          Pages, photos, erasing and closing the diary
        </label>
      </fieldset>
      <section aria-labelledby="backup">
        <h3 id="backup">Backup</h3>
        <p className="note">Your diary is kept only in this browser. Clearing browser data erases it, so save a copy now and then.</p>
        <div className="actions">
          <button
            className="main"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await beforeBackup()
                return `Backup of ${days(await saveBackup())} sent to your downloads.`
              }, 'The backup could not be made. Please try again.')
            }
          >
            <Download aria-hidden="true" /> Save a backup
          </button>
          <button className="plain" disabled={busy} onClick={() => file.current?.click()}>
            <Upload aria-hidden="true" /> Restore a backup
          </button>
          <input
            ref={file}
            type="file"
            accept="application/json,.json"
            hidden
            aria-label="Choose a backup file"
            onChange={(e) => {
              const chosen = e.target.files?.[0]
              e.target.value = ''
              if (!chosen) return
              void run(async () => {
                await beforeBackup()
                const { restored, kept } = await restoreBackup(chosen)
                onRestored()
                return `Restored ${days(restored)}.${kept ? ` Kept ${days(kept)} that were already up to date here.` : ''}`
              }, 'That file is not an Ink-Leaf backup, or it is damaged. Nothing you had written was removed.')
            }}
          />
        </div>
        <p className="result" role="status">
          {message}
        </p>
      </section>
      <button className="plain about" onClick={onAbout}>
        About and credits
      </button>
    </Sheet>
  )
}
