import test from 'node:test'
import assert from 'node:assert/strict'
import { isDismissSwipe } from '../src/app/swipeDismiss.ts'
test('outward motion closes only in the intended direction', () => {
  assert.equal(isDismissSwipe(4, 100, 'down'), true)
  assert.equal(isDismissSwipe(4, -100, 'up'), true)
  assert.equal(isDismissSwipe(-100, 4, 'left'), true)
  assert.equal(isDismissSwipe(100, 4, 'right'), true)
  assert.equal(isDismissSwipe(4, -100, 'down'), false)
  assert.equal(isDismissSwipe(100, 4, 'left'), false)
})
test('short, diagonal, and invalid motions never dismiss', () => {
  assert.equal(isDismissSwipe(0, 63, 'down'), false)
  assert.equal(isDismissSwipe(90, 100, 'down'), false)
  assert.equal(isDismissSwipe(NaN, 100, 'down'), false)
  assert.equal(isDismissSwipe(0, Infinity, 'down'), false)
})
