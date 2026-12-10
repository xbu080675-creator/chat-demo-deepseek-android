import test from 'node:test'
import assert from 'node:assert/strict'
import { isDismissSwipe, signedDistance, dragAxis, dragPose, shouldRelease, heldDistance, heldPose } from '../src/app/swipeDismiss.ts'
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

test('axis lock preserves taps, rejects scrolling in wrong direction, and tracks the finger', () => {
  assert.equal(dragAxis(2, 4, 'down'), 'wait')
  assert.equal(dragAxis(90, 12, 'down'), 'reject')
  assert.equal(dragAxis(1, -70, 'down'), 'reject')
  assert.equal(dragAxis(3, 30, 'down'), 'drag')
  assert.equal(dragAxis(-30, 3, 'left'), 'drag')
  assert.equal(signedDistance(0, 73, 'down'), 73)
  assert.equal(signedDistance(-55, 0, 'left'), 55)
  assert.equal(signedDistance(0, -10, 'down'), -10)
})
test('drag transforms track exact outward distance, reverse to zero and fade scrim', () => {
  const pose = dragPose(75, 300, 'down')
  assert.match(pose.transform, /^translate3d\(0,75px,0\)/)
  assert.equal(pose.scrim, .75)
  assert.match(dragPose(-30, 300, 'down').transform, /^translate3d\(0,0px,0\)/)
  assert.match(dragPose(42, 300, 'left', true).transform, /translate3d\(-42px,0,0\) scale\(1,1\)/)
})
test('release commits for sufficient distance or a fast flick; otherwise returns', () => {
  assert.equal(shouldRelease(25, 600, 0), false)
  assert.equal(shouldRelease(25, 600, .8), true)
  assert.equal(shouldRelease(15, 600, 4), false)
  assert.equal(shouldRelease(129, 600, 0), true)
  assert.equal(shouldRelease(60, 200, 0), true)
  assert.equal(shouldRelease(200, 0, 1), false)
})

test('a single held gesture moves down then reverses past rest continuously', () => {
  const distances = [0, 24, 80, 140, 90, 40, 0, -25, -100, -10, 0, 60]
  assert.deepEqual(distances.map(d => Number(heldDistance(d).toFixed(3))), [0,24,80,140,90,40,0,-4.5,-14,-1.8,0,60])
  const poses = distances.map(d => heldPose(d, 600, 'down'))
  assert.match(poses[4].transform, /translate3d\(0,90px,0\)/)
  assert.match(poses[6].transform, /translate3d\(0,0px,0\)/)
  assert.match(poses[7].transform, /translate3d\(0,-4.5px,0\)/)
  assert.equal(poses[7].scrim, 1)
  assert.match(poses[11].transform, /translate3d\(0,60px,0\)/)
  assert.equal(shouldRelease(Math.max(0, distances[8]),600,0), false)
})
