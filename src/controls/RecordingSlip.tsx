import { RotateCcw, Square } from 'lucide-react'
import { useEffect, useState } from 'react'
import { clock, type Recording } from '../book/recorder'

/** How many of the last moments are shown. */
const SHOWN = 26

/** Lies at the foot of the book while your voice is being recorded, on whichever page you are. */
export function RecordingSlip({ recording, onStop }: { recording: Recording; onStop: () => void }) {
  const [, look] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => look((n) => n + 1), 100)
    return () => clearInterval(timer)
  }, [])
  const levels = recording.levels.slice(-SHOWN)
  const loud = levels.at(-1) ?? 0
  return (
    <div className="recording" role="group" aria-label="Recording your voice" onMouseDown={(e) => e.preventDefault()}>
      <span className="recording-dot" style={{ scale: String(1 + Math.sqrt(loud) * 0.9) }} />
      <svg viewBox={`0 0 ${SHOWN * 4} 24`} aria-hidden="true">
        {levels.map((v, i) => {
          const h = Math.sqrt(v) * 10 + 0.6
          return <path key={i} d={`M${(SHOWN - levels.length + i) * 4 + 2} ${12 - h}V${12 + h}`} />
        })}
      </svg>
      <span className="recording-time">{clock(recording.seconds())}</span>
      <button aria-label="Stop, and keep the recording" title="Stop, and keep the recording" onClick={onStop}>
        <Square aria-hidden="true" />
      </button>
    </div>
  )
}

/** Shown when a recording could not be stored, so what was said is not lost. */
export const UnsavedSlip = ({ seconds, onAgain }: { seconds: number; onAgain: () => void }) => (
  <div className="recording is-unsaved" role="alert">
    <span>Your recording ({clock(seconds)}) is not saved yet.</span>
    <button aria-label="Try again" title="Try again" onClick={onAgain}>
      <RotateCcw aria-hidden="true" />
    </button>
  </div>
)
