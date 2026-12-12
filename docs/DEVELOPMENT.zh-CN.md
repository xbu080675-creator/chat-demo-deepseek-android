# Android Agent 工作站｜开发总纲、架构与验收规范

> **2026-12-12 路线变更：** 用户已同意基于 DSH Go 按协议二次开发。本文件保留为旧 React/Capacitor 工程技术与需求档案；关于不 Fork、独立重写的约束不再适用于新工程。新工程以 [迁移决议与接续清单](DSH-GO-MIGRATION.zh-CN.md) 为准，尚未创建新 Fork；不将旧工程数据或源码覆盖。 

> 文档修订：2026-12-12（全面重写，取代原主文档的追加式组织）
> 项目：chat-demo-deepseek-android（不是 Kiko AI）
> 仓库：https://github.com/xbu080675-creator/chat-demo-deepseek-android
> 开发分支：integration/harness-android；稳定分支：main
> 本次源码盘点基线：ba52eb067db67b2ff15134dad8e8918f6c43553d；Android 测试候选 0.0.42。
> 已安装引擎基线：0.2.3-alpha.4；下一兼容候选：0.3.0-alpha.1。两者不是同一交付状态。

## 0. 如何使用本文

本文是唯一的总体产品、架构、优先级和验收规范；不是逐次提交日志。具体版本证据放专项验收、Git 提交和 CI，功能对标矩阵记录可变化的完成度。发生冲突时：用户最新明确决策 > 本文有效规则 > 专项设计 > 历史记录；实际代码、构建日志和真机证据决定已实现状态，不得用规划覆盖事实。

