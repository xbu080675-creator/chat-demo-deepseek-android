/** Selection is by original source lines, never by visual wrapping. */
export const sourceLines = (value: string): string[] => value.replace(/\r\n?/g, '\n').split('\n')

/** Empty specification selects all. Invalid or out-of-range selections are rejected. */
export function selectSourceLines(value: string, specification: string): string | null {
  const lines = sourceLines(value)
  const spec = specification.trim()
  if (!spec) return value
  const chosen = new Set<number>()
  for (const part of spec.replace(/[，、]/g, ',').replace(/[–—]/g, '-').split(',')) {
    const match = /^\s*(\d+)\s*(?:-\s*(\d+)\s*)?$/.exec(part)
    if (!match) return null
    const start = Number(match[1]), end = Number(match[2] ?? match[1])
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < start || end > lines.length) return null
    for (let n = start; n <= end; n++) chosen.add(n)
  }
  // Keep original line ordering and whitespace, regardless of selection order.
  const original = value.match(/[^\r\n]*(?:\r\n|\n|\r|$)/g) ?? []
  return [...chosen].sort((a, b) => a - b).map((n, index, all) => {
    const line = original[n - 1] ?? ''
    return index === all.length - 1 ? line.replace(/(?:\r\n|\n|\r)$/, '') : /(?:\r\n|\n|\r)$/.test(line) ? line : line + '\n'
  }).join('')
}

/** Use a fence longer than any backtick run in the selected source. */
export function fencedCode(value: string, language: string): string {
  const max = (value.match(/\x60+/g) ?? []).reduce((n, run) => Math.max(n, run.length), 0)
  const fence = String.fromCharCode(96).repeat(Math.max(3, max + 1))
  const safeLanguage = /^[\w.+#-]+$/.test(language) ? language : ''
  return fence + safeLanguage + '\n' + value + '\n' + fence
}
