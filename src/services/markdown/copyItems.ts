import type { Root } from 'mdast'
import { isDisplayFormula } from './parse.js'

export type CopyItem = { id: string; kind: 'code' | 'math'; value: string; language?: string; display?: boolean }

export const collectCopyItems = (ast: Root): CopyItem[] => {
  const items: CopyItem[] = []
  const visit = (node: unknown) => {
    const n = node as { type?: string; value?: string; lang?: string; children?: unknown[] }
    if (n.type === 'code' && typeof n.value === 'string') {
      items.push({ id: String(items.length), kind: 'code', value: n.value, language: n.lang })
      return
    }
    if ((n.type === 'math' || n.type === 'inlineMath') && typeof n.value === 'string') {
      items.push({ id: String(items.length), kind: 'math', value: n.value, display: n.type === 'math' || isDisplayFormula(n) })
      return
    }
    n.children?.forEach(visit)
  }
  visit(ast)
  return items
}

/** 1-based source lines; ranges are inclusive, ordered as in the source. */
export const selectCodeLines = (code: string, selection: string): string | null => {
  if (!selection.trim()) return code
  const lines = code.split(/\r\n|\r|\n/)
  const selected = new Set<number>()
  for (const entry of selection.replace(/，/g, ',').split(',')) {
    const m = /^\s*(\d+)\s*(?:[-–—]\s*(\d+)\s*)?$/.exec(entry)
    if (!m) return null
    const start = Number(m[1]), end = Number(m[2] ?? m[1])
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < start || end > lines.length) return null
    for (let i = start; i <= end; i++) selected.add(i)
  }
  return lines.filter((_, i) => selected.has(i + 1)).join('\n')
}

export const formatCopyItems = (items: CopyItem[], markdown: boolean): string =>
  items.map(item => {
    if (!markdown) return item.value
    if (item.kind === 'math') return item.display ? '$$\n' + item.value + '\n$$' : '\\(' + item.value + '\\)'
    const longest = Math.max(2, ...(item.value.match(/~+/g) ?? []).map(run => run.length))
    const fence = '~'.repeat(longest + 1)
    const language = /^[a-zA-Z0-9_+#.-]+$/.test(item.language ?? '') ? item.language : ''
    return fence + (language ?? '') + '\n' + item.value + '\n' + fence
  }).join('\n\n')
