import clsx from 'clsx'
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  IconGlobeLanguageOutline14,
  IconPaperclipOutline16,
  IconSendOutline16,
  IconStopFill16,
  IconThinkOutline14,
} from '../base/icons.js'
import { setSearch, setThinking, setChatEngine, setHarnessWorkspaceEnabled, usesSystemKeyVault, useSettings, reasoningModeFor, searchModeFor } from '../../services/settings.js'
import { HarnessTaskHistory } from './HarnessTaskHistory.js'
import { Modal } from '../base/Modal.js'
import { HarnessExtensionsPanel } from './HarnessExtensions.js'
import { EMPTY_WORKSPACE,useWorkspaceSessions,getWorkspaceSession,updateWorkspaceSession,clearWorkspaceSession,discardTransientWorkspaceSelections } from '../../services/harness/workspaceSession.js'
import { shellCommands, type HarnessExtensions } from '../../services/harness/extensions.js'
import { readWorkspaceText, type WorkspaceText } from '../../services/harness/workspaceInput.js'
import { readHarnessPlatform, answerHarnessReadTool, type HarnessPlatformInfo } from '../../services/harness/platform.js'
import { Mascot } from '../mascot/Mascot.js'
import { useIsMobile } from '../../app/viewport.js'
import { useOverlayBack } from '../../app/overlays.js'
import { useOpticalStage } from '../../app/useOpticalStage.js'
import { useEditState } from '../messages/editState.js'
import { sendMessage, stopReply, useChatStore } from '../../services/chat/store.js'
import {
  addDraftFiles,
  EMPTY_DRAFT,
  getDraft,
  prepareDraftMessage,
  removeDraftAttachment,
  retryDraftAttachment,
  setDraftText,
  useDrafts,
} from '../../services/chat/drafts.js'
import { stopReadAloud } from '../../services/speech/readAloud.js'
import { IconButton } from '../base/IconButton.js'
import { Tooltip } from '../base/Tooltip.js'
import { ensureApiKey, openSettings } from '../settings/settingsDialogState.js'
import { DragMask, useFileDrop } from './DragMask.js'
import { showToast } from '../base/toastState.js'
import { ACCEPT, useUploads } from '../../services/attachments.js'
import { DraftAttachments } from './DraftAttachments.js'
import { useVoiceInput } from './useVoiceInput.js'
import { VoiceButton } from './VoiceButton.js'
import { Spectrum } from './Spectrum.js'
import { useTranslate } from '../../i18n/index.js'
import styles from './ChatInput.module.css'

/** 输入框：自适应高度的文本框 + 文件 + 深度思考与智能搜索开关 + 语音输入 + 发送 / 停止 */
export const ChatInput = memo(function ChatInput({ sessionId }: { sessionId: string | null }) {
  // 切换目标时释放录音、转写和 DOM 状态；文字与附件由草稿服务保留。
  return <Input key={sessionId === null ? 'new' : `session:${sessionId}`} sessionId={sessionId} />
})

