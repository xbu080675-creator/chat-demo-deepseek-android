import { useEffect, useMemo, useReducer, type ReactNode } from 'react'
import Prism from 'prismjs'
import { getHighlightLang, isHighlightLoaded, loadHighlight } from '../../services/markdown/highlight.js'
import { sourceLines } from '../../services/markdown/outputSelection.js'
import styles from './OutputViewer.module.css'

type TokenPath = string[][]
type Fragment = { text: string; path: TokenPath }

/** Tokenize the entire source once, then distribute its leaves across lines.
 * Multiline strings and comments keep their original Prism token ancestry. */
const highlightLines = (code: string, language: string | null): Fragment[][] => {
  const normalized = code.replace(/\r\n?/g, '\n')
  const result: Fragment[][] = [[]]
  const walk = (value: string | Prism.Token | (string | Prism.Token)[], path: TokenPath) => {
    if (typeof value === 'string') {
      const pieces = value.split('\n')
      pieces.forEach((piece, index) => {
        if (index) result.push([])
        if (piece) result[result.length - 1].push({ text: piece, path })
      })
    } else if (Array.isArray(value)) {
      value.forEach(token => walk(token, path))
    } else {
      const aliases = typeof value.alias === 'string' ? [value.alias] : value.alias ?? []
      walk(value.content, [...path, ['token', value.type, ...aliases]])
    }
  }
  const grammar = language ? Prism.languages[language] : undefined
  try { walk(grammar ? Prism.tokenize(normalized, grammar) : normalized, []) }
  catch { return sourceLines(code).map(text => [{ text, path: [] }]) }
  return result
}

export const SelectableCodeLines = ({ code, language, selected, onToggle, zh }: {
  code: string; language: string; selected: ReadonlySet<number>; onToggle: (line: number) => void; zh: boolean
}) => {
  const lang = getHighlightLang(language)
  const loaded = lang !== null && isHighlightLoaded(lang)
  const refresh = useReducer((n: number) => n + 1, 0)[1]
  useEffect(() => {
    if (lang === null || loaded) return
    let active = true
    void loadHighlight(lang).then(() => { if (active) refresh() }, () => {})
    return () => { active = false }
  }, [lang, loaded, refresh])
  const lines = useMemo(() => highlightLines(code, loaded ? lang : null), [code, lang, loaded])
  return (
    <div className="md-code-block">
      <div className={styles.selectableLines} role="group" aria-label={zh ? '点击代码行以选择' : 'Tap source lines to select'}>
        <div className={styles.selectableGrid}>
        {lines.map((fragments, index) => {
          const line = index + 1
          const checked = selected.has(line)
          return <button type="button" key={line} aria-pressed={checked}
            aria-label={(zh ? '第 ' + line + ' 行' : 'Line ' + line) + ': ' + fragments.map(f => f.text).join('')}
            className={styles.selectableLine} onClick={() => onToggle(line)}>
            <span className={styles.selectGutter} aria-hidden="true">
              <span className={styles.lineCheck}>{checked ? '✓' : ''}</span>
              <span>{line}</span>
            </span>
            <span className={styles.lineText}>{fragments.length ? fragments.map((fragment, i) =>
              <span key={i}>{fragment.path.reduceRight<ReactNode>((child, classes) =>
                <span className={classes.join(' ')}>{child}</span>, fragment.text)}</span>
            ) : '\u00a0'}</span>
          </button>
        })}
        </div>
      </div>
    </div>
  )
}
