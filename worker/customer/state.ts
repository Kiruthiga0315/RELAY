import type { Locale } from '../conversation/contracts'

export const keyFor = (id: string) => `customer:v1:${id}`

export type Session = {
  id: string
  viewId: string
  shipment: string
  expiresAt: number
  locale: Locale
  inputIds: string[]
  offered: Record<string, { id: string; acknowledged?: boolean }>
}
