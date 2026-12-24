import { normalize } from './normalize.ts'

export const deliveryCode = (id: string) => id.slice(-8)

export function filterDeliveries<T extends { id: string; title: string }>(items: T[], query: string) {
  const term = normalize(query)
  return term ? items.filter(item => normalize(item.title + ' ' + item.id).includes(term)) : items
}
