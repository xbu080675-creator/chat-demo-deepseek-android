import { useMemo, useState } from 'react'
import type { Nodes } from 'mdast'
import { useSettings } from '../../services/settings.js'
import { toMdAst, isDisplayFormula } from '../../services/markdown/parse.js'
import { fencedCode, selectSourceLines, sourceLines } from '../../services/markdown/outputSelection.js'
import type { Source } from '../../services/chat/view.js'
import { Modal } from '../base/Modal.js'
import { Button } from '../base/Button.js'
import { ScrollToBottomContext } from '../messages/scrollContext.js'
import { Markdown } from './Markdown.js'
import { InlineMath } from './MathFormula.js'
import { copyOutput } from './LineCopyDialog.js'
import { SelectableCodeLines } from './SelectableCodeLines.js'
import styles from './OutputViewer.module.css'

type Block = {
  id: string
  kind: 'code' | 'math'
  language: string
  value: string
  original: string
  display: boolean
}

export const collectOutputBlocks = (input: string): Block[] => {
  const ast = toMdAst(input, { sources: undefined, disableLink: false })
  const blocks: Block[] = []
  const visit = (node: Nodes) => {
    if (node.type === 'code' || node.type === 'math' || node.type === 'inlineMath') {
      const start = node.position?.start.offset
      const end = node.position?.end.offset
      const code = node.type === 'code'
      blocks.push({
        id: String(start ?? blocks.length) + ':' + blocks.length,
        kind: code ? 'code' : 'math',
        language: node.type === 'code' ? node.lang ?? 'text' : 'LaTeX',
        value: node.value,
        original: start !== undefined && end !== undefined ? input.slice(start, end) : node.value,
        display: node.type === 'math' || (node.type === 'inlineMath' && isDisplayFormula(node)),
      })
      return
    }
    if ('children' in node) for (const child of node.children) visit(child)
  }
  visit(ast)
  return blocks
}

type Tab = 'preview' | 'source' | 'select'
const noScroll = () => {}

