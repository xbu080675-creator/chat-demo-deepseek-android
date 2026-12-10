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

test('TeX parentheses and brackets preserve formula values', () => {
  const input = String.raw`Euler: \(e^{i\pi}+1=0\).

\[
\zeta(s)=\sum_{n=1}^{\infty}\frac{1}{n^s}
\]`
  const nodes = formulas(parse(input))
  assert.equal(nodes.length, 2)
  assert.equal(nodes[0].value, String.raw`e^{i\pi}+1=0`)
  assert.equal(nodes[1].value.trim(), String.raw`\zeta(s)=\sum_{n=1}^{\infty}\frac{1}{n^s}`)
  assert.ok(nodes[1].type === 'math' || isDisplayFormula(nodes[1]))
})
test('explicit math fence renders as math but TeX source fence remains code', () => {
  const formula = String.raw`\frac{1}{2}`
  const input = '~~~math\n' + formula + '\n~~~\n\n~~~latex\n' + formula + '\n~~~'
  const ast = parse(input)
  assert.equal(ast.children[0].type, 'math')
  assert.equal(ast.children[0].value, formula)
  assert.equal(ast.children[1].type, 'code')
  assert.equal(ast.children[1].value, formula)
})
test('same-line formula retains the actual equation', () => {
  const [node] = formulas(parse('$$E=mc^2$$'))
  assert.equal(node?.value.trim(), 'E=mc^2')
})
