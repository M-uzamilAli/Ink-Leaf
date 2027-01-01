/** Page picked up, page turned, page put back, cover set down. */
export type Sound = 'lift' | 'turn' | 'drop' | 'close'

const TAU = 2 * Math.PI

/** Makes the loudest moment exactly 1, so each sound can be set to a known volume. */
function level(samples: Float32Array) {
  const loudest = samples.reduce((m, x) => Math.max(m, Math.abs(x)), 0) || 1
  return samples.map((x) => x / loudest)
}

/**
 * Paper moving: a breath of air with many tiny crackles in it.
 * `peak` is where it is loudest, from 0 (the start) to 1 (the end).
 */
export function paper(rate: number, seconds: number, peak: number, crackle = 1) {
  const out = new Float32Array(Math.ceil(rate * seconds))
  const soften = 1 - Math.exp((-TAU * 4200) / rate)
  const thin = 1 - Math.exp((-TAU * 900) / rate)
  const fade = Math.exp(-1 / (rate * 0.004))
  let snap = 0
  let smooth = 0
  let softer = 0
  let low = 0
  for (let i = 0; i < out.length; i++) {
    const t = i / out.length
    const swell = t < peak ? Math.sin((Math.PI / 2) * (t / peak)) ** 2 : Math.cos((Math.PI / 2) * ((t - peak) / (1 - peak))) ** 2
    if (Math.random() < (260 * swell) / rate) snap = Math.max(snap, Math.random() ** 2)
    snap *= fade
    const noise = (Math.random() * 2 - 1) * (0.35 + 1.4 * crackle * snap)
    smooth += (noise - smooth) * soften
    // Softened twice, or it hisses like air instead of rustling.
    softer += (smooth - softer) * soften
    low += (softer - low) * thin
    out[i] = (softer - low) * swell
  }
  return level(out)
}

/** A cloth board coming to rest on paper: a short, low pat. */
export function pat(rate: number) {
  const out = new Float32Array(Math.ceil(rate * 0.3))
  const soften = 1 - Math.exp((-TAU * 420) / rate)
  let turn = 0
  let smooth = 0
  for (let i = 0; i < out.length; i++) {
    const t = i / rate
    turn += (TAU * (85 + 75 * Math.exp(-t / 0.03))) / rate
    smooth += (Math.random() * 2 - 1 - smooth) * soften
    const begin = Math.min(1, t / 0.004)
    const end = Math.min(1, (0.3 - t) / 0.05)
    out[i] = begin * end * (0.7 * Math.sin(turn) * Math.exp(-t / 0.055) + 2.2 * smooth * Math.exp(-t / 0.035))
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
  if (sound === 'lift') return [{ samples: paper(rate, 0.2, 0.3), volume: 0.07, after: 0 }]
  if (sound === 'drop') return [{ samples: paper(rate, Math.max(0.16, seconds), 0.7, 0.6), volume: 0.06, after: 0 }]
  if (sound === 'turn') return [{ samples: paper(rate, seconds + 0.08, 0.55), volume: 0.14, after: 0 }]
  // The cover slows down before it lands, a little ahead of the very end.
  const land = seconds * 0.84
  const touch = { samples: pat(rate), volume: 0.3, after: land }
  return land ? [{ samples: paper(rate, land, 0.75, 0.25), volume: 0.05, after: 0.05 }, touch] : [touch]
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
