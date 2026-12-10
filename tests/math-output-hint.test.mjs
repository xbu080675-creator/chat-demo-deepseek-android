import test from 'node:test'
import assert from 'node:assert/strict'
import { mathOutputHint } from '../src/services/chat/outputFormat.ts'

test('math formatting preference can be disabled', () => {
  assert.equal(mathOutputHint(false), '')
})
test('math guidance preserves literal TeX delimiters and commands', () => {
  const hint = mathOutputHint()
  for (const part of ['\\(', '\\)', '\\[', '\\]', '\\frac{b-a}{n}', '\\int_a^b', '\\sum_{i=1}^{n}']) {
    assert.ok(hint.includes(part), 'Missing literal: ' + part)
  }
  assert.ok(hint.includes('explicitly request a different output format'))
})
