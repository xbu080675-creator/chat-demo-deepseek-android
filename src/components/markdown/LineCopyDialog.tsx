import { useMemo, useState } from 'react'
import { Modal } from '../base/Modal.js'
import { Button } from '../base/Button.js'
import { useSettings } from '../../services/settings.js'
import { showToast } from '../base/toastState.js'
import { copyText } from '../../utils/clipboard.js'
import { selectSourceLines, sourceLines } from '../../services/markdown/outputSelection.js'
import styles from './OutputViewer.module.css'

export const copyOutput = async (value: string) => {
  const ok = await copyText(value)
  showToast({ key: ok ? 'copied' : 'copyFailed' })
}

export const LineCopyDialog = ({ code, language, initialLine, onClose }: {
  code: string; language: string; initialLine?: number; onClose: () => void
}) => {
  const zh = useSettings(state => state.locale === 'zh-CN')
  const [spec, setSpec] = useState(initialLine === undefined ? '' : String(initialLine))
  const count = useMemo(() => sourceLines(code).length, [code])
  const selected = useMemo(() => selectSourceLines(code, spec), [code, spec])
  return (
    <Modal title={zh ? '代码 · 选行复制' : 'Code · Copy lines'} closable onClose={onClose}
      className={styles.fullscreen} mainClassName={styles.main}
      footer={<Button size="s" disabled={selected === null} onClick={() => {
        if (selected !== null) void copyOutput(selected)
      }}>{zh ? '复制所选代码' : 'Copy selected code'}</Button>}>
      <div className={styles.meta}>{language} · {count} {zh ? '行' : 'lines'}</div>
      <label className={styles.field}>
        {zh ? '源代码行号（留空为全部）' : 'Source line numbers (blank = all)'}
        <input value={spec} onChange={e => setSpec(e.target.value)} placeholder="1,3-5,8" aria-invalid={selected === null} />
      </label>
      {selected === null ? <p className={styles.error}>{zh ? '请输入有效行号，例如 1,3-5，不得超出代码行数。' : 'Enter valid lines, e.g. 1,3-5, within the code length.'}</p> : null}
      <div className={styles.codeLines}>
        {sourceLines(code).map((line, i) => (
          <div className={styles.codeLine} key={i}>
            <span className={styles.gutter}>{i + 1}</span><span>{line || ' '}</span>
          </div>
        ))}
      </div>
      <div className={styles.meta}>{zh ? '复制内容预览（不含行号）' : 'Copy preview (no line numbers)'}</div>
      <pre className={styles.raw}>{selected ?? ''}</pre>
    </Modal>
  )
}
