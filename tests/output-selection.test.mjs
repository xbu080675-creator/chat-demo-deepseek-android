import test from 'node:test'
import assert from 'node:assert/strict'
import { selectSourceLines, fencedCode } from '../src/services/markdown/outputSelection.ts'

test('select a single line without its display number', () => {
  assert.equal(selectSourceLines('one\n  two\nthree', '2'), '  two')
})
test('non-contiguous selections preserve order and avoid duplicates', () => {
  assert.equal(selectSourceLines('a\nb\nc\nd\ne', '5,2-3,2'), 'b\nc\ne')
})
test('blank lines and original whitespace remain intact', () => {
  assert.equal(selectSourceLines('a\r\n\r\n  b\r\nc', '2-3'), '\r\n  b')
})
test('blank specification preserves original source exactly', () => {
  assert.equal(selectSourceLines('a\r\nb\n', ''), 'a\r\nb\n')
})
test('invalid ranges are rejected rather than silently clipped', () => {
  for (const value of ['0','3-2','1-5','abc','1,','-2']) {
    assert.equal(selectSourceLines('a\nb\nc', value), null)
  }
})
test('markdown fence is longer than literal backticks in code', () => {
  const ticks = String.fromCharCode(96).repeat(3)
  assert.equal(fencedCode(ticks, 'text'), ticks + '\x60text\n' + ticks + '\n' + ticks + '\x60')
})
