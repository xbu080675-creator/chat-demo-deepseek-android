import { useMemo, useState } from 'react'
import { Modal } from '../base/Modal.js'
import { Button } from '../base/Button.js'
import { useSettings } from '../../services/settings.js'
import { showToast } from '../base/toastState.js'
import { copyText } from '../../utils/clipboard.js'
import { selectSourceLines, sourceLines } from '../../services/markdown/outputSelection.js'
import { SelectableCodeLines } from './SelectableCodeLines.js'
import styles from './OutputViewer.module.css'

export const copyOutput = async (value: string) => {
  const ok = await copyText(value)
  showToast({ key: ok ? 'copied' : 'copyFailed' })
}

export const LineCopyDialog = ({ code, language, initialLine, onClose }: {
  code: string; language: string; initialLine?: number; onClose: () => void
}) => {
  const zh = useSettings(state => state.locale === 'zh-CN')
  const count = useMemo(() => sourceLines(code).length, [code])
  const [selected, setSelected] = useState<Set<number>>(() =>
    new Set(initialLine !== undefined && initialLine >= 1 && initialLine <= count ? [initialLine] : []))
  const [preview, setPreview] = useState(false)
  const text = useMemo(() => selected.size === count ? code : selected.size
    ? selectSourceLines(code, [...selected].join(',')) : null, [code, selected, count])
  const toggle = (line: number) => setSelected(previous => {
    const next = new Set(previous)
    if (next.has(line)) next.delete(line)
    else next.add(line)
    return next
  })
  return (
    <Modal title={zh ? '代码 · 选行复制' : 'Code · Copy lines'} closable onClose={onClose}
      className={styles.fullscreen} mainClassName={styles.main}
      footer={<div className={styles.selectionFooter}>
        <span role="status" className={styles.meta}>{zh ? '已选择 ' + selected.size + ' / ' + count + ' 行' : selected.size + ' / ' + count + ' lines selected'}</span>
        <Button size="m" disabled={text === null} onClick={() => { if (text !== null) void copyOutput(text) }}>
          {zh ? '复制所选代码' : 'Copy selected code'}
        </Button>
      </div>}>
      <div className={styles.lineSelectionHeader}>
        <span className={styles.meta}>{language} · {count} {zh ? '行' : 'lines'}</span>
        <Button size="s" variant="outlined" onClick={() => setSelected(new Set(
          selected.size === count ? [] : Array.from({ length: count }, (_, i) => i + 1)
        ))}>{selected.size === count ? (zh ? '取消全选' : 'Clear all') : (zh ? '全选' : 'Select all')}</Button>
      </div>
      <p className={styles.meta}>{zh ? '点击任意代码行选择或取消，可不连续多选；长代码左右滑动。' : 'Tap any source line to select or deselect. Non-contiguous selection and horizontal scrolling are supported.'}</p>
      <SelectableCodeLines code={code} language={language} selected={selected} onToggle={toggle} zh={zh} />
      <button type="button" className={styles.previewToggle} aria-expanded={preview} disabled={!selected.size}
        onClick={() => setPreview(value => !value)}>{zh ? (preview ? '收起复制预览' : '展开复制预览') : (preview ? 'Hide copy preview' : 'Show copy preview')}</button>
      {preview && selected.size ? <pre className={styles.raw}>{text ?? ''}</pre> : null}
    </Modal>
  )
}
