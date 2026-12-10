import test from 'node:test'
import assert from 'node:assert/strict'
import { toMdAst, isDisplayFormula } from '../src/services/markdown/parse.ts'
import katex from 'katex'

const parse = text => toMdAst(text, { sources: undefined, disableLink: false })
const collect = (node, predicate) => [
  ...(predicate(node) ? [node] : []),
  ...(node.children ?? []).flatMap(child => collect(child, predicate)),
]
const formulas = ast => collect(ast, n => n.type === 'math' || n.type === 'inlineMath')

test('single-dollar inline formula stays inline', () => {
  const [node] = formulas(parse('Euler: $e^{i\\pi}+1=0$.'))
  assert.equal(node?.type, 'inlineMath')
  assert.equal(isDisplayFormula(node), false)
  assert.match(katex.renderToString(node.value), /class="katex"/)
})
test('multiline display math and matrix', () => {
  const source = '$$\n\\begin{pmatrix}a & b \\\\ c & d\\end{pmatrix}\n$$'
  const [node] = formulas(parse(source))
  assert.equal(node?.type, 'math')
  assert.match(katex.renderToString(node.value, { displayMode: true }), /katex-display/)
})
test('same-line double-dollar formula is displayed as a block when recognized as inline', () => {
  const [node] = formulas(parse('$$E=mc^2$$'))
  assert.ok(node)
  assert.ok(node.type === 'math' || isDisplayFormula(node))
})
test('fenced code preserves math-like text, blank lines, and indentation', () => {
  const code = 'const x = "$a$";\n\n    // \\(x\\)'
  const ast = parse('~~~javascript\n' + code + '\n~~~')
  assert.equal(formulas(ast).length, 0)
  assert.equal(ast.children[0].type, 'code')
  assert.equal(ast.children[0].value, code)
})
