import { describe, expect, it } from 'vitest'
import { connectionOrder, onlineRobotsFirst } from './robot-order'

const robot = (code: string, connectionStatus: string) => ({ code, connectionStatus })

describe('onlineRobotsFirst', () => {
  it('puts online robots first, then wrong map, offline, awaiting data, unconfirmed and unknown', () => {
    const sorted = onlineRobotsFirst([
      robot('unknown', 'SOMETHING_NEW'),
      robot('unconfirmed', 'UNCONFIRMED'),
      robot('awaiting', 'AWAITING_DATA'),
      robot('offline', 'DISCONNECTED'),
      robot('wrong-map', 'WRONG_MAP'),
      robot('online', 'CONNECTED'),
    ])
    expect(sorted.map(item => item.code)).toEqual(['online', 'wrong-map', 'offline', 'awaiting', 'unconfirmed', 'unknown'])
  })

  it('keeps the incoming order inside each connection state and leaves the input untouched', () => {
    const input = [
      robot('awaiting-1', 'AWAITING_DATA'),
      robot('online-1', 'CONNECTED'),
      robot('awaiting-2', 'AWAITING_DATA'),
      robot('online-2', 'CONNECTED'),
    ]
    expect(onlineRobotsFirst(input).map(item => item.code)).toEqual(['online-1', 'online-2', 'awaiting-1', 'awaiting-2'])
    expect(input.map(item => item.code)).toEqual(['awaiting-1', 'online-1', 'awaiting-2', 'online-2'])
  })

  it('ranks a status it does not know after every known one', () => {
    expect(connectionOrder('CONNECTED')).toBe(0)
    expect(connectionOrder('SOMETHING_NEW')).toBeGreaterThan(connectionOrder('UNCONFIRMED'))
  })
})