const Input = ({ sessionId }: { sessionId: string | null }) => {
  const t = useTranslate()
  const draft = useDrafts((state) => state.drafts.get(sessionId) ?? EMPTY_DRAFT)
  const { text, attachments } = draft
  const setText = (value: string) => setDraftText(sessionId, value)
  const draftReady = useUploads((state) => prepareDraftMessage(draft, state.tasks) !== null)
  const streaming = useChatStore(
    (state) => sessionId !== null && Object.hasOwn(state.streaming, sessionId)
  )
  const thinking = useSettings((state) => state.thinking)
  const importingHistory = useChatStore((state) => state.importingHistory)
  const isMobile = useIsMobile()
  const search = useSettings((state) => state.search)
  const provider = useSettings((state) => state.provider)
  const engine=useSettings(s=>s.chatEngine)
  const allStreaming=useChatStore(s=>Object.keys(s.streaming).length>0)
  const [harness,setHarness]=useState<HarnessPlatformInfo|null>(null)
  const readTool=useSettings(s=>s.harnessWorkspaceEnabled)
  const selected=useWorkspaceSessions(s=>s.sessions.get(sessionId)??EMPTY_WORKSPACE)
  const {writeTool,extensions,workspaceText}=selected
  const setReadTool=setHarnessWorkspaceEnabled
  const setWriteTool=(value:boolean)=>updateWorkspaceSession(sessionId,{writeTool:value})
  const setExtensions=(value:HarnessExtensions|((old:HarnessExtensions)=>HarnessExtensions))=>updateWorkspaceSession(sessionId,{extensions:typeof value==='function'?value(getWorkspaceSession(sessionId).extensions):value})
  const setWorkspaceText=(value:WorkspaceText|null)=>updateWorkspaceSession(sessionId,{workspaceText:value})
  const [workspaceOpen,setWorkspaceOpen]=useState(false)
  const [optionsOpen,setOptionsOpen]=useState(false)
  useOverlayBack(isMobile&&optionsOpen,()=>setOptionsOpen(false),15)
  const [workspaceReading,setWorkspaceReading]=useState(false)
  const workspacePicker=useRef<HTMLInputElement>(null)
  const workspaceEpoch=useRef(0)
  const clearWorkspace=()=>{workspaceEpoch.current++;setWorkspaceReading(false);setWorkspaceText(null)}
  useEffect(()=>()=>{workspaceEpoch.current++},[])
  const [approvalBusy,setApprovalBusy]=useState(false)
  const android=usesSystemKeyVault()
  const currentHarness=harness?.lastConversation===sessionId?harness:null
  const recentMascot=Boolean(currentHarness?.chatCompletedAt&&Date.now()-currentHarness.chatCompletedAt<8000)
  useEffect(()=>{if(!android)return;let active=true;const poll=()=>void readHarnessPlatform().then(v=>{if(active)setHarness(v)}).catch(()=>{});poll();const timer=window.setInterval(poll,1500);return()=>{active=false;window.clearInterval(timer)}},[android])
  const nativeTools = engine==='direct'&&provider.mode === 'deepseek'
  const zh = useSettings((state) => state.locale === 'zh-CN')
  const canReadTool=android&&engine==='harness'&&provider.mode==='openai'&&provider.deliveryMode!=='buffered'&&!thinking&&!search
  useEffect(()=>{if(!canReadTool){setWorkspaceOpen(false);workspaceEpoch.current++;setWorkspaceReading(false);discardTransientWorkspaceSelections(sessionId)}},[canReadTool,sessionId])
  useEffect(()=>{if(!readTool){setWorkspaceOpen(false);workspaceEpoch.current++;setWorkspaceReading(false)}},[readTool])
  const selectWorkspace=async(file:File)=>{
    const epoch=++workspaceEpoch.current;setWorkspaceReading(true);setWorkspaceText(null)
    try{const value=await readWorkspaceText(file);if(epoch===workspaceEpoch.current)setWorkspaceText(value)}
    catch{if(epoch===workspaceEpoch.current)showToast(zh?'请选择不超过 8 KiB 的 UTF-8 文本文件':'Choose a UTF-8 text file up to 8 KiB')}
    finally{if(epoch===workspaceEpoch.current)setWorkspaceReading(false)}
  }
  const toolState=currentHarness?.toolState??''
  const toolLabels:Record<string,[string,string]>={'awaiting-approval':['等待单次批准','Waiting for approval'],running:['SDK 正在处理文件','SDK processing file'],'result-received':['已收到工具结果，继续推理','Tool result received; continuing'],done:['文件工具已完成','File tool completed'],rejected:['已拒绝操作','Operation rejected'],expired:['批准已超时','Approval expired'],cancelled:['操作已取消','Operation cancelled'],error:['工具调用失败','Tool call failed'],'not-used':['本轮模型未调用工具','No tool call this turn']}
  const approve=async(allow:boolean)=>{if(!currentHarness?.toolRequestId||!currentHarness.toolApprovalId||!currentHarness.toolPath||approvalBusy)return;setApprovalBusy(true);try{await answerHarnessReadTool(currentHarness.toolRequestId,currentHarness.toolApprovalId,currentHarness.toolPath,allow);setHarness(await readHarnessPlatform())}catch{showToast(zh?'批准已失效，请刷新状态':'Approval expired; refresh state')}finally{setApprovalBusy(false)}}
  const canThink = nativeTools || reasoningModeFor(provider) !== 'none'
  const canSearch = engine==='harness'?searchModeFor(provider)==='openai-web':nativeTools || searchModeFor(provider) !== 'none'
  const fileInputRef = useRef<HTMLInputElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const textareaWrapRef = useRef<HTMLDivElement>(null)
  const mirrorRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    const wrapper=textareaWrapRef.current,mirror=mirrorRef.current
    if(!isMobile||!wrapper||!mirror)return
    const measure=()=>{const height=mirror.offsetHeight;if(height>0)wrapper.style.height=height+'px'}
    measure()
    const observer=new ResizeObserver(measure);observer.observe(mirror)
    return()=>{observer.disconnect();wrapper.style.removeProperty('height')}
  },[isMobile])
  const togglesRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{if(togglesRef.current)togglesRef.current.inert=isMobile&&!optionsOpen},[isMobile,optionsOpen])
  const { stageRef, canvasRef } = useOpticalStage(!isMobile)

  useLayoutEffect(() => {
    const toggles = togglesRef.current
    if (!toggles) {
      return
    }

    const updateLabels = () => {
      toggles.classList.remove(styles.collapsedToggles)
      toggles.classList.toggle(styles.collapsedToggles, toggles.scrollWidth > toggles.clientWidth)
    }

    updateLabels()
    const observer = new ResizeObserver(updateLabels)
    observer.observe(toggles)
    return () => observer.disconnect()
  }, [t])

  const acceptFiles = (files: File[]) => {
    if (!nativeTools) { showToast('当前 API 仅支持纯文本对话'); return }
    if (files.length === 0 || useChatStore.getState().importingHistory || !ensureApiKey()) {
      return
    }
    const error = addDraftFiles(sessionId, files, useSettings.getState().apiKey ?? '')
    if (error) {
      showToast(error)
    }
  }
  const retryFile = useCallback(
    (id: string) => {
      if (!useChatStore.getState().importingHistory && ensureApiKey()) {
        retryDraftAttachment(sessionId, id, useSettings.getState().apiKey ?? '')
      }
    },
    [sessionId]
  )
  const removeFile = useCallback(
    (id: string) => {
      if (!useChatStore.getState().importingHistory) {
        removeDraftAttachment(sessionId, id)
      }
    },
    [sessionId]
  )
  const dragging = useFileDrop(acceptFiles)

  /** 转写结果插入到光标处，并把光标移到插入内容之后 */
  const voice = useVoiceInput((transcript) => {
    const textarea = textareaRef.current
    const current = getDraft(sessionId).text
    const start = textarea?.selectionStart ?? current.length
    const end = textarea?.selectionEnd ?? current.length
    setText(current.slice(0, start) + transcript + current.slice(end))
    requestAnimationFrame(() => {
      textarea?.focus({ preventScroll: true })
      textarea?.setSelectionRange(start + transcript.length, start + transcript.length)
    })
  })

  // 欢迎页导入后会话 ID 不变，不能依赖卸载取消语音；订阅开始事件也覆盖快速完成的导入。
  const cancelVoice = voice.cancel
  const editing = useEditState(state => sessionId !== null && state?.sessionId === sessionId)
  useEffect(() => { if (editing) { textareaRef.current?.blur(); cancelVoice() } }, [editing, cancelVoice])
  useEffect(
    () =>
      useChatStore.subscribe((state, previous) => {
        if (state.importingHistory && !previous.importingHistory) {
          cancelVoice()
        }
      }),
    [cancelVoice]
  )

  // 移动端录音时用频谱替代输入框内容
  const recording = voice.status === 'recording'

  // 排队、上传中或上传失败的附件都留在输入框，全部上传成功后才能发送
  const canSend = !importingHistory && !streaming && !workspaceReading && voice.status === 'idle' && draftReady

  const send = () => {
    if (
      (sessionId !== null && useEditState.getState()?.sessionId === sessionId) ||
      useChatStore.getState().importingHistory ||
      voice.status !== 'idle' || workspaceReading ||
      !prepareDraftMessage(getDraft(sessionId), useUploads.getState().tasks)
    ) {
      return
    }
    // 文本与上传完成态由提交动作读取最新快照，不使用上一次渲染的草稿。
    if (!ensureApiKey() || !sendMessage(sessionId,readTool&&canReadTool,readTool&&canReadTool?workspaceText?.text:undefined,readTool&&canReadTool&&writeTool,readTool&&canReadTool?Object.fromEntries(Object.entries(extensions).filter(([,v])=>v!==undefined)) as HarnessExtensions:undefined)) {
      return
    }
    // A successful send consumes only per-turn secrets/actions in the chat store.
    // The workspace switch and conversation-local read selections stay active.
    setWorkspaceOpen(false)
    setOptionsOpen(false)
    stopReadAloud()
    if (isMobile) {
      textareaRef.current?.blur()
    } else {
      textareaRef.current?.focus()
    }
  }

  return (
    <div className={styles.composerStack}>
      {engine==='harness'&&toolState&&toolState!=='not-used'&&toolLabels[toolState]&&Boolean(currentHarness?.toolName)&&currentHarness?.chatState==='running'&&(streaming||toolState==='awaiting-approval')?<div className="agent-tool-card" data-approval={toolState==='awaiting-approval'} role="status"><strong>{currentHarness?.toolName&& !['read','write','edit'].includes(currentHarness.toolName)?currentHarness.toolName:currentHarness?.toolName==='edit'?'edit':currentHarness?.toolName==='write'?'write':'read'} · {currentHarness?.toolName&& !['read','write','edit'].includes(currentHarness.toolName)?currentHarness.toolPath:currentHarness?.toolName==='edit'?(zh?'修改生成文件':'Edit generated file'):currentHarness?.toolName==='write'?(zh?'生成文本文件':'Generate text file'):currentHarness?.toolPath==='chatdemo-selected-input.txt'?(zh?'已选文本文件':'Selected text file'):currentHarness?.toolPath?.startsWith('documents/')?currentHarness.toolPath:currentHarness?.toolPath==='chatdemo-device-info.txt'?(zh?'设备显示信息':'Device display information'):currentHarness?.toolPath==='chatdemo-knowledge.txt'?(zh?'知识库片段':'Knowledge excerpts'):currentHarness?.toolPath==='chatdemo-output.txt'?(zh?'生成文件':'Generated file'):(zh?'运行环境信息':'Runtime information')}</strong><small>{toolLabels[toolState][zh?0:1]}</small>{toolState==='awaiting-approval'&&currentHarness?.chatState==='running'?<><small>{currentHarness?.toolName==='web_search'?(zh?'向 DeepSeek 官方搜索服务发送下列查询，可能产生独立 API 费用。':'Send this exact query to the official DeepSeek search service; separate API charges may apply.'):currentHarness?.toolName==='web_fetch'?(zh?'允许读取此明确选定的网页，内容将发送给当前模型。':'Fetch this explicitly selected page and send content to the current model.'):currentHarness?.toolName==='glob'||currentHarness?.toolName==='grep'||currentHarness?.toolPath?.startsWith('documents/')?(zh?'在本轮选定文档中执行以下搜索或读取，结果将发送给模型。':'Search or read only selected documents; results go to the model.'):currentHarness?.toolName?.startsWith('mcp__localdata__')?(zh?'允许内置本地 MCP 处理下列数据，结果发送给当前模型。':'Process these arguments in the built-in local MCP; results go to the current model.'):currentHarness?.toolName?.startsWith('mcp__')?(zh?'允许将下列参数发送到所选外部 MCP 服务。':'Send the following arguments to the selected external MCP service.'):currentHarness?.toolName==='skill'?(zh?'允许加载所选 Skill 的完整指令并发送给模型。':'Load the selected skill instructions into the model context.'):currentHarness?.toolName==='bash'?(zh?'通过上游沙箱运行下列明确选定的命令；结果会发送给模型。':'Run the explicitly selected command through the upstream sandbox; results go to the model.'):currentHarness?.toolPath==='chatdemo-device-info.txt'?(zh?'读取明确采集的设备显示信息，并发送给模型。':'Read explicitly collected device display information and send it to the model.'):currentHarness?.toolPath==='chatdemo-knowledge.txt'?(zh?'读取本轮检索的知识库片段，发送给模型。':'Read the selected knowledge excerpts and send them to the model.'):currentHarness?.toolName==='edit'?(zh?'仅修改本轮生成的文件。下方是修改后的完整内容，不会覆盖导入文件。':'Edit only the generated file for this turn. The full resulting text is below. Imported files are unchanged.'):currentHarness?.toolName==='write'?(zh?'将下列完整文本写入新的临时文件，不修改原文件。完成后可在任务记录查看或另存为。':'Create a new temporary file with the full text below. Original files are not modified. View or save the result from task history.'):currentHarness?.toolPath==='chatdemo-selected-input.txt'?(zh?'读取你本轮主动选择的文本副本；允许后文件内容会发送给当前模型 API。':'Read a copy of the text you explicitly selected this turn; approval sends its content to the current model API.'):currentHarness?.toolPath==='chatdemo-output.txt'?(zh?'读取本轮生成文件；允许后发送结果给当前模型 API。':'Read this turn’s generated file and send the result to the model API after approval.'):(zh?'读取本轮临时运行环境文件，包含 Node 版本、平台及架构；允许后结果会发送给当前模型 API。':'Read this turn’s temporary runtime file (Node version, platform, architecture); approval sends the result to the model API.')}</small>{(currentHarness?.toolName==='write'||currentHarness?.toolName==='edit'||currentHarness?.toolName==='bash'||currentHarness?.toolName==='web_search'||currentHarness?.toolName==='glob'||currentHarness?.toolName==='grep'||currentHarness?.toolPath?.startsWith('documents/')||currentHarness?.toolName?.startsWith('mcp__'))?<pre className={styles.toolPreview}>{currentHarness.toolPreview??''}</pre>:null}<div><button type="button" disabled={approvalBusy} onClick={()=>void approve(false)}>{zh?'拒绝':'Reject'}</button><button type="button" disabled={approvalBusy} onClick={()=>void approve(true)}>{zh?'允许一次':'Allow once'}</button></div></>:null}</div>:null}
      {android?<div className={styles.statusBar}>
        <button type="button" className="agent-engine-pill" disabled={allStreaming||importingHistory||Boolean(harness?.busy)}
          aria-label={zh?'切换聊天引擎':'Switch chat engine'}
          onClick={()=>{if(engine==='harness'){setChatEngine('direct');return}
            if(!harness?.bundled||harness.runtimeState!=='smoke-passed'||provider.mode==='deepseek'||provider.deliveryMode==='buffered'){
              showToast(zh?'请先完成 Harness 自测并选择兼容 SSE API':'Complete Harness check and select an SSE-compatible API');openSettings('harness');return}
            setChatEngine('harness')
          }}>{engine==='harness'?'Agent ▾':zh?'聊天 ▾':'Chat ▾'}</button>
        <span role="status">{engine==='harness'?(streaming?(toolState==='awaiting-approval'?(zh?'待确认':'Approval'):(zh?'正在生成':'Generating')):currentHarness?.sessionKind==='resumed'?(zh?'已恢复':'Resumed'):currentHarness?.sessionKind==='created'?(zh?'已连接':'Connected'):(zh?'就绪':'Ready')):(zh?'普通聊天':'Direct chat')}</span>
        {canReadTool?<button disabled={allStreaming||importingHistory} type="button" className="agent-engine-pill" aria-pressed={readTool} onClick={()=>setWorkspaceOpen(true)}>{readTool?(zh?'工作区开启':'Workspace on'):(zh?'工作区关闭':'Workspace off')}</button>:null}
        {android&&engine==='harness'&&readTool&&!canReadTool?<small role="status">{zh?'工作区暂不可用（开关保留）':'Workspace paused (setting retained)'}</small>:null}
        {engine==='harness'?<HarnessTaskHistory key={sessionId??'new'} conversationId={sessionId??''} zh={zh} workspaceAvailable={canReadTool&&!allStreaming&&!importingHistory} onWorkspace={()=>setWorkspaceOpen(true)}/>:null}
        {android&&(sessionId!==null||isMobile)?<Mascot state={engine==='harness'&&currentHarness?.chatState==='running'&&toolState==='awaiting-approval'?'waiting':streaming?(engine==='harness'&&currentHarness?.chatActivity==='thinking'?'thinking':'working'):engine==='harness'&&recentMascot&&currentHarness?.chatState==='done'?'done':engine==='harness'&&recentMascot&&currentHarness?.chatState==='error'?'error':'idle'} compact/>:null}
      </div>:null}
    <div
      className={clsx(styles.wrapper, sessionId === null ? styles.home : styles.session)} data-options={optionsOpen} data-compact={isMobile}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          textareaRef.current?.focus({ preventScroll: true })
        }
      }}
    >
      {workspaceOpen&&canReadTool&&!allStreaming?<Modal title={zh?'工作区与权限':'Workspace and permissions'} closable onClose={()=>setWorkspaceOpen(false)} mainClassName={styles.workspacePanel}>
        <label className={styles.workspaceOption}><input type="checkbox" checked={readTool} onChange={e=>{const enabled=e.currentTarget.checked;if(!enabled){clearWorkspace();clearWorkspaceSession()}setReadTool(enabled)}}/><span><strong>{zh?'工作区':'Workspace'}</strong><small>{zh?'开关持续生效，直到手动关闭；每轮最多4或8次工具调用，每次操作仍需要批准。':'Stays enabled until turned off. Choose 4 or 8 calls per turn; each action requires approval.'}</small></span></label>
        {readTool?<><label className={styles.workspaceOption}><input type="checkbox" checked={writeTool} onChange={e=>{if(e.currentTarget.checked&&extensions.shellCommand&&!shellCommands.some(c=>c===extensions.shellCommand)){showToast(zh?'自定义 Shell 仅支持只读工作区':'Custom Shell requires read-only workspace');return}setWriteTool(e.currentTarget.checked);if(!e.currentTarget.checked)setExtensions(prev=>({...prev,outputSeed:undefined}))}}/><span><strong>{zh?'工作区内修改（文本产物）':'Edit workspace text output'}</strong><small>{zh?'仅限本轮独立文本产物；不修改手机上的原文件。':'Only this turn’s independent text output; original files are unchanged.'}</small></span></label>
        <div className={styles.workspaceOption}><span><strong>{zh?'导入文本副本':'Import a text copy'}</strong><small>{zh?'UTF-8，最多 8 KiB。每次读取仍需批准。':'UTF-8, up to 8 KiB. Each read still requires approval.'}</small>{workspaceText?<span className={styles.workspaceName} title={workspaceText.name}>{workspaceText.name}</span>:null}</span><button type="button" className="agent-engine-pill" disabled={workspaceReading} onClick={()=>workspacePicker.current?.click()}>{workspaceReading?(zh?'读取中':'Reading'):(zh?'选择':'Choose')}</button>{workspaceText?<button type="button" className="agent-engine-pill" onClick={clearWorkspace} aria-label={zh?'移除文件':'Remove file'}>×</button>:null}</div>
        <input type="file" hidden ref={workspacePicker} accept=".txt,.md,.csv,.json,.log,.py,.js,.ts,.yaml,.yml,text/*,application/json" onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)void selectWorkspace(file)}}/></>:null}
        {readTool?<HarnessExtensionsPanel zh={zh} query={text} shellVerified={currentHarness?.shellCheck==='verified'} value={extensions} onChange={v=>{if((v.mcpBearer||v.researchKey)&&v.shellCommand){showToast(zh?'认证联网工具与 Shell 不可同轮使用':'Authenticated network tools and Shell cannot run in the same turn');return}if(writeTool&&v.shellCommand&&!shellCommands.some(c=>c===v.shellCommand)){showToast(zh?'请先关闭生成与修改权限':'Disable output editing first');return}if(v.outputSeed!==undefined&&!writeTool){showToast(zh?'请先允许生成与修改产物':'Enable output editing first');return}setExtensions(v)}}/>:null}
        <button type="button" className="agent-engine-pill" onClick={()=>setWorkspaceOpen(false)}>{zh?'确定':'Done'}</button>
      </Modal>:null}
      {android&&engine==='harness'&&text.trim()==='/'&&!allStreaming?<div className={styles.commandMenu}><small>{zh?'本地快捷指令（选择后不会发送给模型）':'Local shortcuts (select without sending to model)'}</small><button type="button" disabled={!canReadTool||importingHistory} onClick={()=>{setText('');setWorkspaceOpen(true)}}>/workspace · {zh?'工作区':'Workspace'}</button><button type="button" onClick={()=>{setText('');openSettings('harness')}}>/engine · {zh?'本机引擎':'Local engine'}</button><button type="button" onClick={()=>{setText('');openSettings('storage')}}>/storage · {zh?'存储管理':'Storage'}</button></div>:null}
      <DraftAttachments items={attachments} onRetry={retryFile} onRemove={removeFile} />
      {isMobile?<button type="button" className={styles.optionsTrigger} aria-label={zh?'输入工具':'Composer tools'} aria-expanded={optionsOpen} onClick={()=>setOptionsOpen(v=>!v)}><svg width="23" height="23" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 12h14M12 5v14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/></svg></button>:null}
      <div ref={textareaWrapRef} className={styles.textareaWrapper}>
        <textarea
          ref={textareaRef}
          className={clsx(styles.textarea, recording && isMobile && styles.textareaHidden)}
          placeholder={t('chatInputPlaceholderChat')}
          rows={isMobile?1:2}
          // 移动端不自动聚焦，避免一打开就弹出键盘
          autoFocus={!isMobile}
          disabled={importingHistory}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onMouseDown={(event) => {
            // 首次点击时手动聚焦，避免 Safari 把整个页面滚到输入框位置。
            if (isMobile && event.button === 0 && document.activeElement !== event.currentTarget) {
              event.preventDefault()
              event.currentTarget.focus({ preventScroll: true })
            }
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              send()
            }
          }}
          onPaste={(event) => {
            const files = Array.from(event.clipboardData.files)
            if (files.length > 0) {
              event.preventDefault()
              acceptFiles(files)
            }
          }}
        />
        {recording && isMobile ? <Spectrum getAnalyser={voice.getAnalyser} /> : null}
        <div ref={mirrorRef} className={styles.mirror} aria-hidden>
          {`${text}\n`}
        </div>
      </div>
      <div ref={stageRef} className={styles.functionRow + ' lens-stage'}>
        <canvas ref={canvasRef} className="lens-canvas" hidden aria-hidden="true" />
        {/* 深度思考 / 智能搜索开关，tooltip 在按钮上方 */}
        <div ref={togglesRef} className={styles.toggles}>
          {nativeTools&&isMobile?<button type="button" className={styles.toggle} disabled={importingHistory} onClick={()=>ensureApiKey()&&fileInputRef.current?.click()}><IconPaperclipOutline16/><span>{t('uploadFile')}</span></button>:null}
          <Tooltip content={t('deactivatedThinkTooltip')}>
            <button
              type="button"
              data-glass="small"
              className={clsx(styles.toggle, canThink && thinking && styles.selected)}
              aria-label={t('thinkingSwitch')}
              aria-pressed={canThink && thinking}
              onClick={() => {
                if (!canThink) {
                  showToast(zh ? '请先配置该模型的深度思考协议' : 'Configure the reasoning protocol first')
                  openSettings('data')
                } else setThinking(!thinking)
              }}
            >
              <IconThinkOutline14 />
              <span className={styles.toggleLabel}>{t('thinkingSwitch')}</span>
            </button>
          </Tooltip>
          <Tooltip content={t('deactivatedSearchTooltip')}>
            <button
              type="button"
              data-glass="small"
              className={clsx(styles.toggle, canSearch && search && styles.selected)}
              aria-label={t('search')}
              aria-pressed={canSearch && search}
              onClick={() => {
                if (!canSearch) {
                  showToast(engine==='harness'?(zh?'Harness 当前仅支持已配置的 OpenAI 原生联网搜索；多轮 Agent 检索尚未开放':'Harness currently supports configured OpenAI native web search; multi-step Agent search is not enabled'):(zh ? '请先配置该模型支持的联网搜索协议' : 'Configure a supported web search protocol first'))
                  openSettings('data')
                } else setSearch(!search)
              }}
            >
              <IconGlobeLanguageOutline14 />
              <span className={styles.toggleLabel}>{t('search')}</span>
            </button>
          </Tooltip>
        </div>
        <div className={styles.right}>
          {nativeTools ? <VoiceButton
            status={voice.status}
            disabled={!voice.available}
            seconds={voice.seconds}
            onClick={() => {
              if (
                voice.status !== 'idle' ||
                (!useChatStore.getState().importingHistory && ensureApiKey())
              ) {
                void voice.toggle()
              }
            }}
          /> : null}
          {nativeTools && !isMobile ? <IconButton
            size="m"
            tone="primary"
            icon={isMobile ? <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeWidth="1.6"/><path d="M7.5 12h9M12 7.5v9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/></svg> : <IconPaperclipOutline16 />}
            tooltip={t('uploadFile')}
            disabled={importingHistory}
            onClick={() => ensureApiKey() && fileInputRef.current?.click()}
          /> : null}
          <input
            ref={fileInputRef}
            type="file"
            multiple
            hidden
            accept={ACCEPT}
            onChange={(event) => {
              acceptFiles(Array.from(event.target.files ?? []))
              event.target.value = ''
            }}
          />
          <button type="button"
            className={clsx(styles.sendButton,!streaming&&!canSend&&styles.disabled)}
            aria-label={streaming?t('chatInputStopButtonTooltip'):t('send')}
            aria-disabled={!streaming&&!canSend}
            disabled={!streaming&&!canSend}
            onClick={()=>{if(streaming&&sessionId){stopReadAloud();stopReply(sessionId)}else send()}}>
            <span key={streaming?'stop':'send'} className={styles.actionGlyph}>{streaming?<IconStopFill16/>:<IconSendOutline16/>}</span>
          </button>
        </div>
      </div>
      {dragging ? <DragMask /> : null}
    </div>
    </div>
  )
}