- [重写前完整文档（固定提交，含全部历史试验、失败、CI 链接和技术记录）](https://github.com/xbu080675-creator/chat-demo-deepseek-android/blob/ba52eb067db67b2ff15134dad8e8918f6c43553d/docs/DEVELOPMENT.zh-CN.md)
- [早期历史档案](DEVELOPMENT.history-through-0.0.36.md)
- [DSH Go 功能对标矩阵](DSH-GO-FEATURE-PARITY.zh-CN.md)
- [录屏复盘及工作站重构设计](DSH-GO-AGENT-REDESIGN.zh-CN.md)
- [运行时技术记录](../android-wrapper/harness/RUNTIME.md)、[固定运行时清单](../android-wrapper/harness/runtime-pin.json)
- [更新分发专项](UPDATE-DISTRIBUTION.zh-CN.md)、[0.0.43 首次引导及构建复用验收](V0.0.43-ACCEPTANCE.zh-CN.md)
- [0.0.38 验收](V0.0.38-ACCEPTANCE.zh-CN.md)、[0.0.39 验收](V0.0.39-ACCEPTANCE.zh-CN.md)、[0.0.40 验收](V0.0.40-ACCEPTANCE.zh-CN.md)、[0.0.42 验收](V0.0.42-ACCEPTANCE.zh-CN.md)

专项文档中旧时间点的“未完成”“下一版本”不是实时状态。后续开发者先读本文、对应源码、分支 HEAD、CI 和最近真机反馈；每次交付更新功能矩阵及证据，不再在总纲末尾堆积每次提交。

## 1. 产品定位与不可变边界

建设独立 Android AI 工作站：普通 AI 助手、完整移动端 Harness Agent、独立酒馆、自动化与开放扩展体系。共用账户配置、文件、权限、主题、更新等基础设施，但执行引擎与角色人格分离。

1. DSH Go 是必要功能与成熟度参照，不是上游客户端，不 Fork、不基于其工程继续开发、不导入其 AGPL 实现或专属品牌/美术。官方 DeepSeek Harness 才是 Agent 内核上游。保持当前 React/TypeScript/Capacitor/Android Java 技术栈，无明确需求不重写为 Flutter。
2. 以 DSH Go 0.9.5/1.0.0 为可用产品门槛，持续对标至当前 1.8.2 及后续必要功能；功能入口不能冒充实现。已有成熟功能尽量做到位，再形成超越基准的能力。对其所有新增功能分类：必要、增强、差异化可选、明确延后；不为数量复制无关生态。
3. 学习 DSH Go 状态驱动界面、动态栖息点、可逆动效、信息密度、错误恢复和工程测试；Gemini 作为跟手、连续转场参考。软立体/果冻是局部材质和反馈，不是强行把所有界面做厚重卡片。
4. 用户体验：可日常使用、低操作负担、可观察真实执行、可控制成本、可撤销权限、断线不丢数据。完整官方引擎优先复用，不在前端重新造 Agent 循环。
5. 完整多模态生成、独立本地 VLM、视频流水线、实时音视频多模态长期后置，无日期承诺。图片上传/受支持视觉 API、OCR、PDF/Office/文本读取检索和文件生成是正常工具需求，不受此限制。普通语音输入/朗读是对标项，语音通话、远程连接按后续阶段；不把媒体生成列为核心验收。
6. 大肥鱼是独立系统吉祥物，不是角色卡或伴侣人格。酒馆必须是正式产品路线，不能缩减为角色卡导入。伙伴小屋、3D 藏品、串门、社区等 DSH Go 产品特有方向不列入必要门槛，除非另有明确需求。
7. 以完整可测试功能模块为交付单位，内部可并行开发，用户可及时覆盖安装测试签名 APK；避免每一处小改都要求真机安装，也不等到所有模块完成才给首包。保持 main 独立；不得自行合并或发布稳定版。原包名、签名、历史、API、价格、主题、运行时资料不丢失。

## 2. 当前基线及证据分级

状态标记：**D** 设计/待开发；**C** 已有代码或候选；**T** 自动测试/CI 证据；**V** 用户真机已确认的具体路径；**R** 达到发行验收。部分通过不能扩展到整个模块。未复核的 CI 不标绿。

| 功能 | 截至本次盘点 | 主要缺口 |
|---|---|---|
| 普通聊天、历史、分支、编辑、重生成、多 API、真实 SSE 与模拟逐字 | C；0.0.34 等部分 V | 多模型并发、异常、全部升级回归 |
| 原生 Keystore API vault、账单、Token、缓存单价与汇率 | C；0.0.32 真机基本路径 V | 网关缺失字段、不同协议、迁移与费用核对 |
| Ubuntu 24.04 ARM64 + PRoot + Node + DSH CLI/SDK | 0.0.31–33 V | 新引擎、存储分层、进程恢复 |
| Harness 真文本、停止、后台、锁屏 | 0.0.34 用户确认基本 V | 长时间后台、系统强停、多并发、异常恢复 |
| 原生 session resume、搜索、思考、usage | C/T（部分 Linux fixture） | Android 恢复、真实引用、模型兼容 |
| 真实 SDK read/审批/回注 | 0.0.38 用户实测 V | 跨任务 edit、多文件曾失败；修复后仍须实机确认 |
| 受控 read/write/edit/glob/grep、工作区开关、产物、文档库 | C/T；14项离线候选 | 当前仍每轮临时 guest；持久目录、自动工具发现、完整会话未验 |
| Skills、内置 stdio MCP、HTTPS MCP/Bearer、搜索/fetch | C/T 部分 fixture | 完整配置、权限、真实服务、第三方插件、OAuth、持久连接 |
| Shell、Shizuku/ADB、设备 | C/T：固定预检、显示/电量快照、授权/配对候选 | Android Shell 隔离未证实；自动设备工具与操控未完成 |
| 功能中心、任务历史、产物、诊断、存储 | v40 C | 真实轨迹、持久任务、上下文占用、并行与恢复 |
| 悬浮导航、右侧信息、左侧搜索/未读、输入区、大肥鱼 | v41/42 C | v42 实机/CI 未在本次复核；完整连续动画、站位系统、按需 dock、会话级模型 |
| APP 内更新、镜像下载、验证、系统安装器 | v41/42 C | 更高预发行实际安装回归、国内镜像未部署；断点续传/增量未完成 |
| 酒馆、长期记忆、工作流、跨模型协作、智能家居 | D | 独立架构及阶段验收 |

历史真机证据：0.0.29 Android SDK36 ARM64 Shizuku 授权 UID2000（不等于设备命令可用）；0.0.31 运行时双协议自测；0.0.32 vault/SDK 探针用户反馈成功；0.0.33 免重装基线；0.0.34 用户确认多轮计算、数学/代码/Mermaid、切 APP/锁屏继续、清后台停止、手动停止。e93e62f 的真实读取回传 Node v24.22.3/Linux/arm64；第03跨任务编辑、第04多文件读取失败，7199e25/c4d7e30 有修复及 CI 证据但不能推定真机通过。0.0.42 当前候选 HEAD 在 2026-12-12 14:02（UTC+8）提交电量快照和对标矩阵；本次文档改写不执行构建，不认定发布或设备成功。

## 3. 独立系统架构

```text
Android 应用外壳（Capacitor + 原生宿主）
  React/TS UI：聊天、工作站、酒馆、设置、主题与吉祥物
  领域状态：会话/工作区/任务/工具/权限/模型/记忆/资源
  ├─ 普通聊天 adapter → 原生/现有 HTTP SSE provider
  ├─ Harness adapter → Android 私有鉴权桥 → 官方 SDK/CLI
  │                    → Ubuntu/glibc ARM64 + PRoot + Node
  └─ 酒馆 adapter（后续）→ 独立模型调用、角色/世界书/扩展
  共享服务：Keystore、文件 SAF、用量、通知、更新、日志、安全审计
  可选设备/远程/自动化后端：经能力注册和权限隔离
```

统一领域实体：ProviderProfile、ModelCapability、Conversation、Workspace、Task/Turn、ToolCall、Approval、Artifact、UsageRecord、RuntimeGeneration；后续 Character、Lorebook、MemoryRecord、Extension、Workflow。ID 稳定且作用域明确；UI 只消费领域投影，不将 DOM 状态、角色动画、模型文本当成执行真相。普通聊天不受 Harness 未安装、升级或故障影响；酒馆不依赖运行时启动。

### 3.1 源码导航

| 入口 | 责任 |
|---|---|
| src/app/ | App 布局、主题、viewport、overlay 返回栈及跟手手势 |
| src/components/chatInput/、session/、sider/ | composer、对话、导航与状态展示 |
| src/components/settings/、mascot/ | 七类设置、吉祥物独立播放器 |
| src/services/settings.ts、api/、chat/ | profile、协议、SSE、历史/IndexedDB、用量 |
| src/services/harness/ | SDK provider 映射、平台/设备、会话、任务和工具桥 |
| src/services/mascotPack.ts、updates.ts | 资源包解析存储、更新入口 |
| android-wrapper/configure.py | Capacitor 原生工程生成、manifest、Gradle、插件注册 |
| android-wrapper/ChatDemoHarnessPlugin.java、HarnessProviderProbe.java | runtime lifecycle、SDK 请求/事件、原生 HTTPS relay、权限门 |
| android-wrapper/ApiKeyVault.java、ChatDemoVaultPlugin.java | 加密凭据与迁移 |
| android-wrapper/GenerationForegroundService.java、RuntimeFiles.java | 后台、取消、文件校验 |
| android-wrapper/harness/ | 版本 pin、完整运行环境、SDK probe/fixture、内置 MCP |
| assets/mascot/、scripts/fetch-mascot.py | 来源署名、构建期资源转换 |
| tests/、.github/workflows/ | Node、JVM、Linux SDK、ARM64、Android 签名与分发 |

新增功能须标明 UI → state → bridge/SDK → 原生/服务 → 测试垂线。目录以后可自然拆分，不能把职责都塞入一个组件。当前 package.json 的 Web 版本与 Android 测试版本是两个字段；以 android-wrapper/test-release-version.txt、实际 manifest 和 APK 版本核对 Android。

## 4. 官方 Harness 集成及 0.3.0-alpha.1 迁移

### 4.1 已验证旧基线（不可随意替换）

| 项目 | 固定值 |
|---|---|
| 上游 | https://github.com/deepseek-ai/deepseek-harness |
| 源提交 | da0d9842537f4ce472691d53ad9467eaa5a0b0a8 |
| CLI / SDK | @deepseek-ai/dsh、@deepseek-ai/dsh-sdk-client 0.2.3-alpha.4 |
| Node / OS | 24.22.3 / Ubuntu 24.04 ARM64 |
| generation | arm64-ubuntu24-dsh0.2.3-alpha.4-node24.22.3-r1 |
| guest CI / artifact | 48704723610 / 16482399961 / full-arm64-guest |
| guest source | b3f8d2f5773cdaaf4001811f0bf71b1906598707 |
| manifest SHA-256 | 6ea01daa306b1aad94458e023520e6d360c2e6b1c6d6ee0135f89c6d696d05d9 |

PRoot 参考独立 MIT 项目 sorsama/dsh-mobile-runtime e5112e158954aea64ee542823bff1876f34abbd3；Termux PRoot 52d65a4dc140ca554d241a1438ddd4f6b00c9813、talloc 2.5.0、NDK 28.2.13676358/API26，保持原构建来源及 GPL/LGPL 对应源码义务。Android 本地运行支持 arm64-v8a/API26+，不依赖 Root 或外部 Termux。PRoot 只是兼容层，不是强安全沙箱。

### 4.2 新上游迁移专项（P0，与 UI/工作区并行）

[官方 0.3.0-alpha.1 Release](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-alpha.1) 发布于 2026-12-11 13:42 UTC（北京时间21:42）。
[上游差异](https://github.com/deepseek-ai/deepseek-harness/compare/dsh-v0.2.3-alpha.4...dsh-v0.3.0-alpha.1)。

| 官方变化 | 独立客户端适配任务 |
|---|---|
| 移除 agent-loop 工厂及声明式 agents 配置，统一 ctx.agents | 审核旧 SDK 调用、Agent 创建/恢复、子代理及插件迁移；按真实公开接口实现，不假定内部 API 可直接使用 |
| dsh-session-projection 运行状态拆入 SessionData | 核查会话投影、事件游标、快照、恢复、状态权限；不要直接读取内部字段作为稳定协议 |
| sdk-preset 与配置热重载 | 评估官方 profile、预设、模型路由与插件配置；测试热重载不中断握手/会话 |
| DeepSeek 账号历史导入、聊天模式 | 纳入可选账户导入；验证身份及能力、历史分支、去重、来源、用户选择，保持普通 API 聊天独立 |
| Codex / Claude Code MCP 导入 | 按官方能力建立导入器，明确确认服务器、认证和 stdio 权限，不自动执行第三方程序 |
| run_code 取消、Anthropic thinking 签名、grep/glob 部分结果、图片 token 修复 | 将旧失败模式加入真实 SDK/JVM/Android 回归，检查停止、上下文、部分结果及计费语义 |
| 会话/子 Agent/搜索/流式优化，远程设备管理 | 基准对照、后续 UI/远程接口能力识别 |
| PTC disableNodeApi、pi-ai 1.9.0 | 测试工具和模型兼容；限制 Node API 不等于整机隔离 |

迁移顺序：锁定 release 对应 commit、npm CLI/SDK 真实发布与完整锁、Node engines/native 模块/许可证 → 核查官方升级指南和 schema → 独立候选 runtime generation → Linux 模拟 provider 和 ARM64 fixture → Java 原生 relay/审批/usage/cancel/热重载等 → Android 离线及真机真实工具 → 签名增量测试版本。失败时旧 0.2.3-alpha.4 继续工作，不覆盖现用环境或用户数据。新旧会话数据先备份；迁移不可逆时不直接让旧引擎读新格式，需独立快照或明确恢复路径。正式 pin 只在证据通过后调整。记录实际候选版本、sha、manifest、包与测试结果。禁止本次文档提交顺手改 pin。

## 5. 本地运行时、存储与升级

**2026-12-12 新决策：** 日常 APP 更新不重复重建完整运行环境；首次选择本机才后台准备，API/外观可并行配置。已有匹配 receipt 快速复用，完整离线验收手动触发，变化或故障时才重新必要检查。构建端按运行时真实输入触发专项，缓存固定 launcher 与已验证 rootfs 表示，仍保留签名及摘要校验。参考 DSH Go root_gate、onboarding_flow、RuntimeInstaller 的生命周期设计，独立实现。0.0.43 为候选，具体证据见专项；0.3.0-alpha.1 单独 Linux SDK 兼容工作流先行，生产 pin 不变。

- 分离 rootfs、Node、Harness 分发、桥接及 APP UI 的版本生命周期；已安装同 generation 且验签/manifest/receipt 有效则复用，不重复下载解压。安装先空间检查、临时目录、路径/链接校验、逐文件摘要、原子切换；可停止、修复、回滚，旧运行时只在无任务且确认不再需要时清理。
- 引擎中心：安装/启动/停止/重启、版本/架构、真实运行状态、离线自测、失败诊断、安全模式、后台设置、存储。首次使用与配置 UI 并行，普通/远程模式不强制本地安装。实验性快速启动须独立验证，不盲目复用 DSH Go 的补丁或 tawcroot。
- 体积专项：旧同机截图 DSH Go 合计2.35 GB、本 APP 3.68 GB（应用376/560 MB，用户数据1.95/3.12 GB，缓存22.79/5.72 MB）；不代表全部差值都是 rootfs。v39 外层构建 artifact 542192767 bytes，rootfs ZIP 491 MiB，非精确 APK 文件长度。以同口径实际下载包、展开占用、缓存、用户数据统计。构建/运行依赖分层、重复依赖与硬链接物化分析、按需安装编译工具、精简安全无用资源、独立运行时下载和轻量 APP 更新；不删实际能力充当减重。同功能完整包尽量接近300 MB 是待实测目标，非承诺。v40 无损 ZIP 压缩和清理属于候选，不据此宣称展开体积降低。
- Android 进程由 native supervisor 管理，限制并发、存活检查、退出与子进程清理；后台前台服务与通知由真实任务驱动。可恢复任务与停止/中断不同；未经确认不得重新发付费请求或重复有副作用操作。

## 6. 普通聊天、模型及共享数据

现有普通聊天功能是不可回退的基础，不为 Agent 重构牺牲。多 API profile、模型发现及手填、独立 Base URL/协议/模型能力/思考档位/上下文和输出预算；OpenAI 兼容、Anthropic、DeepSeek 原有接入。后续多路由回退须由用户明确启用，不偷偷向其他服务商发送数据或计费。支持会话级模型、思考深度、权限和预设，默认与当前分开；现 v42 模型选择仍全局。

真实 SSE 与 buffered JSON 的模拟逐字严格区分；停止、重生成、编辑分支、消息版本切换、引用、跨屏选字、Markdown/KaTeX/Mermaid/表格、代码行号/精确到行复制/全屏/保存、多语言、附件和文档预览。超长对话按块、增量渲染最后活动部分、虚拟列表、稳定滚动锚点；切换会话的迟到事件不得串入。

用量/账单：保存供应商实际输入、输出、缓存命中/未命中、推理子项、真实结束原因。按 profile/model 自定义单价及汇率，原币/估值区分，缓存/推理不重复计入总 Token；工具多轮累计只在数据完整一致时输出总值，未知不是0。取消/失败已发生的费用可能无法结算，须提示。上下文环由真实模型预算/SDK 数据决定，不能从历史字符量冒充精确占用。支持导出/备份/恢复/搜索/归档、未读及分享；文件链接或分享需明确内容范围与凭据脱敏。

凭据保持原 vault 格式：AES-256-GCM、随机 IV、128-bit tag、AtomicFile、noBackupFilesDir/api-profiles.v1.enc、alias chatdemo.api.profiles.aes.v1、magic 0x43445631、AAD io.github.xbu080675.chatdemo:api-profiles:v1。legacy chat-demo:api-profile-state-v1 / chat-demo:api-key 成功保存且读回核验后才删除，失败保留且不降级明文。静态加密不保证内存无明文、Root 对抗、硬件背书或物理擦除。卸载/清数据可能损失密钥，不作为常规修复。

## 7. Agent 核心：持久工作区、会话、工具和执行

这是目前最大的功能缺口，比增加入口更优先。

### 7.1 持久工作区

独立 Workspace ID、名称、根目录、授权、文件索引、会话绑定、可主动共享，默认隔离。工作区浏览器支持多层目录、创建/重命名/删除、导入、导出、搜索、实际文件预览、跨轮编辑与 diff。删除会话不自动删除用户项目；写入、覆盖、删除外部文件按风险确认。SAF 用户主动选取文件/目录；最小授权、私有根目录、规范化路径、拒绝符号/硬链接逃逸；可信 native broker 或已证明限域的 SDK FS。不得把全手机存储绑定给模型。

常驻工作区启用与每次审批分离。重启恢复 workspace 元数据及允许的持久配置；不能恢复秘密、一次性批准或旧调用。关闭立即停止新增工具权限，不删除成果。当前固定临时别名/每轮工作区是过渡实现，不能宣传为持久项目。

### 7.2 真实 Agent 与工具能力注册

复用官方 SDK 的生命周期、会话恢复、工具 schema、事件、任务、子 Agent 和调度。建立能力 registry（id、schema、版本、来源、风险、scope、可用性、权限和状态）。Agent 自主选择当前启用、授权范围内的工具，而非要求用户逐轮选 read/write 别名；工具可发现、调用、返回结果、模型继续执行。固定别名和轮数试验逐步改成结构化验证，不取消安全门；运行预算包括调用次数、时长、上下文、费用，防无界循环。错误回注必须真实、受控，不重复付费请求。

会话镜像绑定 host/workspace/profile/protocol/model/session ID/历史指纹，连接切换使用 epoch/generation，恢复以快照+有序事件为准。原生聊天和工具轮需尽量同一上游生命周期；不兼容模型或历史重建有明确提示。消息发送支持 steer（下一安全步骤插话）、queue（排队）、interrupt（取消并处理新消息）目标，实际可用性以 SDK 公开协议为准；未实现时禁用相应按钮而非模拟。网络重连先同步快照再允许控制，队列不丢、取消不重放。

### 7.3 真实执行与权限

权限维度独立：能力/工作区启用、标准/计划模式、会话执行权限（只读/工作区修改等）。计划模式先真实只读规划，执行阶段单独确认。审批绑定会话、任务、call ID、规范参数、资源、权限版本、有效期，支持一次/本轮/限定作用域，随时撤销；高风险、外传、覆盖删除、设备、认证服务需要明确审批。禁止默认全权限、绕过隔离或自动批准不可逆操作。

事件模型覆盖排队、连接、推理、工具、用户问答、审批、后台、子代理、错误、完成、取消、中断等；有真实 event ID、时序及终态。状态栏、任务中心、通知和吉祥物均消费同源事件；无真实工具不展示 read 卡，模型说“完成”不改变状态。实际工具结果、产物、变更前后 hash、文本 diff、耗时、用量可展开；诊断仅必要脱敏信息。现 journal 的有限条数与过渡产物历史按代码实际实现，后续有界持久化，禁止跨任务误归属。

### 7.4 文件、文档、联网及代码工作台

read/write/edit/glob/grep、搜索网页及 fetch、用户选择的图片/OCR、PDF/Office/文本解析、实际文件生成和保存纳入工具目录；能力匹配、格式大小限制、恶意文件/压缩炸弹防护、网络域名/IP/重定向及 SSRF 边界。网页、文档、MCP 返回均为不可信数据，不授予权限。多轮搜索要有真实检索、来源引用、预算、取消；明确授权 URL 和搜索 Key 现有候选不等于自主深度研究。代码/文件预览含 Markdown、SVG、ZIP 目录、音视频文件播放（非生成）、diff、终端和 Git/PR 追踪按阶段；真实 shell/终端需隔离验证，不能模拟输出。

## 8. Android 原生能力与安全

普通 Android API（电量等）优先，Shizuku 和自连 ADB 为可选独立后端。Shizuku 已有状态与授权入口，固定 wm size/density 诊断候选；ADB Android11+ 只连本机回环，配对和连接端口用户明确输入，单独非 exported 进程、超时断开、不保存配对码、不接受任意远程 host；系统撤销需提示。当前设备快照由用户主动采集，再经 read 审批，不等于实时自主手机操作。后续手机工具经 schema 和风险权限暴露：读屏、点击、输入、滚动、启动、暂停/停止、敏感动作确认，后台虚拟屏按 Android 版本可用能力单独验证。无障碍、Shizuku、ADB 权限不能自动等同 Agent 授权；不提供无审计任意提权。

Shell 现有固定离线预检只证明具体样例，不能证明所有文件/进程/网络隔离；unavailable/unsafe fail closed，不降级到无限制执行。上游 bash-sandbox/PTC 是否适用 Android 按实测。原生 API relay 使用一次性 256-bit loopback token、固定 HTTPS 路由、限制体积/超时、不重定向、不自动重试；Key 不写入 guest、命令行或日志。PRoot 非安全隔离，不能靠不传 Key 就放行任意代码。真实测试明确付费风险，启动、离线诊断、美术预览不调用付费模型。

## 9. UI、动效与吉祥物（P0，独立设计）

### 9.1 全局设计系统

集中颜色、透明度、语义状态、排版、圆角、边距、材质、阴影、动画时长/曲线、触觉反馈。主要操作不堆叠多层卡片，兼顾深浅色/壁纸/字体/横屏/平板、无障碍和系统减弱动效；高刷、低性能和发热时降低非必要滤镜、背景动画及绘制，不能影响真实输出。减少空闲重绘，隐藏页面暂停动画/WebView。

顶栏为连续 App chrome，不因欢迎页/会话/加载重挂载。两侧抽屉、底部 sheet 采用同一交互进度；手指位移直接驱动位置、遮罩及圆角，松手依据距离/速度决定目标，可在 settling 时打断与反向，禁止拖动同时播放竞争 CSS 动画。输入法/系统返回只处理当前最上层，列表滚动与拖拽仲裁，编辑未保存时确认。参考 DSH Go 的键盘/面板收放，以及 Gemini 连续转场；当前代码候选不是已达到同等体验。

### 9.2 统一 Composer Host

- 状态维度独立：编辑/焦点、IME、草稿行数、附件、连接/运行/等待、当前会话。编辑时展开模型/工具控制，空闲时单行胶囊，长文本 1–6 行并按可用屏高限制，超过内部滚动。保留同一个 textarea/输入连接、光标、选区、草稿；高度、宽度、圆角、键位置和 footer 透明度以同一连续进度驱动。空闲麦克风（能力支持时）、有内容发送、生成空草稿停止；发送与停止位置稳定。生成中插话/排队按真实 SDK 支持。
- 输入框上方 dock 包含活动/思考、目标、待办、审批、插件真实状态；无内容零高，多卡片可折叠叠放/展开、手势切换，详情按需呈现；不重复显示顶部工作区和底部状态，不虚构进度。
- Mascot 独立 overlay，与输入框、dock 注册可见栖息点，始终脚踩最上方可用边缘。当前默认右侧按用户截图需求布置，可拖动避开回底、审批、按钮。由同一布局/动画坐标系跟随 IME 和 dock，不在 toolbar 横排、不预留整行、不固定距屏幕底部；尽量避免 JS 逐帧测量造成落后一帧。站位变化可跳跃，编辑/弹层/滚动必要时让位，透明区域触摸穿透，正文底部留安全空间。清晰透明精灵图/DPR、真实事件驱动待机/思考/工具/等待/成功/失败，隐藏停止绘制，用户可关闭或调整大小。系统减弱动效时静帧。
- 验收：键盘连续升降、输入法候选及光标、多行删除、发送/停止/排队、生成时切换会话、dock 多状态出现/消失、弹层反向拖动无闪烁、深浅色/横屏/高刷；使用真机录屏对照，不把 CSS 参数或 CI 当作帧率实测。

DSH Go 参考：[composer.dart](https://github.com/ccch1mneyyy/dsh-Go/blob/main/app/lib/ui/chat/composer.dart)、[dock_stack.dart](https://github.com/ccch1mneyyy/dsh-Go/blob/main/app/lib/ui/chat/dock/dock_stack.dart)、[pets.md](https://github.com/ccch1mneyyy/dsh-Go/blob/main/docs/design/pets.md)、[pet_perch.dart](https://github.com/ccch1mneyyy/dsh-Go/blob/main/app/lib/ui/pets/pet_perch.dart)。其 Flutter 实现与数值仅作为研究，不作为依赖；本项目独立设计 React/DOM/Android 方案。

### 9.3 资源与许可证

当前资产见 [ATTRIBUTION](../assets/mascot/ATTRIBUTION.md)：溟月原型上善无形、女仆鲸鱼娘 ZipZipPipe、动画 PC2005-cloud/dsh-pet 固定 403ace1c6c0ccede536a9212ac925288940c5839，记录为 CC BY-NC-SA 4.0（注意含 SA，而非仅 BY-NC）；使用前核对原始授权链，保留署名与衍生美术同许可、非商业。禁止三视图进入产品；动画透明源构建转换为精灵图，提高显示清晰度不能凭空恢复原素材分辨率。导入资源包按独立 schema 校验 ZIP、路径、帧边界、像素/内存、文件大小，用户预览启用、隐藏、恢复默认。兼容格式不等于获得专属美术授权。DSH Go [ASSETS.md](https://github.com/ccch1mneyyy/dsh-Go/blob/main/ASSETS.md) 明确其品牌及宠物不在 AGPL 授权内，不得导入发布。未来商业用途须另行获得许可或替换原创资产。

## 10. 插件、技能、MCP 与开放生态

核心兼容官方 Harness 插件与 Skills；发现/安装/更新/卸载/启停/版本/来源/依赖/配置/日志/风险提示，市场和自定义源，支持本地包但先建立供应链和执行隔离。官方接口与第三方 UI 分开：常用 schema 自动原生渲染；独立声明式表单/按钮/工具卡/状态条/消息操作/页面 slot；无法原生适配的网页插件受限 WebView 或官方网页回退。插件声明结构与意图，APP 控制材质、几何和动效。WebView 数量、内存、导航、网络、消息桥、授权及生命周期预算；禁止插件注入核心界面或窃取其他插件数据。未接通的 slot 如实显示不支持。

现有受控 Skills、知识库、内置 stdio、HTTPS Streamable HTTP MCP（含临时 Bearer）是基础，不等于完整生态。后续 OAuth、认证安全存储、协议能力协商、服务器生命周期/多服务器、取消与重连、真实 schema、第三方 stdio 及官方导入；陌生来源不自动安装或运行，用户确认安装不等于所有工具永久授权。原生插件桥按版本、capability、scope、风险审计，发布开发文档及独立 SDK 契约；不直接复刻 DSH Go 插件宿主代码。

## 11. 独立酒馆与差异化能力

酒馆与普通聊天、Harness 工作台三者并行定位，正式开发阶段在 Harness 基本工作站稳定之后，但预留共享接口，不把角色卡当吉祥物。

- SillyTavern V2/V3 PNG/JSON/CHARX、世界书、预设、正则、开场白、快捷回复、群聊、分支、聊天记录导入、角色编辑、Prompt 预览、上下文装配和独立模型设置。保留未知字段、兼容导入报告、版本化数据；长对话按需加载。
- 扩展生态：研究酒馆助手、MVU、变量/事件/模板、脚本与扩展 API、UI 面板、权限和兼容层；以真实流行扩展验收，不把可导入角色卡称为完整插件兼容。第三方脚本隔离、资源预算、网络及文件授权、用户可关闭。记录兼容/部分/不支持，不承诺所有扩展无条件可用。
- 双向协作：角色经用户授权可委托 Harness 任务，真实结果返回；用户主动执行的任务可按角色/会话许可共享限定事件摘要，角色以自己人格回应；不自动传私密文件/日志/凭据，不允许角色批准敏感操作或触发无界循环。独立开关、撤销、任务ID关联，费用可见。
- 自有长期记忆：查看、编辑、分类、检索、来源、作用域、删除/禁用，角色/会话/模型共享由用户明确授权；不把普通聊天全部隐式传给角色或第三方。
- 差异化：跨模型规划/执行/审查、真实用量与上下文隔离；可视化工作流（步骤、依赖、预算、触发/停止、重试与审批）；本地自动化/定时任务/技能回放，可靠暂停和幂等；可选智能家居经用户授权设备接口，状态核对、敏感动作确认。都是开发目标，不断言 DSH Go 没有类似功能。社区、Live2D、伙伴玩法不阻塞主线。

## 12. APP 更新、远程和可选能力

现更新候选支持 stable/test 分离、GitHub Release 查询、用户指定 HTTPS 镜像、下载进度/取消、SHA-256、大小、包名、versionName/versionCode、证书一致性和 Android 安装器确认。实际安装要求更高已发布版本、同签名、活动任务时拒绝；不静默安装、降级或混入模型 Key。国内加速使用可信自有同步服务器/CDN；scripts/sync-update-mirror.py 先核验再原子发布 test.json/stable.json 与 APK，不使用未知第三方代理。尚无部署域名，国内速度未实测。后续多线路自动选择、断点续传、签名清单/防篡改、增量 APK 重建最终 hash+签名、失败整包回退、独立 runtime 更新。更新渠道可选、仅明确版本才预发行，不自动把测试标正式。

远程：SSH、官方 DSH 远程协议/设备管理、独立 host 身份及授权、连接测试/重连、同一会话事件契约；仅远程时免安装 runtime，端到端凭据与路径按 host 隔离。远程会话备份/恢复与工作区文件迁移分开。后续语音输入/朗读及适用语音通话、分享、主题包、启动动画、系统桌宠、横屏/平板、多语言、全局快捷帮助和精简模式按产品需求纳入对标；不影响本地 Agent 的优先交付。语音权限、后台通知、下载大小及成本可控。

## 13. DSH Go 对标与版本路线

参考 [Changelog](https://github.com/ccch1mneyyy/dsh-Go/blob/main/docs/changelog.md)、[架构](https://github.com/ccch1mneyyy/dsh-Go/blob/main/docs/architecture.md)。0.9.0（10月25日）已具宠物、插话、主题、后台；0.9.5（10月27日）重点已是首次安装/性能/分享/插件控件；1.0.0（10月30日）本地、远程、插件、手机操控；1.0.9 增量更新及流式文件；1.1–1.4 语音、酒馆、跨端、伙伴/技能；1.5–1.8.2（12月11日）工作站、性能、扩展生态与精简模式。日志是技术研究索引，不等于全部真机可靠。逐版本提取修复模式并形成独立测试，不复制每个功能或版本号。

| 优先级/阶段 | 核心交付与验收门槛 |
|---|---|
| P0：当前 0.0.x 整合批次 | 0.3.0-alpha.1 候选适配；持续工作区、真实 SDK 会话、工具 registry；Composer/dock/栖息点、统一动画；现更新下载真机回归、存储报告。并行但独立回退 |
| 0.1.x：日常聊天产品 | 模型/计费/历史/渲染/附件/主题/手势/更新形成稳定闭环 |
| 0.2.x：Agent 工作站 | 持久会话/项目、审批/计划、真实轨迹、插话/排队/取消、后台/重连、文件/搜索/产物、终端门控 |
| 0.3.x：Android 能力 | 受控设备操作、Shizuku/ADB、自动化技能及可靠任务 |
| 0.4.x：开放生态 | Skills/MCP/插件宿主、市场、远程主机与引擎管理、权限与诊断 |
| 0.5.x：独立酒馆 | 角色卡/世界书/预设/变量、插件兼容、双向协作与记忆 |
| 0.6–0.8.x：系统整合及扩展 | 多模型协作、工作流、可选自动化/语音/主题，性能、兼容性、存储与数据恢复 |
| 0.9.x：准正式产品 | 必要对标功能可用，覆盖更新/异常恢复/真机、没有关键占位；差异化功能不破坏基础 |
| 1.0.0：正式发布 | 通过稳定版发布门，用户明确批准，许可证与签名/数据迁移合规 |

阶段号仅建议的成熟度门槛，不擅自变更当前 0.0.42，不要求机械串行。必要功能至少达到 DSH Go 的可用性，后续持续超过，不以其版本号作比较分数。逐项记录对标来源、适用性、实现路径、状态和验收证据；未做的明确列出，禁止只凭截图或 UI 入口打勾。

## 14. 工程、CI、发布与验收

- 每批改动先读当前 HEAD、对应真实源码/契约、回归范围。Node type/test/build、JVM 原生策略/TLS/SSE、Linux SDK fixture、ARM64 runtime、Android 原生编译、固定签名、APK 验证按需执行；新 runtime 必须全门槛。文档提交不主动触发构建或发行。CI 失败定位具体 job/step/log，不猜原因；不以成功编译冒充真机可用。
- 发布记录：版本/commit/CI run/artifact/sha/ABI/runtime generation/签名证书摘要/已知缺口/真机验收。稳定 main 和测试分支明确，未经授权不合并 main、不标 latest、不覆盖 tag、不 force push。覆盖安装，不要求用户卸载、清空数据或重复安装运行时。
- 性能测试：记录首屏、首 token、长会话滚动、动画掉帧、键盘/手势、200轮与大量工具事件、冷/热启动、内存/热/电量和 APK/展开体积；使用可复现 fixture 和实机对照。现有 UI 未达到实测指标就明确说明。

| 验收组 | 必须证明 |
|---|---|
| 安装与升级 | 同签名覆盖，profile/history/vault/主题保留，旧 guest 可复用；失败可恢复 |
| 普通聊天 | 多模型、多轮、真/模拟流式、停止、引用、数学代码、账单和异常 |
| Harness | 新建/恢复、工具真实调用+审批+回注、拒绝、超时、取消、持久工作区多文件跨任务编辑，14项离线及真实网关 |
| 事件与后台 | 切 APP/锁屏/通知、切会话、断线快照、进程死亡中断、插话/队列/真实取消、无跨会话污染 |
| 安全 | vault、路径逃逸、权限撤销、重放、MCP/网络边界、Shell fail closed、脱敏日志、无隐式付费 |
| UI | 同一输入连接、动态展开、栖息点联动、反向拖动无闪烁、无虚假工具卡、深浅色/字体/横屏/高刷 |
| 文件与设备 | SAF 权限/真实读写/预览、设备快照核对、拒绝/撤销、不越权 |
| 插件与酒馆 | 真实插件运行、兼容矩阵、角色独立与授权联动、数据不串、资源安全 |
| 更新 | v42 之后的更高预发行实际可发现、下载、摘要/签名校验、系统安装、镜像错误回退 |
| 正式发布 | CI、实机、许可证、迁移、已知问题和用户批准全部明确 |

## 15. 下一批工作交接（按有效基线）

1. 复核 v0.0.42 HEAD/CI/签名预发行和实机录屏；确认应用内升级路径，保留现有 APK。不要把旧 v36/v37 交接当作当前任务。
2. 同时开展 0.3.0-alpha.1 独立 runtime/SDK 迁移研究及兼容候选，保留旧 pin；先核官方升级指南和真实 package/SDK API，建立取消、ctx.agents、SessionData、热重载回归。
3. 按统一 Composer Host + dock + mascot 动态锚点重构，而不是再次微调 dp；修输入法/侧栏/sheet 可中断手势。验证 UI 后再宣称达到参考体验。
4. 持久 Workspace、统一会话生命周期、真实工具 registry、权限/计划/事件/产物主线；优先解决此前03/04真机失败和真实上下文/模型状态，再补手机、插件、远程。
5. 建立 runtime 体积对照与轻量更新、发布/镜像闭环。所有改动并行维护独立对标矩阵、专项验收及当前证据；后续进入独立酒馆及超越基准的功能。

本次仅重写总纲，不变更产品源码、runtime pin、签名、版本、稳定分支或发布。未重新执行测试；0.0.42 的未确认项仍未确认。今后任何会话接续应以实际分支 HEAD 与用户最新明确要求校正本文，不隐瞒缺口，不将历史失败抹去。
