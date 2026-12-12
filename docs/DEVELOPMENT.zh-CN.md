# Android Agent 工作站｜全量开发、架构与交接手册

> 更新日期：2026-12-12。代码核对基线：`c4d7e3083326c1ad54b52ce4ff908331c8d456c9`，应用版本 v0.0.38（集成测试版）。**下一阶段以 [DSH Go 操作参考与 Agent 架构重构方案](DSH-GO-AGENT-REDESIGN.zh-CN.md) 为执行主线**；早期章节及历史记录保留各自时间点证据，不代表最新功能状态。本文件为后续开发的主交接入口；历史版本逐条记录原样保存在 [DEVELOPMENT.history-through-0.0.36.md](DEVELOPMENT.history-through-0.0.36.md)。本文中的“已实现”“CI 通过”“用户真机验证”分别表示不同证据等级，不能相互替代。

## 0. 接续摘要（新会话必读）

- 项目是 **chat-demo-deepseek-android，不是 Kiko AI**。仓库：https://github.com/xbu080675-creator/chat-demo-deepseek-android 。稳定分支 main；开发分支 integration/harness-android。不得擅自合并 main 或发布稳定 Release。
- 用户明确要求完整移植上游 Harness，不重复开发已存在的 Agent 内核。**最新交付策略：边开发边应用真机测试，完成一个可用的功能模块即提供签名测试 APK，不再等待大版本齐活。** 此要求覆盖早期集中交付约定；历史记录保留原样。当前手机已能执行真实 Harness 文本聊天；**完整 Agent 工具体系尚未完成**。
- 固定运行时已经通过用户设备测试：Ubuntu ARM64 + PRoot/loader + Node + 完整 DSH CLI/SDK。更新 APP 不应重新解压同一运行时，保持原签名、包名、API 档案、聊天历史及用户美化设置。不要要求卸载或清空数据。
- 当前功能：普通聊天/Harness 双引擎；多 API 档案、原生 vault、真实 SSE、停止、后台生成；v0.0.35 实装上游原生会话恢复、用量/结束原因、实验性思考与原生联网搜索、前台服务和快捷切换。v0.0.36 重构设置中心与吉祥物资源层。
- 用户强调大肥鱼是系统吉祥物，**与角色卡完全独立**。前端改为参考 DSH Go 录屏的现代全面屏工作站设计语言；软立体/果冻降为局部材质与反馈，以阅读、信息密度、跟手及功能为先。兼容 DSH Go 美术资源格式，不复制其专属美术、品牌或 AGPL 源码。
- Harness 功能完善后再正式进入角色卡（酒馆生态）；两套系统独立运行、按用户授权双向联动：角色可委托 Harness 执行任务，也可感知用户主动发起的 Harness 任务状态并以角色身份回应，不强制绑定角色或 Agent 模式。完整多模态长期后置，但普通图片读取、OCR、文档读取可作为单独工具适配。不要把长期后置误解成禁止读取图片或文档。
- 当前首要工作：从受限单轮工具试验升级为持续工作区、自主工具发现及编排、会话级权限与真实执行事件。用户四段 DSH Go 录屏（约16分钟）已逐段抽样核对，重构设计见专文。不是照搬无限制权限，也不是重写上游 Agent 内核。三视图已经移除，不能再当 UI 展示素材。
- 最新事实：e93e62f 三项 CI 通过，用户真机真实 read 获批后返回 Node v24.22.3 / Linux / arm64；第03跨任务编辑、第04多文件读取失败，其他专项未报告结果。后续 7199e25 与 c4d7e30 Android CI 通过，包含路径兼容、14项离线验收与常驻开关；未收到修复后的真机结果。Shell 仍未证明 Android 安全隔离。不得把这些 CI 等同于整机通过。
- 全量开发文档与代码并行维护；每次提交记录真实证据、剩余缺口、测试和构建链接。不得以计划代替成果。

## 0.1 新开发路线（四段录屏复盘后的决策）

以原生实际能力和可验证权限为基础，用户只提出任务目标；SDK 自主选择已注册工具，不要求用户填写每个函数和文件别名。按 P0/P1 依赖顺序逐个形成可运行、可安装的纵向闭环，逐批真机交付与验收，不等 P0/P1 全部完成。使用新方案中的工程边界、验收矩阵及保留/后置清单；不得沿用早期“单轮手工配置工具”作为最终设计。酒馆与伙伴功能的语义独立于 Harness，完整多模态仍长期后置。

## 1. 产品定位与路线

本项目从 MIT DeepSeek chat-demo 的轻量第三方聊天客户端发展为在 Android 手机上承载完整 Agent 运行环境的工作站。模型推理目前主要由用户所选 API 完成；本地运行的是 Harness，而不是声称手机内运行完整大型模型。普通直接 API 聊天保持独立、可切换、不会因 Harness 未启动而不可用。

三个独立扩展方向：
1. Harness 插件/Skills/MCP：工具、工作流、实际任务。
2. 角色卡/世界书：人格、剧情和记忆（后续）；可独立聊天，也可通过受控任务桥委托 Harness、订阅授权范围内的任务事件。Harness 同样可无角色独立使用。
3. DSH Go 兼容的声明式美术资源包：仅外观，独立于模型、API、角色与权限。

架构分层：
```text
UI / React + TypeScript + WebView
  聊天、设置、Markdown、状态卡片、主题、吉祥物
  应用服务：历史、API profile、账单、资源包、任务适配
    ├─ 普通聊天 -> Android 原生 HTTPS 或既有 Web API
    └─ Harness -> Capacitor start/poll/cancel -> 原生 SDK bridge
                    ├─ Android Keystore vault / 一次性 loopback relay
                    ├─ 原生前台服务 / 进程管理
                    └─ Android PIE PRoot / loader
                         -> 私有 Ubuntu/glibc ARM64 rootfs
                         -> Node + 完整 DSH CLI / SDK
                         -> 派生 SDK 会话镜像
未来：受控工作空间、审批、工具 broker、MCP/Skills、任务 journal
```
PRoot 是 Linux 用户空间兼容机制，不是强安全沙箱。安装了完整上游包不代表 APP 开放了包内所有能力。工具、文件、设备与网络权限必须独立约束。

## 2. 版本及证据基线

| 版本 | 主要内容 | 已知证据与限制 |
|---|---|---|
| 0.0.7–0.0.20 | 聊天客户端基础 | 详细历史见 android-wrapper/README.md |
| 0.0.21–0.0.24 | 后台服务、多 API、价格、只读账单、更新与稳定性 | 既有实现，后续升级需回归 |
| 0.0.25–0.0.26 | 果冻 UI、Lens、跟手反转 | 手势自动化；设备体验需回归 |
| 0.0.27–0.0.29 | 上游映射、Linux SDK/ARM64 构建、Shizuku、固定签名 | 0.0.29 用户 Android SDK36 ARM64、Shizuku UID2000 授权成功；不等于设备命令可执行 |
| 0.0.30 | 完整 guest、PRoot/loader、安装器 | 构建历经 Gradle 配置、Maven 429 等修复；设备 AccessDeniedException |
| 0.0.31 | 硬链接改为已校验的普通文件复制 | 用户真机本地双协议自测通过；Android SELinux 硬链接限制为推断原因，不是确证日志 |
| 0.0.32 | Android Keystore vault、真实 SDK API 探针 | 用户明确反馈最终测试成功（最终成功截图未保存） |
| 0.0.33 | 固定 guest、独立桥接及自测 receipt | 用户明确反馈无问题，作为免重装运行时复用基线 |
| 0.0.34 | 主聊天真实 SDK 文本、流式、多轮上下文、停止 | 用户确认多轮计算、数学/代码/Mermaid、切 APP/锁屏继续生成、清后台停止、手动停止均通过本轮验收 |
| 0.0.35 | 原生 session resume、模型推理/原生搜索、真实用量、前台服务、输入区快捷入口、初版吉祥物 | 上游 Linux 跨进程恢复 fixture 通过；APK CI 成功；用户截图证明页面打开、输入区 Harness 模式可见，同时发现白底三视图错误；不能推断原生恢复、实际搜索与用量全通过 |
| 0.0.36 | 七类设置、API 表单折叠、透明动画与 DSH Go 格式资源包 | 45 项测试和前端编译通过；首次构建缺 ffprobe，已修复；修复构建运行时、前端、动画依赖及透明素材转换均通过，签名 APK 与真机仍待确认 |

