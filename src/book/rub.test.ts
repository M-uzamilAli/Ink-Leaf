import { describe, expect, it } from 'vitest'
import { written, type Styled } from '../diary/styled'
import type { Stroke } from '../diary/types'
import { isGone, isTouched, rubStroke } from './ink'
import { rubOut } from './rub'

const pen = { ink: 'ink', hand: 'neat' } as const
/** Every letter is 1 wide and no line wraps. */
const spot = ({ text }: Styled) => {
  const lines = text.split('\n')
  return { row: lines.length - 1, x: lines.at(-1)!.length }
}
const rub = (text: string, word: string) => {
  const from = text.indexOf(word)
  const letters = [...word].flatMap((c, i) => (c.trim() ? [from + i] : []))
  return rubOut({ ...written(text, pen), runsOn: undefined }, letters, spot, () => 1).text
}

describe('rubbing out letters', () => {
  it('takes single letters out of a word', () => expect(rub('hello', 'll')).toBe('heo'))
  it('closes the sentence without leaving two spaces', () => expect(rub('I am very happy', 'very')).toBe('I am happy'))
  it('takes the space between rubbed words too', () => expect(rub('one two three four', 'two three')).toBe('one four'))
  it('leaves no space at the end of a line', () => expect(rub('I am happy\nnext', 'happy')).toBe('I am\nnext'))
  it('keeps words written apart on the same line in place', () => expect(rub('note     right', 'note')).toBe('         right'))
  it('keeps the line, so nothing lower moves up', () => expect(rub('a\nbb\nc', 'bb')).toBe('a\n\nc'))
  it('drops the empty lines that led to the last words', () => expect(rub('top\n\n\n\n     end', 'end')).toBe('top'))
  it('leaves nothing behind when all is rubbed out', () => expect(rub('\n\n   all', 'all')).toBe(''))
})

const line: Stroke = { id: 'a', ink: 'ink', size: 4, pressed: false, points: [[0, 50, 0.5], [100, 50, 0.5], [200, 50, 0.5]] }
describe('rubbing a drawn line', () => {
  it('ignores lines it does not touch', () => expect(rubStroke(line, [0, 100], [200, 100])).toBe(line))
  it('rubs only part, and leaves the points alone', () => {
    const s = rubStroke(line, [100, 0], [100, 100])
    expect(s.points).toBe(line.points)
    expect(s.rubs).toHaveLength(1)
    expect(isGone(s)).toBe(false)
  })
  it('carries on one path while the eraser stays down', () => {
    const s = rubStroke(rubStroke(line, [50, 50], [60, 50]), [60, 50], [70, 50])
    expect(s.rubs).toEqual([[[50, 50], [60, 50], [70, 50]]])
  })
  it('knows when the whole line is gone', () => expect(isGone(rubStroke(line, [-5, 50], [205, 50]))).toBe(true))
  it('catches a line crossed by a fast flick', () => expect(rubStroke(line, [20, -400], [20, 400]).rubs).toBeDefined())
  it('takes more with a wider eraser, and starts a new path when its size changes', () => {
    expect(rubStroke(line, [100, 80], [110, 80])).toBe(line)
    const wide = rubStroke(line, [100, 80], [110, 80], 35)
    expect(wide.rubs).toEqual([[[100, 80, 35], [110, 80]]])
    expect(rubStroke(wide, [110, 80], [110, 50], 12).rubs).toHaveLength(2)
  })
  it('meets a whole line only where it can still be seen', () => {
    expect(isTouched(line, [100, 0], [100, 100], 3)).toBe(true)
    expect(isTouched(line, [100, 80], [150, 80], 3)).toBe(false)
    expect(isTouched(rubStroke(line, [80, 50], [120, 50]), [100, 48], [100, 52], 3)).toBe(false)
  })
})
