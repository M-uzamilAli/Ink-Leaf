// Writing, drawing and photos are stored apart, so later versions can let drawings follow edited text.
export type InkKey = 'ink' | 'blue' | 'ribbon' | 'leaf' | 'plum' | 'umber'
export type HandKey = 'flowing' | 'quick' | 'neat' | 'looped'
/** How large words are written. Missing means the normal size. */
export type TextSize = 'small' | 'large' | 'huge'
/** From smallest to largest. */
export const SIZES: (TextSize | undefined)[] = ['small', undefined, 'large', 'huge']
/** What a word is written with. */
export interface Pen {
  ink: InkKey
  hand: HandKey
  size?: TextSize
}
/** Ways to make words stand out. */
export type Mark = 'bold' | 'under' | 'glow' | 'strike'
/** Colour of the highlighter. */
export type Glow = 'yellow' | 'orange' | 'pink' | 'green' | 'blue'
export interface Marks extends Partial<Record<Exclude<Mark, 'glow'>, boolean>> {
  /** True on words from before there were colours to pick: they keep the cover's own marker. */
  glow?: Glow | true
}
/** Where the ribbon lies. */
export interface Bookmark {
  date: string
  page: number
}
/** How hurriedly words were typed: 1 is brisk, 2 is rushed. */
export type Pace = 1 | 2
/** How strongly hurried words show it. Only changes how they look, never where they sit. */
export type Haste = 'off' | 'light' | 'natural' | 'strong'
/** The next `n` characters, and the pen that wrote them. */
export interface Run extends Pen, Marks {
  n: number
  pace?: Pace
  /** Line breaks left empty on purpose, so what is written below them keeps its place. */
  apart?: boolean
  /** Under the eraser right now. Never saved. */
  rubbed?: boolean
}
export type CoverKey = 'rose' | 'persimmon'
/** `read` is the plain arrow: nothing can be written or drawn by accident. */
export type Tool = 'read' | 'write' | 'pen' | 'eraser'
/** How a drawn line runs. */
export type LineKind = 'solid' | 'dashed' | 'dotted' | 'wavy'
/** What the pen draws: whatever the hand does, or a shape pulled out from corner to corner. */
export type Shape = 'free' | 'line' | 'arrow' | 'box' | 'circle' | 'triangle' | 'star' | 'heart'
/** A path of the eraser. The first point may also say how far it reached to each side; 10 if it does not. */
export type Rub = [x: number, y: number, reach?: number][]
export interface Rubber {
  /** How far it reaches from its middle, in page units. */
  size: number
  /** Takes a whole line, shape or word at a touch, instead of only what lies under it. */
  whole: boolean
  takes: 'all' | 'drawings' | 'words'
}
export interface Nib {
  /** Thickness, in page units. */
  size: number
  line: LineKind
  /** Turns shapes drawn by hand into neat ones when the pen is lifted. */
  tidy?: boolean
}

/** x and y are in page units, and may run past the edge onto the facing page. The third number is pen pressure, 0 to 1. */
export type Point = [number, number, number]

export interface Stroke {
  id: string
  ink: InkKey
  size: number
  /** True when the pen reported its own pressure. */
  pressed: boolean
  points: Point[]
  /** Missing means an unbroken line. */
  dash?: 'dashed' | 'dotted'
  /** The points are exactly where the line goes, as in shapes, and it is equally thick all along. A point with no pressure starts a new part. */
  ruled?: boolean
  /** Paths the eraser took over this line. */
  rubs?: Rub[]
}

/** What keeps a photo on the page. */
export type Hold = 'tape' | 'tapes' | 'corners' | 'pin' | 'clip' | 'none'
/** What the paper around a photo looks like. */
export type Edge = 'print' | 'stitch' | 'stamp' | 'torn' | 'bare'
/** Colour and pattern of the tape, corners or pin. */
export type Tint = 'desk' | 'red' | 'gold' | 'leaf' | 'blue' | 'kraft'

/** A recording of your voice. */
export interface Voice {
  seconds: number
  /** How loud it is along the way, each from 0 to 9. */
  wave: number[]
}

/** A photo, or a recording, which lies on the page in the same way. */
export interface Photo {
  id: string
  blobId: string
  /** Centre of the photo, in page units. */
  x: number
  y: number
  width: number
  /** Height divided by width. */
  ratio: number
  tilt: number
  caption: string
  /** Missing means one plain tape on a white border. */
  hold?: Hold
  edge?: Edge
  tint?: Tint
  /** Set on a recording. The caption is its name. */
  voice?: Voice
}

export interface PageData {
  id: string
  text: string
  /** Which pen wrote which part of the text. Missing on pages from before words kept their own pen. */
  runs?: Run[]
  /** Set when the text continues on the next page: the line break or nothing that stood at the cut. */
  runsOn?: '' | '\n'
  strokes: Stroke[]
  photos: Photo[]
}

export interface Day {
  /** Local calendar date, YYYY-MM-DD. */
  date: string
  /** Handwriting of the date, and of text that has no pen of its own. */
  hand: HandKey
  ink: InkKey
  pages: PageData[]
  /** How long the lines were when this was written. Missing means 452, from before they reached for the spine. */
  lines?: number
  updatedAt: number
}

export const PAGE_W = 540
export const PAGE_H = 660
/** Where typed lines start on a page, and how long they are. */
export const LINE_X = 44
export const LINE_W = 478