关键构建：
- v0.0.32 固定 guest：[48704723610](https://github.com/xbu080675-creator/chat-demo-deepseek-android/actions/runs/48704723610)
- v0.0.34：[48716331766](https://github.com/xbu080675-creator/chat-demo-deepseek-android/actions/runs/48716331766)
- v0.0.35 [SDK fixture](https://github.com/xbu080675-creator/chat-demo-deepseek-android/actions/runs/48722885319)，[成功 APK CI](https://github.com/xbu080675-creator/chat-demo-deepseek-android/actions/runs/48723262095)，提交 cb06d6848484457895f1edc9bfd646e6dc0caf83。
- v0.0.36 [首轮失败](https://github.com/xbu080675-creator/chat-demo-deepseek-android/actions/runs/48727078874)（4a39366905a59989075dff24e109caec706c11da）；[修复构建](https://github.com/xbu080675-creator/chat-demo-deepseek-android/actions/runs/48728246128)（1538a6900520203cc60d1d155a43e1255b6d759c）。本文编写时，修复构建已进入原生组件阶段，不将其标成最终成功。
- 0.0.34 长文生成至第16项的原因不确定：清后台中止或2048输出请求上限，旧版无实际 finish reason。不得推断长时间后台不死、强停可恢复。

## 3. 当前能力矩阵

| 模块 | 当前状态 | 未完成/验收 |
|---|---|---|
| 普通聊天、多会话、历史分支、编辑、重生成 | 已有 | 升级及多并发回归 |
| 多 profile、模型发现/手填、OpenAI/Anthropic、DeepSeek 专有接口 | 已有 | 各网关实际兼容 |
| SSE、JSON buffered 本地播放 | 普通聊天已实现；Harness 仅 SSE | 不混淆真实流式与动画 |
| Markdown/KaTeX/Mermaid/代码行号/精确复制 | 已有；0.0.34 部分真机通过 | 长文/复杂公式/低端机 |
| Keystore 原生 vault | 已有 | 全 profile 无损、故障和恢复边界 |
| 完整本地 guest/安装/复用 | 已真机验证基本路径 | 旧包清理、长期资产保存、完整重验 |
| Harness 文本桥接 | 已真机验证基本路径 | 并发、各种中转站、进程死亡 |
| 原生 SDK 会话恢复 | 已实现、Linux fixture 通过 | Android 多轮恢复及分支/删除回归 |
| 真正用量/结束原因 | 已接入供应商回传 | 真实网关字段及缺失数据 |
| 深度思考 | 实验适配已配置协议 | 真实模型兼容；无回传不伪造 |
| 原生联网搜索 | 实验 OpenAI web_search_options | 当前供应商须支持；真实引用待验 |
| 多轮 Agent 深度搜索 | 未完成 | 搜索工具、网页读取、预算、真实来源 |
| 前台服务及任务通知 | 已接入 | 0.0.35+ 系统级行为及中断恢复 |
| Shizuku | 状态、请求授权已实现 | 未开放设备命令 |
| ADB | 未完成 | 配对、授权、撤销、连接管理 |
| 工具、审批、工作空间 | v0.0.37 首个受限 SDK read、单次批准 UI 已提交，Linux SDK fixture 通过 | Android 原生审批验收；通用文件/工作区与持久事件仍未开放 |
| MCP/Skills/插件 | 完整包存在不等于接入 | 管理、安装、权限、事件 |
| 分类设置及美术包 | v0.0.36 已提交，CI 前端和透明转换通过 | 真机渲染、导入、持久化、还原 |
| 启动液态光球、完整侧栏/任务中心 | 未完整实现 | 真实状态驱动及手势 |
| 角色卡/世界书/角色记忆 | 规划，Harness 后 | 不提前混入吉祥物系统 |
| 图片及文档读取 | 独立工具规划 | SAF、解析、能力匹配 |
| 完整多模态 | 长期后置 | 无承诺日期 |

## 4. 仓库目录与维护入口

| 路径 | 用途 |
|---|---|
| src/app/ | 主题、布局、viewport、overlay 返回栈及跟手手势 |
| src/components/chatInput/ | 输入区、引擎快捷切换、思考/搜索控制 |
| src/components/session/、sider/ | 会话、欢迎页、侧栏 |
| src/components/settings/ | 设置中心、ProviderSettings、HarnessSettings、DeviceAccessSettings、AppearanceSettings、UpdateSettings |
| src/components/mascot/ | 独立吉祥物、Canvas 精灵图播放器 |
| src/services/settings.ts | API profile、主题/语言、引擎及 vault 迁移相关状态 |
| src/services/api/ | API 协议、SSE、模型发现、账单、真实使用量 |
| src/services/chat/ | 历史、分支、IndexedDB、生成状态、备份 |
| src/services/harness/ | provider 映射、platform、device、chat 桥接 |
| src/services/mascotPack.ts | schema 1 解析、ZIP、PNG 边界校验、独立 IndexedDB |
| src/services/updates.ts | APP_VERSION 和稳定 Release 检查 |
| src/vendor/lens/ | 固定 MIT 光学渲染组件 |
| android-wrapper/configure.py | 生成 Capacitor Android 工程、注册原生插件、manifest、Gradle |
| android-wrapper/ChatDemoHarnessPlugin.java | 安装、启动、自测、请求、原生 session 镜像、状态与取消 |
| android-wrapper/HarnessProviderProbe.java | 限定原生 HTTPS relay、真实 API 参数及事件过滤 |
| android-wrapper/ApiKeyVault.java、ChatDemoVaultPlugin.java | AES-GCM 加密 vault 与原生桥接 |
| android-wrapper/ChatDemoChatPlugin.java、Models、Billing、Device | 普通聊天、模型、账单、Shizuku 桥接 |
| android-wrapper/GenerationForegroundService.java | 活跃生成保护、通知、取消 |
| android-wrapper/RuntimeFiles.java | 安全文件复制与校验 |
| android-wrapper/harness/ | upstream.json、runtime-pin.json、候选构建、归档、SDK fixture、real-probe.mjs |
| assets/mascot/ | source.json、ATTRIBUTION.md、LICENSE.txt |
| scripts/fetch-mascot.py | 构建期下载、验证、透明 WebM 转 PNG 精灵图 |
| tests/ | Node 回归测试；Android host JVM/SDK fixture 另见 workflow |
| .github/workflows/ | SDK、候选 runtime、APK、固定签名 CI |

## 5. 基础聊天、API 档案与数据

包名 `io.github.xbu080675.chatdemo` 与原签名是长期契约。既有聊天、消息分支、草稿、API profile ID、价格及本地存储不可因 UI 变化清空。每个 profile 独立保存名称、协议、endpoint、model、Key、模型列表缓存、价格与能力参数。生成或上传时禁止切换档案。配置支持 OpenAI Chat Completions、Anthropic Messages、DeepSeek 专有扩展；专有接口不能假定可直接映射 Harness。

普通 SSE 网络接收不受逐字动画影响；JSON buffered 为完整接收后的本地播放，不宣传实时生成。保留思考/正文门控、折叠、停止、部分输出、编辑分支、滚动、精确复制及无障碍。代码复制不包含显示行号，数学 LaTeX 用 KaTeX 真实渲染，Mermaid 用真实解析。未配置能力时清楚提示，不自动重发付费请求。

用量/费用：只统计服务商真实回传及可验证的派生字段；缓存输入、写入、reasoning token 不重复计算；价格每百万 token，用户自填汇率、请求时价格快照；缺失字段不能当零。New API/One API、OpenRouter 可选只读账单适配，仅手动查询当前配置的合法 origin、固定接口、原 profile 与实际 generation ID；不根据时间/金额猜账单，不访问管理员接口。Harness 本地 request ID 不是网关 generation ID，不用于查询账单。

## 6. 凭据、安全迁移与权限契约

- v0.0.32 起 Android 原生 `ApiKeyVault` 使用 Android Keystore AES-256-GCM、随机 IV、128-bit tag、AtomicFile；完整记录存 `noBackupFilesDir/api-profiles.v1.enc`。保留既有加密格式、AAD、alias、magic；禁止混入其他实验 vault 格式。当前 alias `chatdemo.api.profiles.aes.v1`，magic 0x43445631，AAD `io.github.xbu080675.chatdemo:api-profiles:v1`。
- APP 启动先 load/migrate：读取 legacy `chat-demo:api-profile-state-v1` / `chat-demo:api-key`，成功原生保存并读回核对后才逻辑删除。现有加密记录优先；失败不清空、不静默退回明文。新增/修改/删除/切换等以原生提交成功为准。
- 此为静态加密，不等于所有内存明文都已消失：普通聊天及现有 WebView 状态仍需要解密后的临时字符串；不保证硬件背书、Root 对抗、物理擦除、换机恢复或生物识别。浏览器保持其独立兼容存储。卸载、清数据、密钥丢失可能必须重新录入；不要降级到不识别 vault 的旧版本。
- 真 Harness 请求由 Android 从当前 vault active profile 读取并核对 id/base URL/protocol/model。实际 Key 不主动写入 guest、命令行、日志或 SDK home；通过一次性随机 256-bit token 的 127.0.0.1 relay，固定 HTTPS 路由、关闭重定向和自动重试、限大小/超时。PRoot 不构成安全隔离，因此不以“没传 key”当成任意执行安全保证。
- 用户数据及密钥不得写进诊断、CI、聊天历史导出、第三方资源包或 GitHub。真实 API 测试始终明确确认并可能产生费用；启动、自测、恢复、美术预览不得发付费请求。

## 7. 固定 Harness 运行时与升级

### 7.1 上游及供应链

| 项目 | 当前固定值 |
|---|---|
| 上游 | https://github.com/deepseek-ai/deepseek-harness |
| 上游源提交 | da0d9842537f4ce472691d53ad9467eaa5a0b0a8 |
| CLI / SDK | @deepseek-ai/dsh、@deepseek-ai/dsh-sdk-client 0.2.3-alpha.4 |
| Node / Linux | 24.22.3 / Ubuntu 24.04 ARM64 |
| 固定 generation | arm64-ubuntu24-dsh0.2.3-alpha.4-node24.22.3-r1 |
| guest 来源 | run 48704723610，artifact 16482399961，full-arm64-guest |
| guest 源提交 | b3f8d2f5773cdaaf4001811f0bf71b1906598707 |
| manifest SHA-256 | 6ea01daa306b1aad94458e023520e6d360c2e6b1c6d6ee0135f89c6d696d05d9 |
| PRoot 构建参考 | sorsama/dsh-mobile-runtime e5112e158954aea64ee542823bff1876f34abbd3，MIT |
| PRoot / talloc / NDK | Termux PRoot 52d65a4dc140ca554d241a1438ddd4f6b00c9813、talloc 2.5.0、NDK 28.2.13676358 API26 |

运行时仅 arm64-v8a / Android 8+；普通 APP minSDK24。NDK 产物校验 16KB ELF 对齐。上游与运行时实际 pins 以 upstream.json/runtime-pin.json 及构建证据为准；upstream.json 中历史 androidRuntime 字段不作为设备安装状态。源代码、GPL/LGPL 对应源码、MIT 许可、锁与 provenance 需保留，正式分发前做完整许可/SBOM 审核。参考 DSH Go 的架构，不复制 AGPL 实现。Linux 候选构建不是 Android 真机验证，不以 npm 顶层版本固定替代完整依赖锁。

### 7.2 安装及复用

完整 Linux guest 经过 manifest、逐文件摘要、大小、安全路径、虚拟根链接、模式归一化；剔除宿主 pseudo-files 等。安全解包到应用私有 no-backup staging，普通文件先于链接，硬链接改为校验后的副本（Android SELinux 兼容）；校验关键文件、空间、原子激活。当前已安装根目录为 `noBackupFilesDir/harness-bundles/v2-<manifest>/rootfs`，由完成标记和必需文件识别。保留旧版本，不自动删除用户数据或运行时。安装中断/旧 staging 清理、全量复验、回滚 UI 仍有待完善。

从 v0.0.33 起 APK CI 按精确 manifest cache 或固定 Actions artifact 恢复原 guest 并核对 checksum/manifest；缺失则 fail closed，不静默构建另一个包。桥接脚本由签名 APK 单独打包，每次运行拷贝到临时目录并 bind 到 guest。更新 APP UI/bridge 不重新解压同 guest；桥接、loader、OS fingerprint 变化时可自动重跑无密钥的离线自测。receipt 绑定 guest manifest、bridge、launcher、系统 fingerprint，是历史自测结果，不表示 SDK 常驻、完整文件重验或真实 API 一直健康。

当前 APK 仍为数百 MB 的完整包；免重解压不等于增量下载。后续建立长期内容寻址资产存储（Actions artifacts/cache 可能过期）、独立引擎包、可验证更新与回滚；原有签名和数据不变。清旧 guest 需明确列出占用及确认，不动现用 runtime 和 workspace。

### 7.3 自测及日志

离线本地双协议 fixture 启动实际 SDK，使用合成 token 和固定响应，不向外网模型发请求；设置显示真实阶段/字节进度。原生 API 探针仅在用户确认后发送短问候（最多请求128输出 token，费用依服务商实际规则），不发送聊天历史。通过要求实际 SDK 文本及原生 relay 成功。取消为受监管的进程终止；系统杀进程、子进程清理、安装异常、长期后台需真机验证。诊断仅阶段和脱敏错误；不要上传真实 Key、请求正文、用户文件。

## 8. SDK 主聊天、持久会话、搜索及后台

### 8.1 实际调用路径

`src/services/harness/chat.ts` -> Capacitor `startChat/pollChat/cancelChat` -> `ChatDemoHarnessPlugin` -> `HarnessProviderProbe` + PRoot `real-probe.mjs` -> 完整上游 SDK。

当前为单 Harness 活跃请求；每轮启动独立 SDK 子进程，原生 relay 最多一次模型 POST，SSE-only，输出请求上限 2048 token，输入 UTF-8 128 KiB，SDK 模型 contextWindow 配置 8192（供应商实际限制不同）。通过随机 request ID、有界文本缓冲与轮询适配原 UI 的消息事件。最终 SDK answer 与累计文本一致才成功；错误与停止保留已接收正文，不回退普通聊天、不自动重试，不假造 token。当前原生 relay 持续拒绝工具声明、函数/工具调用事件；审批默认拒绝。不能把纯文本工作模式称为完整工具 Agent。

### 8.2 原生会话恢复（v0.0.35）

本地会话 ID 传 native，镜像存 `noBackupFilesDir/harness-sessions-v1/<conversation ID SHA-256>`；guest 固定 bind 路径，保存 SDK home、workspace（内部派生目录，并非用户工作区）与 accepted-session.json。成功回合保存上游 session ID 与路由/可见历史摘要；下一轮只有历史和 route 完全匹配才用实际 `resumeSession(savedId)`，否则重建派生 SDK 会话。旧本地历史仍为 UI 权威。用户编辑、重生成、换 API/模型、取消或中断不得错续隐藏分支；运行前失效旧 accepted 记录，成功后原子写入。不在内部 SDK workspace 存用户原始文件。会话和历史删除同步清除对应镜像，等待活跃请求退出。应用重启后的 SDK 恢复、历史导入替换及异常删除回归仍须设备确认。

输入区“SDK 会话已创建/已恢复”由实际 SDK 成功标记和当前会话 ID 决定；不是单纯重放历史，也不是持续运行同一进程。Linux fixture 已验证跨进程 resume；Android 真机持久化与所有分支情况未确认。SDK 的上游完整 JSON-RPC 通知、任务 journal 和工具审批尚未连通。

### 8.3 深度思考、原生联网、深度搜索

三种能力独立：
- 深度思考：模型供应商支持的 reasoning_effort、thinking enabled、Anthropic budget/adaptive 等配置；桥接合法回传的 reasoning/摘要字段，真实显示，不伪造、不宣称所有模型支持。
- 原生联网：当前 Harness 实验支持配置为 openai-web 的 OpenAI Chat Completions web_search_options；服务端实际支持才有效。读取返回的 annotations/citations；不等于支持 Anthropic 工具式搜索，不等于 Agent 自主检索。
- 多轮深度搜索：尚未开放。必须接入可控搜索/网页读取工具，真实迭代、多来源核对、引用、请求/费用预算、超时、停止、进度和失败。网页内容当作不可信数据，不得由网页指令提升工具权限。
- provider usage/finish reason 真实回传才显示；缺失未知，不能默认零或伪造停止原因。实际用量、缓存、思考及引用需多种真实网关验收。普通聊天原有思考、联网功能保持独立。

### 8.4 后台、任务和中断

v0.0.34 用户实测切 APP/锁屏仍生成、清后台停止、手动停止正常。v0.0.35 接入既有 GenerationForegroundService 管理 Harness 生成通知和取消。厂商限制、系统杀进程、强停、重启仍可能中断；无无限保活保证。未来持久任务 journal 应有 queued/running/waiting-approval/completed/failed/cancelled/interrupted 状态、增量事件、原子 checkpoint、明确恢复策略，禁止自动重放有副作用或付费请求。通知、任务状态、停止和大肥鱼必须由真实事件驱动。

## 9. 前端信息架构、设置与交互

用户要求按“大 APP / Agent 平台”设计，不沿用轻量客户端的长表单。果冻/软立体方向参考 Lens：https://github.com/ruiqichenbiec/design-systems ，固定 MIT 模块提交 7a424c93b9be13cf835b91ea67495fec2ec0584e；局部光学渲染使用合成光场，不捕获聊天数据。优先可读性，静态 CSS fallback、少量阴影、合理对比度、减少动态效果。不要把所有控件做成同样的蓝色大胶囊。

v0.0.36 七类设置：
| 页面 | 现有功能 |
|---|---|
| 模型与 API | profile 切换、新建、编辑、额度查询、费用与账单折叠、高级协议/模型能力折叠，删除归档案管理并保留确认 |
| Harness 与 Agent | 引擎选择、运行环境、安装/自测、真实 API 探针 |
| 个性化 | 浅色/深色/跟随系统、吉祥物显隐、动作预览、美化包导入与恢复默认 |
| 通用偏好 | 语言、朗读音色（协议允许时）、位置 |
| 安全与设备 | Keystore 说明、Shizuku 状态/授权、后台保护 |
| 数据与备份 | 导入、导出、清空历史确认 |
| 关于与更新 | 版本、更新、退出诊断、内置素材署名与许可 |

输入区保留直接聊天/Harness 快捷入口，运行中禁止不安全切换；旧 API 设置深链兼容，Harness 自测入口跳 Harness 页面；子页系统返回优先回设置首页，关闭仍走 overlay 栈。移动端新设置按页面结构呈现，滚动独立。高级折叠必须保持未保存字段状态及正确提交；离开编辑页面丢失草稿的保护仍需测试。API Key 保持密码框、现有密钥不主动展示；查询额度与删除不作为主色按钮。

未来：Agent 工具卡、审批卡、任务中心、工作台、工作空间、MCP/Skills、角色入口按实际能力开放；侧边栏按高频功能规划。不要把尚未实现的菜单显示成可用功能。对话 UI 共享普通/Agent 容器，详细日志折叠。手势单 owner、轴锁、滚动边界、连续反向拖动、松手才 settle；复用现有 overlay 逻辑，避免重写造成闪烁。测试键盘、返回、横屏、浅深主题、无障碍、长会话。

## 10. 大肥鱼、DSH Go 美术兼容与资源安全

### 10.1 资产原则和来源

大肥鱼是系统层吉祥物，不是角色卡，不注入提示词、不影响人格或权限、不占模型上下文。用户选择的模型、API、角色可以随意更换。v0.0.35 使用了白底三视图（main-character.png），用户截图明确指出错误；v0.0.36 移除，改为已选授权社区动画的透明 WebM，构建期按原始 Git blob SHA/大小验证、libvpx 解码、约12fps 采样、PNG alpha 及角点检查、统一160×160画布并生成精灵图。禁止简单抠白导致白色角色细节消失；禁止把三视图当作待机动画。透明检查通过不代表所有动作画面和设计均通过真机验收。

来源 PC2005-cloud/dsh-pet 固定提交 403ace1c6c0ccede536a9212ac925288940c5839，原型上善无形、二次设计 ZipZipPipe、社区动画来源及具体出处见 assets/mascot/ATTRIBUTION.md/source.json；内置美术及衍生图 CC BY-NC-SA 4.0，独立程序代码 MIT。非商业使用，商业化须另获授权或更换；逐项核查来源及许可，不因“大肥鱼”统称推定所有图片/字体/商标授权。署名放关于页面，欢迎页不再堆授权链接和隐藏按钮。

DSH Go 参考：https://github.com/ccch1mneyyy/dsh-go/tree/4a4a5a0e97438b757ced44716792e5cc6286e91d ，其 ASSETS.md 明确专属品牌、Deepy、鲸娘等非 AGPL 授权素材，不随 APP 打包。**仅兼容资源格式**，不复制 AGPL 程序，也不把其专属素材当 CC 资产。用户可导入自己合法获得的第三方美化包，许可由对应作者决定。

### 10.2 当前兼容契约

schema 1 pack.json + PNG sprite sheets，包含 id/name/author/license/source/pixelArt/canvas/anchor/animations，动画有 sheet、frameW、frameH、cols、box、loop、frames[i,ms]。支持小数 anchor、逐帧时长、循环/非循环、透明画布、像素/平滑显示；独立 Canvas 播放器，系统 reduced-motion 静态帧。当前解析器只使用实际支持字段（例如 hitBoxes/scale 不作为交互实现承诺）；不保证所有 DSH Go 包/未来版本完全兼容，不宣称通用主题、字体或 Live2D 已实现。

本地 ZIP：唯一 pack.json，可置于包根或一个目录；同目录相对 PNG 名称，必须有 idle；限制压缩 32 MiB、展开 64 MiB、256 条目、manifest 512 KiB、64 动画、帧/尺寸/索引/总像素上限，拒绝越界路径和外链。只读取声明式数据和 PNG，忽略其他代码文件，不执行 JS/shell；现有 PNG header 检查不等于完整像素解码或恶意资源完全审计，真实导入还需图片解码/内存/可视效果测试。导入先预览，用户确认授权后启用，独立 IndexedDB `chat-demo-art-packs`，可恢复默认；可见性单独存 `chat-demo:mascot-hidden`。

动画映射：idle -> idle，生成 -> typing，思考 -> thinking，等待 -> notification，完成 -> happy，错误 -> error；缺动作回 idle。当前主聊天真实状态主要 idle/working/done/error，思考与等待可在个性化页面预览，不表示实际审批事件已接入。后续 building/compacting/sleeping、真实审批状态、点击反馈、通知图标、液态启动器。加载动画不可阻塞正常启动，不伪造进度。后续主题色、背景、图标、字体、启动动画按可核验规范独立扩展。

## 11. Agent 工具、工作区及扩展（下一主要开发阶段）

用户要求整包复用上游而不是按小功能反复改，以下是同一功能完善阶段的工程门槛，不是每个条目强制一个版本。先核实固定版本 SDK 的事件、会话/工具接口与实际 provider 支持，再接入 UI 和原生 broker。避免上游示例的 danger-full-access；不允许模型直接继承 Shizuku 或 Android app 权限。

- 完整 SDK 通知与事件适配：会话/任务树、工具调用 ID、参数增量、结果、等待审批、用户问答、取消及结束；有界事件队列、真实状态、私有 IPC/鉴权。
- 权限与审批：默认拒绝；按 tool schema、作用域和动作风险授予单次/会话权限，文件/网络/设备独立；预览、超时、撤销、确认、审计；PRoot 不是安全隔离，未证明边界前禁止任意 shell/native code。
- 工作空间：先受控只读工具，再文件写入、生成、导出、修改；SAF 文档/目录授权，最小目录 bind，禁止 broad /sdcard、/data、凭据目录访问。用户原始文件不存派生 SDK home；操作有明确输出路径、破坏性修改确认。文件内容是数据不是系统指令。
- MCP/Skills/插件：复用上游；清单、来源、版本、配置、授权、安装/禁用/更新/撤销、工具 schema；第三方执行须独立权限，不能自动安装和运行；外部工具结果不可信。
- Shizuku：已实现状态/授权，不代表授权 Agent 操作。后续受控设备工具必须独立审批、最小权限、日志脱敏、超时。ADB 可选自连接后端：无线调试配对、系统确认、端口变化、断连/撤销；不保存配对码，不公开 listener，不要求 root。
- 多轮深度搜索：真实搜索及网页读取、来源、多轮验证、预算/超时/停止、引用和权限隔离。不要只换“智能搜索”按钮文字。
- 文件/图片：普通图片输入或 OCR、PDF/Word/文本读取允许优先适配；依据用户所选服务和本地能力，上传前明确范围、大小、格式、发送对象，防恶意解析和压缩炸弹。完整实时音视频/图片生成/独立 VLM 长期暂缓。

## 12. 角色卡及记忆（Harness 之后）

用户明确将角色卡生态安排在 Harness 功能完善后。目标兼容酒馆 Character Card V2/V3（PNG/JSON）、世界书、预设、正则、独立记忆、上下文优先级和预算、角色/会话隔离、导入导出。传统角色卡默认不具备工具权限；角色可声明期望使用的 Skills/MCP/工作区，但实际能力必须经过用户授权，不能通过角色设定越过系统审批。大肥鱼不是角色卡、不能被角色导入覆盖。完整兼容范围和格式测试在实现前核对上游规范，当前没有宣称实现。

### 12.1 酒馆与 Harness 的可选协作（用户明确要求）
参考 DSH Go 的 [Companion 设计](https://github.com/ccch1mneyyy/dsh-Go/blob/main/docs/design/companion.md) 与 [酒馆使用说明](https://github.com/ccch1mneyyy/dsh-Go/blob/main/docs/guide/zh/13-tavern.md) 中伙伴工作、独立酒馆的产品思路；实现前核对具体上游版本及许可，自行实现桥接，不复制 AGPL 实现或专属素材。酒馆角色与任务执行可选择各自的模型/API 档案，不强制共享；角色主动反馈频率与额外模型请求须可控。
- 独立运行：普通角色扮演不依赖 Harness；Harness 工作站不要求选择角色卡。不能把酒馆做成 Agent 的附属皮肤，也不能将两个系统做成互斥、无法协作的模式。
- 角色主动委托：用户允许时，角色可理解需求、提出或发起 Harness 任务，并根据真实结果继续对话；实际工具调用、预算、工作区和权限由 Harness 执行层管理，角色不能自行提升权限。
- 角色感知：用户直接发起的 Harness 任务，可按角色/会话授权共享任务摘要、进度、等待审批、完成、失败或取消等真实事件；角色可关心、提醒、解释或继续协助，不假装已执行或已完成。角色发言与真实任务状态分开，默认不传全部工具日志、私密文件或凭据。
- 联动设计：通过受控任务委托接口和事件订阅桥关联角色会话与 Harness task ID；独立设置联动开关和数据范围，支持撤销，禁止跨角色/会话泄露、角色自行批准敏感操作、事件触发无界模型循环或隐式付费请求。角色人格、世界书和记忆不自动注入所有 Harness 任务；仅传任务所需的明确授权上下文。
- 验收：独立酒馆、独立 Harness、角色委托任务、用户直接调用后角色感知、关闭联动、拒绝审批、任务失败/取消、会话隔离分别测试；与酒馆插件兼容工作并行规划，不把此桥接当作完整酒馆生态已实现。

## 13. 构建、版本、签名与发布

CI 使用 Node24、pnpm12.6.0、Java21、SDK35/build-tools35.0.0、Capacitor7、NDK28.2.13676358（原生 launcher）；实际 workflow 为准。普通 web：
```sh
pnpm install --frozen-lockfile
pnpm type
pnpm test
pnpm build
```
APK 美术步骤独立安装/校验 ffmpeg、ffprobe、libvpx/libvpx-vp9、Pillow 11.3.0（构建期依赖，不增加设备工具权限），执行 scripts/fetch-mascot.py dist/mascot 并检查 pack.json/idle.png/ATTRIBUTION.md。CI 对资源哈希和透明度失败即停止。0.0.36 首次失败为 ffprobe 未安装，修复按需 apt 安装 ffmpeg，避免 bash AND-list 检查未中止；修复构建依赖和透明转换成功。不要为过 CI 放弃素材验证。

APP_VERSION 位于 src/services/updates.ts；configure.py 计算 versionCode（major*1000000+minor*1000+patch），包名不变。签名使用既有 repository secret ANDROID_SIGNING_BUNDLE（PKCS12/alias chatdemo），只在签名步骤使用，不泄露、不重生成、不以 debug key 替代。zipalign、apksigner sign/verify，签名后再校验 guest 和 native libs。下载集成分支 Actions artifact，确认包名/证书/版本后覆盖安装，不卸载。稳定 Release 只走 main 的合格发布流程；版本更新只检查稳定 latest Release，实验版不冒充稳定发布。main 不得在真机验收及供应链审核完成前合入。固定 runtime artifact 缺失不自动重建；Maven 429、网络故障可有限重试。

## 14. 当前真机验收清单及故障定位

| 测试组 | 操作及成功标准 |
|---|---|
| 安装升级 | 原签名覆盖安装；API、历史、价格、主题保留；同 guest 不重装，最多重跑离线检查 |
| 设置中心 | 七入口准确、系统返回先回首页、关闭/滚动/输入法、横屏、深色；高级折叠与保存；删除确认 |
| 美化包 | 默认单角色透明、无三视图、六动作预览、隐藏后生效；合法 ZIP 导入/预览/启用/重启/恢复；无效路径或越界帧拒绝 |
| 双引擎 | 输入区快捷切换、设置同步、生成期间不能切换；普通模式不受 Harness 故障影响 |
| Harness 会话 | 新会话标记 created、匹配历史后 resumed；重启、编辑/重生成/换路由时不错误续接；删除/导入镜像同步 |
| 实际文本 | 中文多轮、流式顺序、不重复、乱码、断网保留、手动停止、停止后再发 |
| 模型能力 | 支持的 reasoning、原生 web search、真实引用、真实 usage/finish；不支持时明确失败，不虚构和自动重发 |
| 内容渲染 | KaTeX 数学、Python 行号、代码精确复制、Mermaid、长表格、历史重开 |
| 后台 | 锁屏、切 APP、通知取消、电池限制；强停后明确中断，不误称已完成 |
| 安全 | Key 不出日志、档案切换正确、授权拒绝/撤销、无工具越权 |
| 发布 | CI 各 job 通过、APK 固定签名及 runtime 校验，记录 commit/run/artifact、设备版本 |

若 CI 失败：先查具体 workflow job/step/log，不猜原因；区分 runtime、Web/TS、测试、美术资源、native NDK、Gradle、签名和上传。设备问题记录版本、commit、系统 ABI、可用空间、阶段、脱敏错误及复现步骤；不上传密钥/完整私密对话。CI 绿色、用户真机通过和稳定发布是三个独立门槛。

## 15. 下一次开发交接

按当前 0.0.36 验收继续：
1. 查修复 run 48728246128 的实际结果与签名 artifact；成功后真机验证设置和透明美术，失败则按日志最小修复，保留版本/签名/runtime pin。
2. 确认 v0.0.35+ 原生 session resume、真实 usage、思考/原生联网、通知的实际设备行为，修复明确缺陷。
3. 集中完善 Agent 工具/审批/工作区/插件与多轮深度搜索；同步真实事件 UI、任务中心、后台 journal、必要的权限隔离与前端手势。
4.完善独立引擎更新及长期资源存储；实际工作并行推进，不影响稳定底座。
5. Harness 验收后正式进入角色卡/世界书/记忆；持续优化美术包生态和启动器。完整多模态仍后置。

接续时先读取本文件、[旧版本原始档案](DEVELOPMENT.history-through-0.0.36.md)、[Android wrapper](../android-wrapper/README.md)、[运行时技术记录](../android-wrapper/harness/RUNTIME.md)、[runtime pin](../android-wrapper/harness/runtime-pin.json) 和当前 HEAD/CI。旧 README/RUNTIME 的早期叙述是历史，不得据此把已实现运行时重新当未实现。所有需求变更记录在主文档相应模块与验收矩阵，避免只在尾部不断堆叠互相矛盾的状态。保持分支保护，提交前比较 HEAD，禁止 force 覆盖并行工作。文档更新本身不应触发 APK 构建。反馈时明确哪些已提交、哪些测试通过、哪些仍未验证；不要声称后台异步继续或承诺未经确认的结果。

## 15.1 集中接入阶段内部开发记录（尚未交付新版本）
- 任务事件基础：原生私有会话目录的原子任务 journal（每会话最多24项、每项最多64条元数据事件）；实际 SDK run 通知中的运行/空闲与子 Agent 生命周期、原生只读工具状态、任务最终状态进入同一记录。读取历史时将失去活跃进程的任务标为 interrupted，不自动重放。只记录固定状态/时间/本地 task ID，无提示词、路径、工具参数、结果正文或 API 密钥。删除会话沿用原生 mirror 清理；UI 只显示当前会话，后续酒馆只能通过明确授权桥读取限定摘要。审批额外绑定独立随机 approval ID，旧审批不得用于新调用。此为基础设施，不宣称任意工具、完整工作台或酒馆已实现。保持 v0.0.37 版本与固定 runtime 不变，内部 CI 验证，不要求用户安装本阶段中间产物。

### 15.2 用户真机反馈及下一批内部接入
- 用户截图：会话内任务历史被横向挤成多列，长期任务增长会占据输入框；改为固定单图标入口、复用现有 Modal/返回与拖拽机制、竖向独立滚动、默认收起每项。任务仍按会话保存，原历史不删除。
- 截图出现 `SDK_CHAT_FAILED / response-delivered`：只能确认 API SSE 已转发，SDK/进程/结果收尾失败原因未确定。新增固定阶段错误码（config/import/workspace/start/run/final/close/persist/output）、原生进程退出/结果缺失/relay 未完成区分；不输出用户内容、密钥或堆栈，不自动重试付费请求，不把已收到正文冒充成功。
- 受控读取扩展：显式选择只读工具后，可选本轮 UTF-8 文本副本（最多 8 KiB，不保存原始路径/文件名到 SDK，临时别名 chatdemo-selected-input.txt；文件内容不自动发送，工具批准后才回注当前 API）。最多3次顺序 read、4次模型请求，每次随机审批 ID 与准确文件别名绑定，原生一次性原子快照，历史工具卡执行后退出输入区、只允许固定临时文件别名、验证前序全部 call ID/result，禁止任意路径、写入、shell、自动重放。SDK fixture 改为两次真实 read、三轮模型调用；测试经过 Android 构建/真机确认前不得宣称完整通用工作空间。仍保留 v0.0.37 版本号，不作为单独交付。

### 15.3 受控文件生成（内部开发）
- 固定 SDK `write` 与 `read` 共用工具循环；用户本轮显式选择允许生成文件后才广告 write，最多一次写入新建 chatdemo-output.txt，UTF-8 16 KiB；严格参数/路径校验，显示完整待写文本，单次审批，禁止覆盖源文件、任意路径、shell、edit/applyPatch。读取仍可独立使用。SDK 真正写入临时工作区后读取字节回传，原生与批准内容逐字节核对，成功后存会话私有任务产物。任务记录仅保存 artifact-ready 元数据；用户显式查看/选择复制内容，不自动上传或写入共享目录。任务原始文件和生成文本不是日志，删除会话同步清除；产物按最多24项 journal 保留范围清理。SDK fixture 扩展为两次 read + 一次 write + 第四轮推理与实际输出字节校验，未等同 Android 真机验证。SAF 另存为经 ACTION_CREATE_DOCUMENT 系统选择器由用户主动确定位置；取消不写，返回后重新校验任务权限，拒绝非 content URI。仅保存纯文本，真实设备文档提供商待验，不支持任意文件编辑或多格式文档生成。每次 guest 启动将独立 bridge cache 临时目录 bind 到 /tmp 和 /dev/shm，正常结束与主动停止随 bridge 清理，不承诺系统强杀后已擦除残留。上一阶段 c593716 三项 CI 及 dcaeef5 Android CI 均通过。

### 15.4 工作区工具策略与真实 edit（内部开发）
- 原生 HarnessToolPolicy 集中 schema 白名单、调用预算、固定路径、单次批准后的状态和真实工具结果一致性检查；宿主 JVM 测试拒绝任意路径、额外权限字段、重复调用 ID、重复写入、歧义替换、越界内容及被篡改的前序结果。read 可读取本轮生成文件，write 只新建一次，edit 仅对已生成文件进行唯一字面替换，预览完整修改后内容；每次仍需人工审批，最终文件字节与最后批准版本一致才保存。输入文件永不修改。不开放 shell 或第三方工具。每轮最多4次工具调用、5次模型请求，用户显式确认，耗时预算相应增加；SDK fixture 覆盖2次 read + write + edit + 最终回答与字节比较。上轮真实 read/write Linux、ARM64、Android CI 全部通过；SAF 真机验收仍待。保留统一交付策略及酒馆协作边界。

### 15.5 统一工作区入口与实际多轮用量
- 工作区权限、文本副本、可选生成/修改文件统一收进复用 Modal；输入框不新增常驻配置行。本轮授权仍默认关闭、发送后重置、禁用后清空选择，不新增永久权限。已选状态仅在同一固定入口呈现。
- OpenAI 工具模式按每个真实请求的最后 provider usage 快照累计，只有全部已完成请求均提供有效 prompt/completion 时才输出任务合计；cache hit/miss、reasoning 子项仅在全部请求完整且一致时显示，不重复加缓存和推理 Token。不强制兼容网关支持 stream_options；缺失或矛盾用量不伪造总计，失败/取消的已发生费用仍可能未进入最终账单。宿主 JVM 新增汇总/缺失/矛盾计数测试。SAF 导出提交 5679cdf Android 构建已通过，真机仍待。

### 15.6 扩展能力集中接入（未交付）
- 复用固定上游 SDK 的 skill-filesystem/tool-skill、mcp-manager、tool-bash/bash-sandbox；统一 per-turn extension snapshot，从工作区弹层传入原生校验、relay 工具白名单、审批和 SDK patch。Skills 支持本地 SKILL.md 导入、存储、删除、显式选用及真实上游加载；仅允许该名称。知识库为本地持久文本库（24项、单项8 KiB），关键词片段检索、来源及行号，检索后显式选择、本轮读取批准才发送，不是向量数据库或 PDF 索引。
- MCP：用户明确指定无凭据 HTTPS Streamable HTTP 服务、手工允许原始工具名（最多12项），实际 schema 由 SDK 连接/发现，拒绝未授权名称；每次调用预览完整 JSON 参数并审批。暂不支持 OAuth、stdio、自动安装、持久服务状态或网络连接诊断；不可把 HTTPS 用户配置视为隔离。Shell：启用上游 bash-sandbox、禁止后台和超时晋升，仅5条固定诊断/Hello World 命令、每轮最多一次，拒绝额外字段与任何权限升级，不绕过沙箱；Android PRoot 下可用性未证明，通用 Shell 未开放。真实 MCP/Skills/Shell 真机仍待验证，新增本地检索与策略测试。Shizuku 新增显式设备显示诊断：UserService 仅固定 wm size/density、无任意命令入口、校验调用 app UID，超时断开；用户主动确认采集，选用诊断副本后仍须 Agent read 审批。ADB 仅系统开发者选项入口，独立配对、连接、命令未实现。新增真实 SDK skill + knowledge 文件 fixture；均未等同真机验证。本阶段集中开发继续，酒馆协作边界不变。

### 15.7 多文件工作区、实际检索和可选预算（未交付）
- 本地文档库增加独立 document 类型，UTF-8 单文件64 KiB，最多选8份且总计256 KiB，私有 WebView 存储；每轮按显式选择创建只读别名副本 documents/doc-*.txt，不发送未选择文件。真实 SDK glob/grep 限定 documents 目录，分页 read 允许 offset/limit，拒绝跨目录、任意路径、修改输入，单次审批预览真实参数。真实 SDK fixture 扩展至技能/知识库、文件发现、正文搜索及分页读取；待 CI 验证实际 ripgrep 在目标环境可用性。MCP 配置可本地保存、载入、删除，不自动连接，仍不支持凭据及 stdio。工作区可选4或8次工具调用、5或9次模型请求，原生及 SDK/前端超时同步，默认4。仍非完整通用工作区，任意文件写入、Shell 隔离、ADB 配对及深度搜索未解决；未交付测试 APK。

### 15.8 MCP 连接检查和工具发现（未交付）
- 工作区 MCP 增加用户主动发起的原生 HTTPS Streamable HTTP initialize/initialized/tools/list 流程、JSON/SSE 响应、会话 ID 与协议版本、有限分页、连接/响应预算和结束清理；不执行 tools/call，不发送聊天或本地文件，不跟随重定向。发现结果仅展示工具名称与短描述，用户显式勾选最多12项；实际任务仍由上游 MCP Manager 连接并调用。保留手工配置；认证、stdio 和多服务器并行仍待。新增实际 SDK 与本地 MCP HTTP fixture 的发现、调用、结果进入下一轮模型测试（本地测试不放宽 Android HTTPS 约束）。上轮真实 glob/grep/分页 Linux 与 ARM64 通过；本轮测试尚待核验。无版本交付。

### 15.9 独立本机 ADB 会话（未交付）
- 固定 libadb-android 3.1.1（上游 Apache-2.0/GPL 双许可，需在交付前审查 JitPack 产物及传递依赖许可证）、Conscrypt、BouncyCastle。单独非 exported :local_adb 进程处理 Android 11+ 127.0.0.1 配对与连接，用户分别输入系统配对端口、六位码和连接端口；无任意 host 参数、无 ADB server/listener，无自动权限请求。进程内临时 RSA 证书与密钥，配对码不持久化、不进入 SDK/任务记录；UI 手动确认，单次 operation、25秒 watchdog 杀死阻塞的 ADB 进程，连接/查询失败结束会话。断开不等于系统忘记设备，提示在无线调试设置撤销授权。固定 wm size/density 查询经用户选择的诊断副本进入 Agent read 审批；任意 shell/设备控制仍未开放。库未经过安全审计且 TLS 实现不校验一般 PKI 证书，因此限制本机回环，不支持远程 ADB；真正配对、连接、断开和输出完整性仍须 Android 真机验证。新增桥接前端测试，不声称设备可用或完整 ADB。上轮多文档 APK 构建已通过；MCP 发现及实际调用 CI 待核验。仍不更改版本或交付中间 APK。

### 15.10 跨任务产物与明确来源网页读取（未交付）
- 修正 ADB 面板 TS6133 未使用 import 构建失败。前一轮真实 MCP 及 Android CI 已通过。任务产物可显式复制到本地文档库，下一轮选择独立可编辑副本；原生在允许写入时初始化预期文本，SDK 创建实际临时副本，后续只允许 read/edit，最终仍逐字节核对并保存新的任务产物，不覆盖前版。空白产物复制受现有库校验限制。
- 网页读取启用真实上游 web-fetch-http / tool-web 的 fetch-only 能力，用户显式列出最多6个 HTTPS 完整 URL，逐次审批、禁跳转、限制时长与结果大小，模型不能自选新 URL。拒绝显式 IP/localhost 等非域名，但 SDK HTTP 不限制实际 DNS 目的地址，因此不宣称网络隔离或通用自动搜索；用户仅选择可信的公共网页，不输入凭据或私密查询参数。与 MCP 搜索服务可组合但不自动扩大 URL 授权。新增本地策略/配置测试，真实网页和 Android ADB 待验证。仍不交付新版本。

### 15.11 用户指定 Shell（未交付）
- bba7fc0 的 Linux、ARM64、Android 三项 CI 全部成功。增加用户明确输入 Bash 命令（4 KiB），只能匹配该命令、一次审批、禁止额外参数及权限升级，自定义命令不允许与写入权限同轮启用。上游 read-only 沙箱不保证读取及网络隔离，不允许静默降级；模型自行生成任意命令仍未开放，真机待验证。

### 15.12 临时原生 MCP Bearer 中继（未交付）
- 上轮 3f09eda 三项 CI 全部通过。新增临时 Bearer 认证；固定 HTTPS 端点，原生发现及随机回环路径中继实际 SDK 调用，凭据不进入 guest 配置或预设。工具调用需一次性原生批准，工具原名与规范化 JSON 参数完全匹配，禁止重放、重定向、GET SSE 及任意 RPC 方法。认证 MCP 与 Shell 不可同轮。直接回显拦截不等于全面防泄漏；尚无 OAuth、stdio 或持续认证存储。真实认证服务、原生中继集成和设备端待验。

### 15.13 多轮原生搜索（未交付）
- 使用固定上游 web-search-deepseek，原生中继固定 DeepSeek 官方 Anthropic Messages 地址；临时独立搜索凭据不进入 guest，SDK 只持回环 token。逐次批准实际查询词，最多3个查询、每个最多2次服务端搜索，原生重建固定请求、禁止重放、不重定向、不把搜索费用混入聊天 Token。保留实际 structured search blocks 及引用，原生拒绝直接凭据回显；搜索结果仍属不可信数据。仅明确选择的网页可 fetch，不自动扩大网页地址权限。禁止与 Shell 同轮。增加真实 SDK 两轮 web_search 本地模拟服务测试，校验回环 token、官方请求形状、两轮来源及最终回复；不访问实际付费 API。真实原生 HTTPS 中继、服务及 CI 待验，尚未交付。

### 15.14 本地 MCP stdio 数据工具（未交付）
- 上一提交 302556e 的 Linux、ARM64、Android 三项 CI 均通过。新增固定内置 Node stdio 服务，真实 SDK MCP Manager 启动、协议协商、工具发现及调用；text_metrics、json_format、number_stats 提供实际运算结果，严格限制参数与调用次数，逐次原生批准。可与远程 MCP 并存，不能访问文件、联网或执行用户脚本。桥接文件受 APK 签名及现有 bridge receipt 校验保护，无需替换固定 guest。新增实际 SDK stdio fixture 与原生校验测试。尚未开放第三方 stdio 脚本、npm 安装或通用执行隔离；真机待验。

### 15.15 Shell 真实执行与设备能力门控（未交付）
- 本地离线自测（设备默认路径与 CI）新增真实 SDK bash 调用，使用临时测试文件验证固定命令实际执行、退出码和 read-only 写入拒绝，并从外部检查测试文件未创建；不调用付费 API。检测到绕过拒绝则 CI 失败，设备独立标记 unsafe；无可用沙箱或测试不能证明成功标记 unavailable，其他工具保持可用。仅 verified 允许本轮 Shell（包括预设），原生强制门控，UI 显示状态并禁用命令输入。receipt v2 包含桥接摘要、设备指纹与离线结果，已有 guest 不重装。按固定上游 renderResult 的成功语义，零退出码不会渲染 exit code 标记，预检要求真实输出及无失败标记，而非强制 [exit code: 0]。MCP 原生协议版本白名单增加固定 SDK 已支持的 2026-07-28，仍仅批准现有方法，不宣称支持全部新协议特性。只验证这一固定写入测试，不证明完整文件、进程、网络隔离；不允许自动退回无沙箱或提升权限。真实设备与 CI 尚待核验。

### 15.16 原生 MCP TLS 回归测试（未交付）
- 0918d90 三项 CI 已通过，Linux 实际 SDK Shell 预检输出 verified；不能据此推定 Android 沙箱可用。加入 JVM MockWebServer 本地 TLS 测试，使用真实原生 MCP discovery/relay、测试专用证书与真实 JSON，不连接外部服务或付费 API。覆盖认证、分页、关闭会话、一次性批准、参数改变、重放、SSE 返回、重定向及凭据直接回显。原生 discovery 拒绝完整响应及会话头直接回显 Bearer；生产端仍使用默认 TLS 信任。Android CI 增加 testReleaseUnitTest 门槛；新测试尚待 CI 实际结果。仍未开放通用执行隔离、任意第三方 stdio 安装等缺口。

### 15.17 手机一键离线验收入口（未交付）
- Harness 设置增加完整离线验收，复用签名桥接 smoke --verify-probe 的 11 项真实 SDK 固定 fixture；逐项显示通过结果，Shell 单独标记。只使用临时目录和本地模拟 provider，不使用用户历史、凭据或付费 API，不重装 guest。可取消，失败保留基础运行时；unsafe Shell 立即禁用并更新 receipt。结果为本次进程内状态，未声称已通过 Android 真机。新增 CI 构建待验。

### 15.18 v0.0.38 集中验收候选版
- 用户明确请求验收包，版本提升至 0.0.38（versionCode 38），保留原 applicationId 与签名；仅 integration/harness-android 的 CI 产物，不合并 main、不发布稳定版。上游 guest pin 不变。候选 CI、签名和产物完整性必须实际通过；设备测试依照 V0.0.38-ACCEPTANCE.zh-CN.md。未完成的通用执行隔离、第三方 stdio 自动安装及其余范围不算验收通过，酒馆尚未进入开发。上一轮 746eebe 的原生 JVM TLS 测试与签名步骤通过；cb5161c 的 Linux、ARM64 通过，Android 尚在组装，候选提交仍需独立验证。

### 15.19 v0.0.38 真机工具失败修复候选
- 用户 Android SDK 36 真机固定离线验收 11/11，Shell unavailable；真实 read 工具在批准后失败。现有截图只有任务事件，不足以判定根因。确认原生中继第二轮转发前异常会丢失错误码；修复安全错误码保留、明确 HTTP 400 响应、任务记录诊断，并允许严格的纯文本块数组规范化为字符串（拒绝多模态/未知对象、超限、NUL）。不放宽工具 ID、实际读取标记、审批或作用域；校验失败不发送第二轮付费请求。增加真实原生 TLS/SSE JVM 测试，覆盖批准后两轮、纯文本块、错误 ID、缺少读取标记和非文本拒绝。真实设备根因仍未证实，最新 CI 待验，不发布中间 APK。

### 15.20 真机原生中继离线端到端回归
- v0.0.38 真机反馈 SDK_FINAL / UPSTREAM_IO。既有11项 fixture 直接连接 guest 模拟服务器，未覆盖 Android 原生审批及结果校验。完整离线验收增加第12项，真实 SDK 经同一 HarnessProviderProbe 执行固定读取、原生批准、第二轮结果校验和最终回复；仅固定测试数据、拦截器合成响应，不访问网络、不读取 API 档案、不计费，禁止授权真实任务。失败显示固定诊断代码。仍不能以此推定真实中转 API 兼容，也未解决 Android Shell 隔离。CI 待验。

### 15.21 Android Shell 预检诊断细分
- 77e31a6 三项 CI（含原生 TLS/SSE 结果校验回归）全部通过；实际用户故障根因仍待证实。Shell 固定离线试验新增有限枚举诊断：沙箱 runner 不可用、权限或内核线索、命令超时、未执行、SDK 阶段、隔离未证实、写入未阻止等；只传固定标签而非路径、原始日志或密钥，receipt v3 同时存储状态和诊断。诊断不保证精确区分 Landlock、bwrap 或 Android SELinux，仍严格 fail closed。原 guest 不重装，桥接变更需复查。最新 CI 待验。

### 15.22 SDK_RELAY_PROTOCOL 真机回归修复
- 用户反馈 SDK_RELAY_PROTOCOL；fa0810d 三项 CI 全通过，但该码仍是本轮上游请求前的未分类异常，尚不能确定设备根因。修复空 TCP 连接在未发送任何字节时关闭导致整个已审批轮次被终止的问题；不忽略部分 HTTP 请求的 EOF，不重放工具或付费请求。原生阶段化诊断（HTTP 头/体、JSON、消息、工具结果、schema、构造请求及上游 TLS/超时/连接等），只显示固定标签。新增原生回归：空连接后继续已审批轮次、畸形 JSON 拒绝且不产生第二次请求。最新 CI 及真机待验。

### 15.23 真机第03/04项修复候选
- e93e62f 用户报告真实 read 已经正常审批并成功返回 Node v24.22.3/Linux/arm64；跨任务继续编辑、多文件读取明确失败，其余未测，根因待具体报错。修复已知路径兼容缺口：生产 tool-mode 使用每轮私有 /tmp bind 下固定工作区，原生只接受已选别名的相对、./ 或该固定根的精确绝对路径；其他绝对路径、穿越、未选文档仍拒绝。文档库随机 ID 使用 WebView 支持更广的 getRandomValues；修正多文档导入上限提示。新增 native policy 拒绝/路径回归。尚不宣称两项已在真机修复。

### 15.24 第03/04项原生离线专项验收
- 固定离线原生中继 fixture 扩展为三组：原运行时读取、预置历史产物副本 edit/read 并核对实际输出字节、两个预置文档 glob 后分别绝对/相对路径 read 并核对不同标记。每组独立临时工作区，固定模拟 provider 不联网、无真实 API 档案。只批准各组固定工具及路径，禁止真实任务权限复用；新增两项，手机验收 14 项。预置副本测试覆盖编辑执行但不等同于 UI 文档库跨任务实际导入；两项真机结果待验证，CI 待验。

### 15.25 工作区常驻开关
- 用户要求工作区开/关持续有效，不能发一轮就重置。全局启用偏好写入 settings（重启保留），会话独立内存状态保留只读文本、多文档、Skill、内置 MCP、工具预算及生成产物选项；新会话首次发送将空白页状态转移到新 ID，切换会话不串用文件，删除/替换历史清除相应选择。关闭清除会话工作区选择。暂不兼容的模型/思考/搜索状态显示暂停而不是自动关闭；发送普通文本不夹带已选文件。每次原生审批仍单次有效；Shell、认证 MCP/研究密钥、网页地址、设备/知识检索快照与历史产物种子仍按轮消耗，不自动重放或重复编辑旧副本。重启仅恢复启用偏好，不恢复文件内容或权限选择。未将临时 guest 目录变为持久项目目录；重新生成旧消息不隐式重放工具。CI 与真机待验。

## 16. v0.0.37 — 首个真实只读工具与输入框鲸鱼娘（开发提交，验收待完成）
0.0.36 修复构建 48728246128 的 runtime/android 均已成功；用户反馈鲸鱼娘在输入框内太小、素材模糊。0.0.37 将其挂到对话输入框右上沿，88 CSS px，高 DPR Canvas，默认透明源从160提升至288像素精灵帧（不保证超过原始素材分辨率的细节）。真实运行、思考、等待审批、完成/错误与待机状态绑定，支持隐藏，不复制 DSH Go 美术。
首个受限工具实验：用户单轮显式选择只读模式（OpenAI Chat Completions SSE、关闭思考/原生搜索），原生 relay 仅透传上游真实 SDK read schema，缓冲完整工具参数，强制唯一调用 read(file_path=chatdemo-runtime-info.txt)，用户单次批准后才转给 SDK；文件在本轮隔离临时 SDK 工作区创建，内容是实际 Node 版本、process.platform/arch。第二次模型 POST 必须含实际 SDK tool result 与对应 call ID，拒绝其他工具/路径/参数，不自动重发，最多2次请求；拒绝/超时/停止结束本轮。工具模式暂缓流式正文至每轮完整校验；不展示未经汇总的多轮 usage/费用；SDK 临时会话不复用普通会话镜像，后续正常聊天按历史匹配决定重建。原生 UI 显示真实批准和结果状态（暂不作为持久工具消息）；Linux fixture 新增真实 SDK read -> 文件结果 -> 第二次模型调用验收，未等同 Android native gate 或真实网关验证。非通用工具、非任意文件访问、非设备控制，PRoot 仍非安全沙箱。原签名、包名、vault、固定 runtime pin 不变。工具调用、用户审批、拒绝、超时及真机回归均须实测。

### 16.1 CI 证据与真机试验
- [Linux SDK smoke 48735607494](https://github.com/xbu080675-creator/chat-demo-deepseek-android/actions/runs/48735607494) 已通过，日志明确输出 `actual SDK read tool -> real file -> second model round PASS`；固定 SDK 与 mock provider 执行真实文件读取及结果回注。该 fixture 不经过 Android Java gate，不代表用户实际网关兼容、设备审批或任意工具已验证。
- [Android 48735607515](https://github.com/xbu080675-creator/chat-demo-deepseek-android/actions/runs/48735607515)：固定 guest 校验、前端 type/test/build、透明精灵图转换、APK 原生构建、固定签名及上传均通过（后续核查 CI）。 [ARM64 candidate 48735607729](https://github.com/xbu080675-creator/chat-demo-deepseek-android/actions/runs/48735607729) 仍为诊断构建，不替换固定 guest。
- 真机：原签名覆盖安装 -> Harness 模式、OpenAI 兼容 SSE 档案、关闭思考/搜索 -> 输入区点击只读工具并确认 -> 发送「请调用 read 工具读取 chatdemo-runtime-info.txt，告诉我 Node 版本和架构」 -> 批准一次/拒绝/超时分别试验。仅允许临时信息文件；不支持任意路径。核对真实结果、取消、普通文本回归、鲸鱼娘大小与透明度；该实验暂不汇总工具两轮账单且正文逐轮缓冲，不宣称真 SSE 逐字。审批结果会将实际运行时信息发送给所选 API，最多两次模型请求可能计费。

## 17. v0.0.39 增量真机候选 A1：全面屏与输入区
- 用户最新要求开始增量应用测试，每个可独立验收的批次提供实际签名 APK，不再等整个工作站完成。A1 先调整原生 edge-to-edge：取消 API35 opt-out，透明系统栏、原生 content 对 systemBars/displayCutout/IME 取并集安全边距，统一覆盖 WebView 及 portal；需真机验证键盘、横竖屏、挖孔、手势/三键导航及深浅主题。未改 runtime pin、签名、应用 ID、SDK 权限、API 或历史。
- 手机聊天列宽扩大、底部输入区缩减空白、常驻发送按钮、Agent 状态与工作区开关压缩、吉祥物改为状态行内 56px（狭小屏 44px），无固定76px空白。顶部栏、底部弹层、侧栏和设置分组趋向平面原生设计。保留主题与局部动效，手机输入区停用光学 WebGL。真实工具、任务记录、原有设置仍可访问。未实现持久 guest 工作区、工具自主注册、计划模式、团队/终端等后续能力。CI 待验，设备布局不能由构建成功推定。

## 运行时体积专项（2026-12-12）
用户指出 DSH Go 的包/应用体积约200–300 MB，而本项目接近600 MB；参考端究竟是下载包、安装后应用还是含运行时数据的总占用尚未核实，不做等口径实测结论。v0.0.39 Android CI 48838599050 成功，签名产物 artifact 16553855453 大小542192767 bytes（外层 artifact 统计，不是精确 APK 文件长度）；其构建日志明确 rootfs.zip 为491 MiB（约515 MB），固定 guest artifact 为514675606 bytes。约95%体积来自完整 guest，而非 UI。当前 Dockerfile.candidate 同时保留 Ubuntu、curl、xz-utils、git、Python3、make、g++、file、官方 Node 全量发行目录、pnpm、DSH CLI 和 SDK 依赖，构建/运行依赖尚未分层。不能据此断言任一包可以删除或具体可节省多少。
- 优先建立 APK 和 rootfs ZIP 的按路径、压缩/展开字节、重复内容、ABI、原生 ELF、npm 依赖、apt 包及硬链接物化占用报告；构建后记录总下载体积和展开运行时大小，设备另记录 APK、应用私有数据、缓存与旧 runtime 占用。禁止上传用户文件或密钥。
- 试验 build/runtime 分层：仅剔除经依赖分析与实测证明不需要的构建工具、缓存、非运行资源及重复发行物；保留 SDK/CLI 工具完整性、Python/Git/包管理等用户实际需要的能力（可以独立按需安装），动态链接库、证书、许可证、原生模块、MCP/Skills 及所有既有 smoke fixture。不能以删除功能冒充减重。
- 区分完整离线首装与轻量更新/独立运行时包。考虑基于固定签名与 manifest/hash 验证的独立 ABI runtime 分层；已安装且校验成功的 guest 继续复用，不重复下载/解压。首次安装流程明确空间需求与离线选项，更新原子切换、可回滚，清理旧 runtime 前确认无任务/依赖。不能仅将体积移到下载缓存就宣称安装总占用降低。
- 初步优化目标：同功能完整安装包尽量接近300 MB，是否可行由精确报告、候选构建和真机测试决定；轻量更新包独立评估，不作确定大小承诺。本专项不阻塞 v0.0.39 UI 真机验收，不改当前 pin 或已签名 APK。待实际优化版本具备完整回归证据再替换 guest。

## 18. v0.0.40 增量候选：工作站与存储专项
- 同机 Android 系统截图：DSH Go 应用376 MB、用户数据1.95 GB、缓存22.79 MB、合计2.35 GB；本 APP 应用560 MB、用户数据3.12 GB、缓存5.72 MB、合计3.68 GB。差距1.33 GB，不能假定全部是旧 runtime。新页面统计实际 APK、runtime 目录、Agent 会话与缓存逻辑大小；不等同系统统计，也不包含全部 WebView/附件。逐目录明确确认，仅允许已知旧版本或超过24小时的已知安装暂存；必须当前 pin/receipt 验证且无运行任务；不跟随符号链接，不清聊天/API/当前运行时。增加 JVM 回归与 CI ZIP/manifest 体积明细（含 hardlink 物化、重复内容、目录/ABI）。
- 构建端尝试原 rootfs ZIP 从等级1无损重新压缩至9，保留签名可信链、原 artifact、manifest 内容及 hash，逐一验证全部文件长度和 SHA256；若不更小就采用原 ZIP。APK 签名后验证实际嵌入优化 archive，runtime pin 不变，已装环境不需要重装。尚未证明具体节省字节，不能认为展开数据减少；依报告试验精简与轻量更新。
- 功能中心替换任务记录入口，真实任务/轨迹、产物筛选、工作区、本机引擎、存储、最近回复用量与脱敏 ZIP 诊断；ZIP 只包含固定任务事件、耗时、状态、引擎 pin/SDK，不含正文、凭据、地址、路径或任务 ID。新增设置分组搜索、聊天字号偏好、/ 本地快捷菜单和任务耗时。尚未实现生成中 SDK 插话、真实上下文占用百分比、自动故障分析模型调用、多终端、团队、计划权限/持久 workspace/独立 runtime 下载。CI 与真机待验，保留 v39 可用包。

## 19. v0.0.41：DSH Go 风格工作站与应用内更新候选
- 前置提交已实现悬浮胶囊顶栏、左侧对话搜索及运行/待确认筛选、右侧会话详情与真实用量/任务记录、原生更新桥；本次增加明确选定测试预发行渠道、镜像同步脚本和升级并发保护。功能参考 DSH Go，独立实现；不合并 main、不发布正式版，不复制专属素材。无默认国内镜像部署，需有自有服务器/CDN。详情见 UPDATE-DISTRIBUTION.zh-CN.md。已安装同版 runtime 复用；首次安装41后真实更新需更高版发行。CI/发布/真机均待验证。

## 20. v0.0.42 A2 动态交互与吉祥物回归
用户确认 v41 实机截图：顶部已改胶囊，但大肥鱼仍内嵌输入栏；无工具调用仍显示 read 卡，且输入区过厚。依据用户之前提供的 DSH Go/Gemini 参考，独立实现：工具/审批、状态条及真实精灵、输入框三个 sibling 层；精灵位于输入框右上方，移动端欢迎页只保留同一悬浮位置；隐藏精灵时自动取消其预留宽度。保留独立资源包、显示开关和状态映射。移动端胶囊首行 + / 正文 / 发送或停止，思考/搜索/支持的附件展开访问，真实工作区和功能中心仍可用。以 ResizeObserver 驱动小范围输入高度过渡、真实活动流驱动低成本环境渐变、同一发送按钮图标变换；避免无工具时虚假 read 卡。未改变权限、模型协议、数据及 runtime pin。增量预发行 pin 0.0.42，CI 与真机待确认。共享元素全页面连续转场、SDK 插话和持久工作区仍待实现；不宣称已达到 Gemini 动画帧率。

- v42 同版追加：移动端顶栏提升至 App 布局，不再随欢迎页/会话/加载分支重挂载；原顶栏按钮与标题来源保留。左右抽屉、底部弹层在拖动期间强制禁用竞争的 CSS transition/keyframes，右抽屉遮罩真实跟随手势；程序关闭保留退出姿势到提交帧。未实现可中断 settling 或系统 predictive back/完整共享元素转场，需真机检查反向拖动、滚动及返回。

- v42 功能对标增量：左侧栏真实运行/待确认/未读标记；未读仅在非当前会话或后台实际回复完成后产生，打开清除，本地持久化，不把历史标为未读。右侧模型行展开当前 API 档案已保存模型列表，搜索/选择经原有 vault 保存，切换仍是全局配置并重置思考/搜索，不支持会话独立模型；生成中禁用。修复新会话 Shell 状态错误引用 conversation-local snapshot。设备电量通过 Android BatteryManager 公开广播读取真实百分比/温度（存在时）/充电状态/系统健康枚举；用户显式采集快照后由原有受控 read 单次审批，不是 Agent 自主实时设备查询，也不需要 Shizuku。UI/真机与 CI 尚待确认。继续按 [DSH Go 功能对标矩阵](DSH-GO-FEATURE-PARITY.zh-CN.md) 逐项接入真实功能。
