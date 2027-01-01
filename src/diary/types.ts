// Writing, drawing and photos are stored apart, so later versions can let drawings follow edited text.
export type InkKey = 'ink' | 'ribbon' | 'leaf' | 'umber'
export type HandKey = 'flowing' | 'quick' | 'neat' | 'looped'
export type CoverKey = 'rose' | 'persimmon'
export type Tool = 'write' | 'pen' | 'eraser'
export type Nib = 'fine' | 'broad'

/** x and y are in page units, and may run past the edge onto the facing page. The third number is pen pressure, 0 to 1. */
export type Point = [number, number, number]

export interface Stroke {
  id: string
  ink: InkKey
  size: number
  /** True when the pen reported its own pressure. */
  pressed: boolean
  points: Point[]
}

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
}

export interface PageData {
  id: string
  text: string
  strokes: Stroke[]
  photos: Photo[]
}

export interface Day {
  /** Local calendar date, YYYY-MM-DD. */
  date: string
  hand: HandKey
  ink: InkKey
  pages: PageData[]
  updatedAt: number
}

export const PAGE_W = 540
export const PAGE_H = 660
