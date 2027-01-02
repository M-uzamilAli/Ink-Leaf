import type { Kind, Sent } from '../diary/store'

/** What has to happen to one thing so that both sides are the same again. */
export interface Step {
  id: string
  kind: Kind
  do: 'send' | 'fetch' | 'merge' | 'same' | 'remove there' | 'remove here' | 'forget'
  /** What it looks like here now. */
  stamp?: string
  /** What the server has now, which has to be named to change it. */
  etag?: string
}

type Here = Map<string, { kind: Kind; stamp: string }>
type There = Map<string, { kind: Kind; etag: string }>

/** Pictures go first and removing goes last, so no page ever names a picture that is not there. */
const turn = ({ kind, do: what }: Step) => (what.startsWith('remove') ? 3 : kind === 'photo' || kind === 'voice' ? 0 : 1)

/** Compares both sides with how they were when they last agreed. Whatever one of them wrote since then wins over what the other removed. */
export function plan(here: Here, sent: Map<string, Sent>, there: There): Step[] {
  const steps: Step[] = []
  for (const id of new Set([...here.keys(), ...sent.keys(), ...there.keys()])) {
    const [mine, agreed, theirs] = [here.get(id), sent.get(id), there.get(id)]
    const kind = (mine ?? theirs ?? agreed)!.kind
    const changedHere = mine?.stamp !== agreed?.stamp
    const changedThere = theirs?.etag !== agreed?.etag
    const step = (what: Step['do']) => steps.push({ id, kind, do: what, stamp: mine?.stamp, etag: theirs?.etag })
    if (!mine && !theirs) step('forget')
    else if (!changedHere && !changedThere) continue
    else if (!changedThere) step(mine ? 'send' : 'remove there')
    else if (!changedHere) step(theirs ? 'fetch' : 'remove here')
    else if (!theirs) step('send')
    else if (!mine) step('fetch')
    // A picture never changes, so it is the same one. Only the day itself is worth merging.
    else step(kind === 'day' ? 'merge' : kind === 'mark' ? 'fetch' : 'same')
  }
  return steps.sort((a, b) => turn(a) - turn(b))
}
