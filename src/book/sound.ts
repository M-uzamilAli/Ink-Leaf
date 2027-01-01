/** Page picked up, page turned, page put back, cover set down, photo laid on the page. */
export type Sound = 'lift' | 'turn' | 'drop' | 'close' | 'photo'

const TAU = 2 * Math.PI

/** Makes the loudest moment exactly 1, so each sound can be set to a known volume. */
function level(samples: Float32Array) {
  const loudest = samples.reduce((m, x) => Math.max(m, Math.abs(x)), 0) || 1
  return samples.map((x) => x / loudest)
}

/**
 * Soft paper moving: mostly a low breath of air, with a few rounded rustles in it.
 * `peak` is where it is loudest, from 0 (the start) to 1 (the end).
 */
export function paper(rate: number, seconds: number, peak: number, rustle = 1) {
  const out = new Float32Array(Math.ceil(rate * seconds))
  const pole = (hz: number) => 1 - Math.exp((-TAU * hz) / rate)
  // Keeping the high, sharp part of the noise out is what makes it gentle.
  const soften = pole(1300)
  const thin = pole(180)
  const round = pole(45)
  const fade = Math.exp(-1 / (rate * 0.018))
  let snap = 0
  let fold = 0
  let a = 0
  let b = 0
  let c = 0
  let low = 0
  for (let i = 0; i < out.length; i++) {
    const t = i / out.length
    const swell = t < peak ? Math.sin((Math.PI / 2) * (t / peak)) ** 2 : Math.cos((Math.PI / 2) * ((t - peak) / (1 - peak))) ** 2
    if (Math.random() < 45 / rate) snap = Math.max(snap, Math.random())
    snap *= fade
    // Each rustle swells up instead of snapping.
    fold += (snap - fold) * round
    a += ((Math.random() * 2 - 1) * (0.6 + 0.9 * rustle * fold) - a) * soften
    b += (a - b) * soften
    c += (b - c) * soften
    low += (c - low) * thin
    out[i] = (c - low) * swell
  }
  return level(out)
}

/** Something light coming to rest on paper: a short, rounded pat. `pitch` is lower for heavier things. */
export function pat(rate: number, seconds: number, pitch: number) {
  const out = new Float32Array(Math.ceil(rate * seconds))
  const soften = 1 - Math.exp((-TAU * pitch * 2) / rate)
  let turn = 0
  let a = 0
  let b = 0
  for (let i = 0; i < out.length; i++) {
    const t = i / rate
    turn += (TAU * pitch * (1 + 0.35 * Math.exp(-t / 0.04))) / rate
    a += (Math.random() * 2 - 1 - a) * soften
    b += (a - b) * soften
    const begin = Math.sin((Math.PI / 2) * Math.min(1, t / 0.014)) ** 2
    const end = Math.min(1, (seconds - t) / 0.05)
    out[i] = begin * end * Math.exp(-t / (seconds * 0.2)) * (0.7 * Math.sin(turn) + 1.6 * b)
  }
  return level(out)
}

interface Part {
  samples: Float32Array
  volume: number
  after: number
}

/** `seconds` is how long the movement on screen takes, so what is heard ends with what is seen. */
export function partsOf(sound: Sound, rate: number, seconds: number): Part[] {
  if (sound === 'lift') return [{ samples: paper(rate, 0.26, 0.45, 0.5), volume: 0.022, after: 0 }]
  if (sound === 'drop') return [{ samples: paper(rate, Math.max(0.24, seconds), 0.6, 0.5), volume: 0.022, after: 0 }]
  if (sound === 'turn') return [{ samples: paper(rate, seconds + 0.12, 0.5), volume: 0.06, after: 0 }]
  if (sound === 'photo')
    return [
      { samples: paper(rate, 0.2, 0.4, 0.5), volume: 0.016, after: 0 },
      { samples: pat(rate, 0.2, 170), volume: 0.06, after: 0.05 },
    ]
  // The cover slows down before it lands, a little ahead of the very end.
  const land = seconds * 0.84
  const touch = { samples: pat(rate, 0.36, 95), volume: 0.13, after: land }
  return land ? [{ samples: paper(rate, land, 0.7, 0.3), volume: 0.02, after: 0.05 }, touch] : [touch]
}

const QUIET_MS = 4000
let speaker: AudioContext | null = null
let rest = 0

export function playSound(sound: Sound, seconds = 0) {
  // Browsers stay silent until the first press. Without this, a sound could wait and surprise someone later.
  if (navigator.userActivation?.hasBeenActive === false) return
  try {
    const out = (speaker ??= new AudioContext())
    if (out.state !== 'running') void out.resume().catch(() => undefined)
    for (const { samples, volume, after } of partsOf(sound, out.sampleRate, seconds)) {
      const buffer = out.createBuffer(1, samples.length, out.sampleRate)
      buffer.getChannelData(0).set(samples)
      const source = new AudioBufferSourceNode(out, { buffer })
      source.connect(new GainNode(out, { gain: volume })).connect(out.destination)
      source.start(out.currentTime + after)
    }
    // Lets go of the speakers between sounds, so an open diary does not use up the battery.
    clearTimeout(rest)
    rest = window.setTimeout(() => void out.suspend().catch(() => undefined), QUIET_MS + seconds * 1000)
  } catch {
    // A diary without sound still works.
  }
}
