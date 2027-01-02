/** A finished recording. */
export interface Recorded {
  blob: Blob
  seconds: number
  wave: number[]
}

export interface Recording {
  /** How loud it was, ten times a second so far, each from 0 to 1. */
  levels: number[]
  seconds: () => number
  /** Resolves once it has stopped, whether you stopped it or the microphone went away. Null when it was thrown away. */
  done: Promise<Recorded | null>
  stop: () => void
  /** Stops without keeping anything. */
  drop: () => void
}

/** Speech is clear at this, and ten minutes take about 2.5 MB. */
const BITS = 32_000
/** It stops by itself after this, and is kept. */
export const LONGEST_S = 30 * 60
/** Lines in the picture of a recording. */
export const LINES = 36

/** The loudness of a whole recording in a few lines. The loudest one is full height, so a soft voice shows as well. */
export function waveOf(levels: number[], lines = LINES) {
  const peaks = Array.from({ length: lines }, (_, i) => {
    const from = Math.floor((i * levels.length) / lines)
    return Math.max(0, ...levels.slice(from, Math.max(from + 1, Math.floor(((i + 1) * levels.length) / lines))))
  })
  const top = Math.max(...peaks)
  // Near silence stays flat instead of being blown up.
  return peaks.map((p) => Math.round(9 * Math.sqrt(p / Math.max(top, 0.02))))
}

/** 75 is 1:15. */
export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

export const canRecord = () => typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia

/** Asks for the microphone and starts. Throws when there is none, or it may not be used. */
export async function record(): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
  const letGo = () => stream.getTracks().forEach((t) => t.stop())
  try {
    const mimeType = ['audio/webm;codecs=opus', 'audio/mp4'].find((t) => MediaRecorder.isTypeSupported(t))
    const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: BITS })
    const parts: Blob[] = []
    recorder.addEventListener('dataavailable', (e) => void parts.push(e.data))

    const ear = new AudioContext()
    void ear.resume()
    const meter = ear.createAnalyser()
    ear.createMediaStreamSource(stream).connect(meter)
    const samples = new Float32Array(meter.fftSize)
    const levels: number[] = []

    let kept = true
    const started = performance.now()
    let ended = 0
    const seconds = () => ((ended || performance.now()) - started) / 1000
    const stop = () => {
      if (recorder.state === 'inactive') return
      ended = performance.now()
      recorder.stop()
    }
    const timer = setInterval(() => {
      meter.getFloatTimeDomainData(samples)
      levels.push(Math.min(1, Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length) * 4))
      if (seconds() >= LONGEST_S) stop()
    }, 100)
    const done = new Promise<Recorded | null>((resolve) =>
      recorder.addEventListener('stop', () => {
        ended ||= performance.now()
        clearInterval(timer)
        letGo()
        void ear.close()
        const blob = new Blob(parts, { type: recorder.mimeType.split(';')[0] })
        resolve(kept && blob.size ? { blob, seconds: seconds(), wave: waveOf(levels) } : null)
      }),
    )
    recorder.start()
    return {
      levels,
      seconds,
      done,
      stop,
      drop: () => {
        kept = false
        stop()
      },
    }
  } catch (e) {
    letGo()
    throw e
  }
}
