import type { ComponentProps } from 'react'
import type { Apart } from '../diary/contents'
import { ContentsPage } from './ContentsPage'
import { EndPage } from './EndPage'
import { NamePage, type OwnerActions } from './NamePage'
import type { Owner } from './Nameplate'

interface Props extends Omit<ComponentProps<typeof ContentsPage>, 'contents'> {
  apart: Apart
  owner: Owner
  /** Without these it is a still picture, used while a sheet is turning. */
  naming?: OwnerActions
}

/** A page of the book that is not a day. */
export function ApartPage({ apart, owner, naming, ...page }: Props) {
  const { index, left = 0 } = page
  if (apart === 'end') return <EndPage index={index} left={left} />
  if (apart === 'name') return <NamePage index={index} left={left} owner={owner} actions={naming} />
  return <ContentsPage contents={apart} {...page} />
}
