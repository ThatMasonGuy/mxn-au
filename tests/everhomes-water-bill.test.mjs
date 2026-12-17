import test from 'node:test'
import assert from 'node:assert/strict'
import { waterBill } from '../src/features/everhomes/utils/waterBill.js'

const start = '2026-12-01'
const end = '2026-12-10'
const bill = { start, end, amount: '100', periods: [{ start, end }] }

test('invalid and incomplete inputs never produce a charge', () => {
  for (const input of [
    { end: '' }, { start: '2026-12-11' }, { start: '2026-11-31' }, { amount: '0.005' },
    { amount: '-1' }, { count: '1.5' }, { count: 0 }, { end: '2026-12-05' },
    { periods: [{ start: end, end: start }] }, { periods: [{ start, end: '' }] },
  ]) {
    const result = waterBill({ ...bill, ...input })
    assert.ok(result.error || result.hint)
    assert.equal(result.cents, undefined)
  }
})

test('easy split covers only occupied days with explicit remainder cents', () => {
  const result = waterBill({ ...bill, count: 3, periods: [{ start, end: '2026-12-05' }] })
  assert.equal(result.vacant, 5000)
  assert.equal(result.each, 1666)
  assert.equal(result.extra, 2)
  assert.equal(result.each * 3 + result.extra + result.vacant, 10000)
})

test('advanced split follows overlapping occupancy and allocates each cent exactly once', () => {
  const result = waterBill({ ...bill, periods: [
    { start: '2026-12-03', end: '2026-12-07' },
    { start: '2026-12-06', stillActive: true },
  ] })
  assert.deepEqual(result.costs, [4000, 4000])
  assert.equal(result.vacant, 2000)
  assert.deepEqual(waterBill({ ...bill, start: end, periods: Array(3).fill({ start: end, end }) }).costs, [3334, 3333, 3333])
})

test('vacancy and participant totals agree across modes even on a half-cent boundary', () => {
  const partial = { ...bill, amount: '100.01', periods: [{ start, end: '2026-12-05' }] }
  const easy = waterBill({ ...partial, count: 2 })
  const advanced = waterBill({ ...partial, periods: [...partial.periods, ...partial.periods] })
  assert.equal(easy.vacant, 5000)
  assert.equal(advanced.vacant, easy.vacant)
  assert.deepEqual(advanced.costs, [2501, 2500])
  assert.equal(easy.each * 2 + easy.extra + easy.vacant, 10001)
})