export const OutputViewer = ({ source, markdown, sources, onClose }: {
  source: string; markdown: string; sources?: Source[]; onClose: () => void
}) => {
  const zh = useSettings(state => state.locale === 'zh-CN')
  const [tab, setTab] = useState<Tab>('preview')
  const [selected, setSelected] = useState<Record<string, boolean>>({})
  const [lineSelections, setLineSelections] = useState<Record<string, number[]>>({})
  // Only parse the block inventory when the selection workspace is requested.
  const blocks = useMemo(() => tab === 'select' ? collectOutputBlocks(source) : [], [source, tab])
  const chosen = blocks.filter(block => selected[block.id])
  const values = chosen.map(block => ({
    block,
    value: block.kind === 'code' && lineSelections[block.id] !== undefined && lineSelections[block.id].length !== sourceLines(block.value).length ? (lineSelections[block.id].length ? selectSourceLines(block.value, lineSelections[block.id].join(',')) : null) : block.value,
  }))
  const canCopy = values.length > 0 && values.every(item => item.value !== null)
  const copySelected = (asMarkdown: boolean) => {
    if (!canCopy) return
    const result = values.map(({ block, value }) => {
      if (value === null) return ''
      if (!asMarkdown) return value
      if (block.kind === 'math') {
        // Prefer the exact delimiters returned by the model.
        return block.original !== block.value ? block.original :
          (block.display ? '$$\n' + value + '\n$$' : '$' + value + '$')
      }
      return fencedCode(value, block.language)
    }).join('\n\n')
    void copyOutput(result)
  }
  const tabs: { id: Tab; label: string }[] = [
    { id: 'preview', label: zh ? '排版预览' : 'Preview' },
    { id: 'source', label: zh ? 'Markdown / 原文' : 'Markdown / source' },
    { id: 'select', label: zh ? '选择内容块' : 'Select blocks' },
  ]
  return (
    <Modal title={zh ? '全屏输出查看器' : 'Fullscreen output viewer'} closable onClose={onClose}
      className={styles.fullscreen} mainClassName={styles.main}
      footer={<div className={styles.footerButtons}>
        {tab === 'select' ? <>
          <Button size="s" variant="outlined" disabled={!canCopy} onClick={() => copySelected(false)}>{zh ? '复制所选原文' : 'Copy selected source'} ({chosen.length})</Button>
          <Button size="s" disabled={!canCopy} onClick={() => copySelected(true)}>{zh ? '复制为 Markdown' : 'Copy as Markdown'}</Button>
        </> : <Button size="s" onClick={() => void copyOutput(source)}>{zh ? '复制整条原文' : 'Copy entire source'}</Button>}
      </div>}>
      <div className={styles.tabs} role="group" aria-label={zh ? '查看方式' : 'View mode'}>
        {tabs.map(item => <button key={item.id} type="button" className={styles.tab} aria-pressed={tab === item.id} onClick={() => setTab(item.id)}>{item.label}</button>)}
      </div>
      {tab === 'preview' ? <div className={styles.preview}>
        <ScrollToBottomContext.Provider value={noScroll}>
          <Markdown article className="ds-article-reader" content={markdown} loading={false} cacheKey="fullscreen-output" disableLink={false} sources={sources} />
        </ScrollToBottomContext.Provider>
      </div> : tab === 'source' ? <pre className={styles.raw}>{source}</pre> : <>
        <div className={styles.meta}>{zh ? '按原始顺序选择公式和代码，可跨类型多选。点击代码行可精确多选；复制为 Markdown 保留格式。' : 'Select formulas and code in source order. Tap code lines and copy as Markdown to preserve formatting.'}</div>
        <div className={styles.footerButtons}>
          <Button size="s" variant="outlined" disabled={!blocks.length} onClick={() => { setLineSelections({}); setSelected(Object.fromEntries(blocks.map(block => [block.id, true]))) }}>{zh ? '全选' : 'Select all'}</Button>
          <Button size="s" variant="outlined" disabled={!chosen.length} onClick={() => { setSelected({}); setLineSelections({}) }}>{zh ? '取消全选' : 'Clear selection'}</Button>
        </div>
        {!blocks.length ? <p className={styles.meta}>{zh ? '此回复没有可识别的代码块或数学公式。可在原文页复制普通文本。' : 'No recognized code blocks or formulas. Copy ordinary text in the source tab.'}</p> : null}
        {blocks.map((block, index) => {
          const count = block.kind === 'code' ? sourceLines(block.value).length : 0
          const pickedLines = new Set(selected[block.id] ? lineSelections[block.id] ?? Array.from({ length: count }, (_, i) => i + 1) : [])
          const toggleLine = (line: number) => {
            if (pickedLines.has(line)) pickedLines.delete(line)
            else pickedLines.add(line)
            setLineSelections(prev => ({ ...prev, [block.id]: [...pickedLines] }))
            setSelected(prev => ({ ...prev, [block.id]: pickedLines.size > 0 }))
          }
          return <section key={block.id} className={styles.block}>
            <label className={styles.check}>
              <input type="checkbox" checked={!!selected[block.id]} onChange={e => { const checked = e.target.checked; setSelected(prev => ({ ...prev, [block.id]: checked })); setLineSelections(prev => { const next = { ...prev }; delete next[block.id]; return next }) }} />
              {index + 1}. {block.kind === 'code' ? (zh ? '代码 · ' : 'Code · ') + block.language : (zh ? '数学公式 · LaTeX' : 'Formula · LaTeX')}
            </label>
            {block.kind === 'code' ? <>
              <SelectableCodeLines code={block.value} language={block.language} selected={pickedLines} onToggle={toggleLine} zh={zh} />
              <span className={styles.meta}>{zh ? '已选择 ' + pickedLines.size + ' / ' + count + ' 行' : pickedLines.size + ' / ' + count + ' lines selected'}</span>
            </> : <div className={styles.preview}><InlineMath value={block.value} display={block.display} /><pre className={styles.raw}>{block.value}</pre></div>}
          </section>
        })}
      </>}
    </Modal>
  )
}
