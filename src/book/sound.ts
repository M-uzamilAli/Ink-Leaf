/**
 * Page picked up, page turned, page put back, cover set down, photo laid on the page, eraser rubbing, something whisked away whole.
 * On the lock: the key sliding in, turning, or not fitting, and the strap snapping shut.
 */
export type Sound = 'lift' | 'turn' | 'drop' | 'close' | 'photo' | 'rub' | 'whisk' | 'key' | 'unlock' | 'stuck' | 'snap'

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

/**
 * One short rub of an eraser. Rubber grips and slips many times a second, which gives it its soft burr.
 * It swells and fades evenly, so rubs that overlap by half run together into one.
 */
export function rub(rate: number, seconds: number) {
  const out = new Float32Array(Math.ceil(rate * seconds))
  const pole = (hz: number) => 1 - Math.exp((-TAU * hz) / rate)
  const soften = pole(850 + 250 * Math.random())
  const thin = pole(260)
  const drift = pole(12)
  let grip = TAU * Math.random()
  let pace = 0
  let a = 0
  let b = 0
  let low = 0
  for (let i = 0; i < out.length; i++) {
    pace += (Math.random() * 2 - 1 - pace) * drift
    grip += (TAU * (62 + 500 * pace)) / rate
    a += (Math.random() * 2 - 1 - a) * soften
    b += (a - b) * soften
    low += (b - low) * thin
    out[i] = (b - low) * (1 + 0.45 * Math.sin(grip)) * Math.sin((Math.PI * i) / (out.length - 1)) ** 2
  }
  return level(out)
}

/** A small piece of brass touched: a few thin tones that die away at once. */
export function brass(rate: number, seconds: number, pitch: number) {
  const out = new Float32Array(Math.ceil(rate * seconds))
  for (let i = 0; i < out.length; i++) {
    const t = i / rate
    const begin = Math.sin((Math.PI / 2) * Math.min(1, t / 0.002)) ** 2
    const end = Math.min(1, (seconds - t) / (seconds * 0.3))
    // Higher tones fade first, which is what makes it sound like metal and not like a whistle.
    for (const [ratio, part] of [[1, 1], [2.76, 0.5], [5.4, 0.22]]) out[i] += begin * end * part * Math.exp((-t * (5 + 3 * ratio)) / seconds) * Math.sin(TAU * pitch * ratio * t)
  }
  return level(out)
}

/** How long one rub of the eraser sounds. */
export const RUB_S = 0.18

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
  if (sound === 'rub') return [{ samples: rub(rate, RUB_S), volume: 0.05, after: 0 }]
  // A quick breath, and a light tap where it was.
  if (sound === 'whisk')
    return [
      { samples: paper(rate, 0.2, 0.3, 0.3), volume: 0.035, after: 0 },
      { samples: pat(rate, 0.13, 300 + 60 * Math.random()), volume: 0.045, after: 0.02 },
    ]
  if (sound === 'key')
    return [
      { samples: paper(rate, 0.3, 0.6, 0.2), volume: 0.03, after: 0 },
      // The pins inside, pushed up one after another.
      ...[0.2, 0.25, 0.31].map((after) => ({ samples: brass(rate, 0.05, 1900 + 300 * Math.random()), volume: 0.014, after })),
    ]
  if (sound === 'unlock')
    return [
      { samples: brass(rate, 0.06, 1300), volume: 0.014, after: 0.08 },
      { samples: pat(rate, 0.14, 210), volume: 0.1, after: 0.3 },
      { samples: brass(rate, 0.14, 1050), volume: 0.03, after: 0.305 },
      { samples: paper(rate, 0.34, 0.4, 0.4), volume: 0.02, after: 0.46 },
    ]
  if (sound === 'stuck')
    return [0.02, 0.15, 0.28].flatMap((after) => [
      { samples: pat(rate, 0.09, 260), volume: 0.06, after },
      { samples: brass(rate, 0.05, 820), volume: 0.014, after },
    ])
  if (sound === 'snap')
    return [
      { samples: paper(rate, 0.3, 0.6, 0.4), volume: 0.02, after: 0 },
      { samples: pat(rate, 0.14, 190), volume: 0.1, after: 0.3 },
      { samples: brass(rate, 0.11, 1200), volume: 0.026, after: 0.305 },
    ]
  // The cover slows down before it lands, a little ahead of the very end.
  const land = seconds * 0.84
  const touch = { samples: pat(rate, 0.36, 95), volume: 0.13, after: land }
  return land ? [{ samples: paper(rate, land, 0.7, 0.3), volume: 0.02, after: 0.05 }, touch] : [touch]
}

const QUIET_MS = 4000
let speaker: AudioContext | null = null
let rest = 0

/** `strength` makes it softer, from 1 down to 0. */
export function playSound(sound: Sound, seconds = 0, strength = 1) {
  // Browsers stay silent until the first press. Without this, a sound could wait and surprise someone later.
  if (navigator.userActivation?.hasBeenActive === false) return
  try {
    const out = (speaker ??= new AudioContext())
    if (out.state !== 'running') void out.resume().catch(() => undefined)
    for (const { samples, volume, after } of partsOf(sound, out.sampleRate, seconds)) {
      const buffer = out.createBuffer(1, samples.length, out.sampleRate)
      buffer.getChannelData(0).set(samples)
      const source = new AudioBufferSourceNode(out, { buffer })
      source.connect(new GainNode(out, { gain: volume * strength })).connect(out.destination)
      source.start(out.currentTime + after)
    }
    // Lets go of the speakers between sounds, so an open diary does not use up the battery.
    clearTimeout(rest)
    rest = window.setTimeout(() => void out.suspend().catch(() => undefined), QUIET_MS + seconds * 1000)
  } catch {
    // A diary without sound still works.
  }
}
