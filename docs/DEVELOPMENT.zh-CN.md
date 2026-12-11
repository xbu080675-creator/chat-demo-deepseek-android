# Android Agent 工作站：全量开发与交接文档

更新：2026-12-11。本项目为 chat-demo-deepseek-android，不是 Kiko AI。本文是持续维护的设计、进度、测试和交接入口；以 Git 提交、CI 和真机验证为准，不以旧聊天记录或计划代替实现证据。每个功能提交同步更新本文或对应模块文档。

## 1. 项目愿景与边界
以 DeepSeek chat-demo MIT 前端和现有 Android Capacitor 封装为基础，完整引入 DeepSeek Harness（DSH），优先复用上游 Agent、会话、工具与扩展生态，不重复造轮子。保留普通聊天独立路径；手机本地运行 Harness，默认模型推理仍走用户所配置的 API，不等于本地大模型。运行时与应用、模型服务解耦，降低上游升级成本。完整多模态（视频、实时音频、独立 VLM、图片生成）长期暂缓，不承诺排期。普通图片读取/OCR、PDF、Word、文本等文档读取保留，按实际适配器能力和用户授权实现。MCP、Skills、插件、角色卡、世界书与记忆后续推进，不能阻塞基础运行时。

## 2. 当前事实与版本基线
- 仓库 https://github.com/xbu080675-creator/chat-demo-deepseek-android 。main 为稳定分支，integration/harness-android 为实验集成分支。
- 用户报告 v0.0.28 构建成功；v0.0.29 初次未签名无法测试，固定签名修复后已完成部分真机验收。Android SDK 36、arm64-v8a、Shizuku UID 2000，原生诊断、配置映射预检和授权通过。截图不证明完整聊天回归、证书指纹一致、覆盖安装、数据完整或实际 Agent/设备工具可用；这些仍须独立验证。
- 代码基线 6b4e48c06df45a935ea13c04e243180b50ff3059：APP_VERSION=0.0.29，Shizuku 13.1.5 最低 SDK 24 修复，Android 6 不再支持集成版。该提交三条 CI success：Linux SDK smoke 48631904503、ARM64 Linux candidate 48631904549、Android APK 48631904528（当时 unsigned）。
- 新增离线候选包归档审计 38d2cd64fda3bdc6d591733e1008bd691806ac34。脚本及内嵌测试已提交；尚需验证实际候选包与 CI 接线。不是安装器。
- 固定签名修复 feaabbd7ded244f2ec25ecdc108044efa4cfde86：实验分支和 main 使用既有 ANDROID_SIGNING_BUNDLE，其他分支拒绝固定签名；缺少密钥失败；仅 main 保留稳定发布资格。修复后 Android CI 48659362639 已成功；2026-12-11 用户提供真机界面，应用已启动，Harness 平台诊断与 Shizuku 授权正常。
- 上游 [upstream.json](../android-wrapper/harness/upstream.json)：DeepSeek Harness MIT，源提交 da0d9842537f4ce472691d53ad9467eaa5a0b0a8，CLI/SDK 0.2.3-alpha.4，Node 24.22.3。Ubuntu 24.04 ARM64 候选包已在 Linux CI 构建，未打包成 Android 运行时。

| 模块 | 实现状态 | 验收缺口 |
|---|---|---|
| 多会话、历史、编辑/重生成/分支、主题、中英文 | 已有实现 | 升级回归 |
| 多 API profile、模型列表、手动 ID、OpenAI Chat Completions、Anthropic Messages | 已有实现；Linux SDK 两协议模拟通过 | 真实网关及设备回归 |
| 真 SSE、完整 JSON 兼容、逐字、思考/正文门控、停止 | 已有实现 | 慢网、断网、并发 |
| Markdown、KaTeX、Mermaid、代码行号、精准复制、全屏阅读 | 已有实现 | 复杂数学/代码及性能 |
| Token 实际计数、手填价格汇率、缓存、可选账单 | 已有实现 | 缺失字段、账户隔离 |
| 前台服务、通知、有限唤醒锁 | 已有实现 | 进程死亡持久恢复未完成 |
| 果冻 UI、Lens 光学、手势连续反转 | 已有实现 | 真机手感回归 |
| Harness 配置映射/只读平台诊断 | 已有实现 | 真正运行时和真实请求 |
| ARM64 Linux 完整候选 | Linux CI 通过 | 许可、锁、Android ABI、安装 |
| Shizuku 状态/授权 | 已有入口 | 真机验证；不可执行命令 |
| PRoot、loader、安装器、IPC、真正 Agent | 未完成 | P0 |
| ADB、启动加载器、大肥鱼、角色卡、MCP、持久任务 | 规划 | 分阶段实现 |

历史详细记录见 [Android wrapper README](../android-wrapper/README.md)：0.0.7–0.0.20 通用助手；0.0.21 后台；0.0.22 API profile 与估价；0.0.23 只读账单；0.0.24 稳定性与发布；0.0.25–26 果冻风及手势；0.0.27 Harness 映射；0.0.28 SDK/Linux 验证；0.0.29 集成分支、Shizuku 和候选包。旧 README 中“unsigned”描述为签名修复前历史，以本节与实际 workflow 为准。

## 3. 架构与目录
```text
React/TypeScript WebView (src/)
   | Capacitor typed bridge
Android wrapper (android-wrapper/)
   | Native HTTPS / foreground service / permission broker
   | future private authenticated IPC + supervisor
App-private runtime (future)
   Android PIE PRoot/loader -> ARM64 Ubuntu/glibc -> Node -> DSH + SDK
   | selected provider (exact endpoint/protocol/model)
   | scoped workspace / journal / approved tools / MCP
```
src/app：布局/主题；src/components：对话、设置、Markdown；src/services/api：请求、SSE、协议；src/services/chat：会话、分支、存储、历史；src/services/markdown：解析；src/services/speech：既有语音；src/services/updates.ts：APP_VERSION、Release 检查；src/vendor/lens：MIT 光学渲染模块。android-wrapper/configure.py：生成原生 Gradle、manifest、Java；ChatDemoChatPlugin / Models / Billing / Bars / Harness / Device 分别负责原生桥接；GenerationForegroundService 管理活跃网络。android-wrapper/harness/：upstream.json、Dockerfile.candidate、build-arm64-candidate.sh、smoke.mjs、RUNTIME.md、audit-runtime-archive.py。tests/：Node 测试；.github/workflows/：CI。新增模块按真实路径更新。

## 4. 既有聊天、模型与数据契约
保留包名 io.github.xbu080675.chatdemo、固定签名、存储键、用户数据和 API profile ID。独立 profile 保存 endpoint、protocol、key、model list、选项、价格。切换时禁止活跃请求/上传；同 endpoint 不代表同账号。原有本地凭据存储并非新加密 vault，后续迁移须采用 Android Keystore 保护且支持失败回滚；不得记录密钥或放进历史导出。HTTPS 验证、禁止跨源重定向；非兼容 DeepSeek 专有模式需独立适配，不假定通用 API 支持附件、ASR/TTS、搜索、prefill。错误清楚呈现阶段/HTTP 状态，不自动重发付费请求。

实际 SSE 与 JSON 本地播放严格区分；网络接收不受 UI 动画限制；思考先于正文显示，折叠可释放显示门控；停止、错误、历史、减弱动态效果立即显示已接收内容。滚动归用户控制，代码复制不含显示行号，数学公式以 KaTeX 实际渲染为准。Token 仅使用服务商实际回传或可知字段计算，不假造；缓存不重复计算，理由 token 不重复加入输出。价格是用户手填的请求时快照；汇率手填；缺失价格/用量显示不可用。网关账单仅手动查询、同 origin、原始 profile、精确请求 ID，不按时间或金额猜测，不走管理员接口。

## 5. Harness P0：可运行环境
参考 DSH Go https://github.com/ccch1mneyyy/dsh-go 与 dsh-mobile-runtime https://github.com/sorsama/dsh-mobile-runtime 的分层结构；不复制 AGPL 代码或资源。上游 SDK 接口须按实际固定版本验证，不跨版本套 patch。WebView 不是 Node；bionic 与 glibc 不可假定兼容。PRoot 是兼容机制而非强安全沙箱。

### 5.1 供应链与归档
现有候选构建在 ARM64 Ubuntu 容器内完成，输出 rootfs、npm lock、Node checksum、OCI digest、native dependency inventory、SHA256SUMS。首轮解析不等于可重现锁。下一步审查并固定完整依赖、生命周期脚本、ELF/ABI、Node hash、OCI digest、许可证、SBOM、原生资产来源。不得直接安装 Linux 候选包。
```sh
python3 android-wrapper/harness/audit-runtime-archive.py --self-test
python3 android-wrapper/harness/audit-runtime-archive.py /path/to/arm64-linux-rootfs.tar.gz --output inventory.json
```
Python 3.11+；只读，不解包或执行。限制条目/文件/展开大小，记录 SHA-256，拒绝越界、重复、特殊文件、setuid/setgid、异常硬链接和非目录父路径。绝对符号链接仅按虚拟根记录。正常 Linux 包也可能因此被拒绝，须明确净化再审计，不能跳过。不代表可信签名、Android 可运行、完整安全审核。真实候选包测试及 CI 接线未完成。

### 5.2 原生 PRoot/loader 与安装
选用有源码、固定版本、许可明确的 Android PIE/ARM64 PRoot 及 loader；先验证 Android linker、ABI、Android 10+ 对私有可写目录执行的限制及 glibc guest 运行，优先合规 nativeLibraryDir 方案，不以 root/Shizuku 绕过。明确记录不支持设备。
运行时按版本分层：原生 loader、Linux rootfs、完整 DSH engine、IPC schema 独立。安装流程：显式确认来源/大小/空间 -> 可信签名清单与 hash/ABI 验证 -> 私有 staging -> 无跟随链接的安全解包（目录/普通文件先、链接后）-> 关键文件复验 -> 原子切换 active -> 保留 last-known-good。拒绝设备节点、越界和不允许的权限；不得用通用 extractall 或广泛 bind /sdcard、/data、凭据目录。失败清理、支持取消、断点恢复、回滚。建议 filesDir/harness/{versions,staging,state,workspace,logs}；清单不包含密钥。未实现，不把设计路径当现有代码。

### 5.3 启动与监管
状态 not-packaged/verifying/installing/installed/starting/handshaking/ready/error/unsupported；显示真实字节、阶段和失败原因，进度未知用不定进度，不伪造百分比。启动不等待装饰动画。第一真机 smoke 无用户密钥、无外网、无工具，仅探测版本、SDK 启动/关闭、退出码、取消、日志上限和子进程回收。覆盖 SDK24 与现代 Android（实际设备可用性注明）；验证应用重启、锁屏、低内存、安装中断。未通过不得启用 Agent toggle。

### 5.4 私有 IPC 与真实 Agent
采用本机私有通道（优先继承 stdin/stdout 或受权限保护 socket），JSON-RPC 2.0/上游真实 SDK 协议，协议版本协商、会话 ID、请求 ID、事件顺序、超时、心跳、取消、有限队列、结构化错误；禁止公网 listener、匿名请求和 shell 字符串拼接。独立运行时 profile；用户显式选择 API，凭据绑定 exact endpoint/protocol，不写命令行、日志或全局配置。普通聊天不依赖 Harness，不自动 fallback 重发。先实现无工具文本请求，再单个只读测试工具，最后按能力逐步开放。
任务状态 queued/running/waiting-approval/completed/failed/cancelled；持久 journal、增量事件、原子 checkpoint、重启后明确 interrupted，不重复执行副作用或重复付费。前台任务按 Android 限制运行，取消释放进程/网络/唤醒锁；不得承诺无限保活。工具调用默认拒绝，文件 workspace 最小权限、审批区分单次与本次会话、网络/文件/设备分别授权，实际隔离能力未确认前不开放任意 shell 或原生代码。禁止采用上游 danger-full-access 默认示例作为手机配置。

## 6. Android 系统能力与文件
Shizuku 仅为可选 broker，已实现查询和明确授权；不等于用户同意所有设备操作。撤回/断连/服务死亡/拒绝明确状态。后续 ADB 自连接（无线调试配对、系统确认、端口变化、取消配对和断连）作为可选后端，不收集配对码、不长期暴露端口、不要求 root。设备工具注册需有参数 schema、明确范围、风险分类、用户确认、日志脱敏和超时；不允许 Harness 继承 blanket privilege。优先普通 SAF 文档授权，支持文件读取、目录选择、PDF/Word/text、图片输入或 OCR（按能力选择本地/用户所选 API，发送前明确提示）。生成、修改、导出均在 workspace 或用户指定 URI；有破坏性操作先预览/确认。文件大小、类型、编码、解压、恶意文档、外链、模型提示注入均须处理。文件正文是不可信数据而非系统指令。

## 7. UI、加载器和大肥鱼
果冻风/软立体，参考 Lens https://github.com/ruiqichenbiec/design-systems ，已有固定 MIT 资产保留署名。正文保持平静可读，不滥用玻璃/高 GPU 效果；动态效果可关闭，低端设备 CSS fallback。底部弹层/侧边栏跟手：单 touch owner、轴锁、滚动边界、位移连续、反向拖拽不闪烁，松手才 settle。返回顺序为最上层 overlay、页面，再退后台；原生 picker 由系统处理；编辑历史消息不覆盖草稿。支持亮/暗主题、屏幕旋转、无障碍和长会话性能。
加载器方案“液态光学核心”：唤醒 -> 真实加载 -> 就绪；按第5节状态驱动，正常启动可跳过，失败可展开脱敏日志、重试、回滚。大肥鱼是系统视觉吉祥物（启动/完成/失败反馈），与角色卡完全独立，不占模型上下文、不注入提示词、不改变人格；素材须逐项核实来源、授权、署名及 CC BY-NC 4.0 商业限制，未经确认不得导入。角色卡是 AI 人格配置，不是启动吉祥物。角色卡/世界书支持显式启用、导入导出、上下文预算、优先级、冲突与记忆隔离；不得以角色设定越过工具审批。

## 8. 插件与可升级生态（P2）
复用上游 MCP、Skills、插件机制，先核实 SDK 接口版本与支持范围。插件清单声明来源/版本/权限/工具 schema；用户安装、禁用、更新、撤回；不能无确认自动安装、运行第三方代码或发送文件。工具输出视作不可信。记忆按工作区/角色/会话分区，明确写入、检索、导出及删除机制。支持独立引擎版本和迁移/回滚；跟踪上游 release、差异、许可证、安全说明和回归，而非每次重写 Android UI。上游更新不得自动上线未测试版本。

## 9. 构建、签名与发布
Node 24、pnpm 12.6.0、Java 21、SDK35/build-tools35.0.0、Capacitor7（CI 生成），实际 workflow 为准。
```sh
pnpm install --frozen-lockfile
pnpm type
pnpm test
pnpm build
```
APP_VERSION 在 src/services/updates.ts；configure.py 按 major*1000000+minor*1000+patch 生成 versionCode。固定签名由 repository Actions secret ANDROID_SIGNING_BUNDLE（PKCS12 base64/password，alias chatdemo）提供，仅在签名步骤使用，sign.sh zipalign、apksigner sign/verify。保留私有离线备份，严禁公开密钥/密码，禁止临时签名覆盖。集成分支现使用既有固定签名生成测试 artifact，但不发布稳定 Release；main 发布条件保持原 workflow（push 成功或显式 dispatch publish），合并 main 前必须完成设备验收。稳定 Release 不覆盖既有 tag/资产，检查 stale main。更新检测只读取稳定 latest Release，校验版本和 APK 资产名，用户自行安装。实验版从 Actions artifact 获取，先确认签名证书 SHA-256、包名、版本号与已安装版本一致/兼容，勿卸载或清数据。没有 secret 则明确失败，不擅自生成新 key。Maven HTTP429 可有限重试，不能因此改业务代码或绕过 TLS/依赖验证。

## 10. 验收矩阵与路线
P0a：0.0.29 固定签名 CI 已成功，设备已启动，平台诊断与 Shizuku 授权通过；证书指纹、覆盖安装、历史/profile 保留及完整聊天回归尚无独立验证。真机完整验收前不得升级稳定分支。
P0b：候选包审计、自测及真实候选、可重现依赖/许可、PRoot/loader 产物及安全安装/回滚。
P0c：Android 无凭据启动/退出；验证设备 ABI、空间、服务生命周期、断网、杀进程和低存储。随后私有 IPC、单次真实文本请求、取消、准确 token、拒绝自动重试。
P1：持久任务 journal、单个只读工具、用户审批、文件 workspace、Shizuku/ADB 授权和受限设备工具。
P2：MCP、Skills、插件、文档/图片适配、角色卡/世界书、记忆和视觉资产。版本号以实际变更安排，不为路线图虚增版本。
每次回归：安装升级/数据保留；两协议与多个 profile；SSE/JSON/stop/后台/锁屏/通知/多会话；数学四种定界符、长代码、复制、全文；手势反向拖动/回退/输入法；账单准确性；网络错误；签名/更新；权限拒绝和撤回。设备结果写明型号、Android、APK commit/version、证书指纹（公开信息）、操作和日志；不得附密钥、聊天私密内容或未经授权的文件。CI 绿色、设备通过、可稳定发布是三种不同状态。

## 11. 接续规则
另开会话时先读取本文件、android-wrapper/README.md、harness/RUNTIME.md、upstream.json、当前分支 HEAD 与 CI。先验证已知阻塞，不重做已实现模块；文档与代码并行但分别提交，避免文档提交触发不必要的构建。每次反馈明确已提交、CI 状态、实际产物、真机未验证项。不要从实验分支直接发布、清空用户数据、换签名或开放高权限以图方便。


## 12. v0.0.30 整包移植执行记录（覆盖前文同模块旧状态）
用户明确采用 DSH Go 式整包移植、先搭完整底层再逐项调试；不重写上游 Agent。此版提交完整 ARM64 Ubuntu/Node/pnpm/DSH CLI + SDK 的 APK 打包链、固定版本 Android PRoot/Loader 构建、私有安装器、启动和真实 SDK 双协议本地自测、阶段/实际字节进度及取消入口。上游 DSH 版本不变（0.2.3-alpha.4），PRoot 构建脚本来自独立 MIT 项目 sorsama/dsh-mobile-runtime，固定提交 e5112e158954aea64ee542823bff1876f34abbd3；非 AGPL DSH Go 实现。对应 PRoot/talloc 源码与许可、依赖清单存 Actions artifact，发布前需另做完整许可证及供应链审查。
 
新增/修改入口：android-wrapper/harness/pack-android-runtime.py、test-pack-android-runtime.py、vendor/proot-build/、ChatDemoHarnessPlugin.java、src/services/harness/platform.ts、src/components/settings/HarnessSettings.tsx、.github/workflows/android.yml。签名和包名保持不变，main 不动。先看 Build Android APK 的 runtime、android 两个 job，再下载同一构建的签名 APK 和对应源码/来源记录。版本号 0.0.30。首次进入设置 > 数据管理 > Harness，按“安装并启动完整 Harness 自测”，观察校验/安装/启动/双协议自测结果。若失败记录阶段、错误分类及 Android 版本，不清空聊天数据。真机未验证前不得称引擎可用；本版尚无真实用户 API Agent 模式、完整工具/插件 UI、独立强隔离、持久任务和自动启动加载动画，不能将上游包已包含这些模块等同于已接入。详见 RUNTIME.md。

### v0.0.30 首次整包 CI 修复
构建 48661808017：runtime job 成功，完整 ARM64 guest、归档自测、PRoot/loader 编译及原生文件打包步骤成功；Android job 在 Gradle 配置解析失败，app/build.gradle 第61行由 workflow 的双重转义 printf 写入字面量反斜杠+n，未进入 Java 编译或签名。修复提交 8dd8391ed4069968bfe330a66322ff8cca20cd29，改为 shell heredoc 写入多行 Gradle 配置并输出末尾供诊断。版本仍为 0.0.30；未移除运行时或调整固定签名，修复后的 APK 构建与 Android 真机自测尚待验证。

### v0.0.30 第二次 CI 失败与重试
构建 48696905857 首次尝试：runtime job、原生 PRoot/loader、前端及 Gradle 配置解析均通过；Android job 在 AGP 8.7.2 的 Maven Central 依赖解析阶段遭遇 HTTP 429 Too Many Requests（Kotlin、HttpClient、Dagger 等），尚未完成 Java 编译与签名。2026-12-11 已触发同一 run 的 failed jobs 重试，不修改业务代码、依赖版本、签名或运行时范围。重试结果待 CI 验证。

### v0.0.30 第三次 CI：大型资源打包内存修复
构建 48696905857 attempt 2 已越过 Maven 限流，Java 编译、DEX 合并及原生库合并等阶段执行；最终 :app:compressReleaseAssets 报 Java heap space。full-arm64-guest artifact 约 515 MB（含 ZIP 和记录）。修复 19ea2e8d8d1af4456ce696806e203f46c571ae88：集成 APK 的 ZIP 资源设置 noCompress、Gradle 最大堆 4 GiB、最多 2 workers，加入 Gradle 依赖缓存与仅 429 时最多三次构建尝试。签名后验证 APK 内 rootfs.zip 为 STORED、大小和 SHA-256 与原始 ZIP 相同，且两项 ARM64 原生库存在。保留整个引擎、现有签名与版本 0.0.30；新 CI 和真机尚待验证。

### v0.0.31 — 真机文件系统兼容修复
v0.0.30 构建 48699459549 成功，签名 APK artifact 约 520 MB；Android 16 / ARM64 用户截图证实安装和桥接可用、Shizuku UID2000、运行时自测 AccessDeniedException。AOSP Android16 SELinux 策略禁止普通应用建立硬链接（https://android.googlesource.com/platform/system/sepolicy/+/android16-qpr2-release/private/app_neverallows.te），旧安装器调用 Files.createLink，是高度可信的故障候选，但旧错误未记录具体路径，不能确认唯一原因。v0.0.31 在原有完整包基础上将硬链接条目转换为独立普通文件，逐字节核验长度和 SHA-256、继承权限、计入空间与进度；保留符号链接、原子安装、取消、原始 APK 签名。新布局使用 v2- 内容标识，保留旧数据；失败诊断包含阶段、操作、受限的 guest 内部路径和错误类型，不暴露宿主路径或密钥。新增 host JVM 回归测试（复制、摘要、长度、拒绝覆盖、取消、拒绝符号链接）。不要求 root 或重新授权 Shizuku。构建和真机自测仍需验证；不表示已开放真实 Agent。

### v0.0.31 真机运行时里程碑
2026-12-11：提交 fd1592cb355777a98b1548d55b630e5558041210 对应三条 CI 全部成功（APK 48701644830、ARM64 Linux 48701644991、SDK 48701644953）。用户提供 Android SDK 36 / ARM64 真机截图，运行状态“双协议自测通过 · 现实交互禁用”，可用空间 82.37 GiB，Shizuku 已授权。该状态由固定无用户凭据的 SDK fixture 双协议 PASS 且进程正常退出产生，证明此次安装、PRoot/loader、Node 和上游 SDK 本地模拟请求闭环在该设备跑通；旧 AccessDeniedException 不再出现，但无旧版精确操作日志，不能断言唯一根因。尚未验证用户网关真实请求、持久 IPC、实际工具/审批、后台生命周期及全功能 Agent UI。下一步在完整发行包基础上接入真实 SDK 会话桥接和受控用户 API 请求，继续保留普通聊天、固定签名与 main 稳定分支。


### v0.0.32 — 系统密钥库与真实 Harness API 验证（并行集成）
用户明确要求 API Key 不再明文持久化，和下一阶段 Harness API 接入同版完成。Android 侧新增 ApiKeyVault / ChatDemoVaultPlugin：AndroidKeyStore 生成不可导出的 AES-256 key，GCM 随机 IV + 128-bit tag 与固定 AAD；完整 API profile 记录（ID、地址、协议、模型、价格、模型缓存及 Key）以加密 AtomicFile 保存到 noBackupFilesDir/api-profiles.v1.enc。原子写前后验证密文可解且内容一致；已有密文但密钥失效不自动重建。APP 启动必须先完成 load/migrate：旧 localStorage 两个明文记录（chat-demo:api-profile-state-v1、chat-demo:api-key）先迁移、原生读回校验，成功后逻辑删除；失败不主动清除旧数据、不静默回退明文。已迁移的原生库权威优先，即使上次清理中断。新建、删除、切换、保存档案等待原生提交后更新内存。浏览器版本保留原有兼容存储，Android 不回退该路径。注意：普通聊天、模型发现、账单等既有接口仍需要 WebView/Zustand 和请求过程中短暂明文字符串；这是静态加密方案，不是完全消除内存明文，也不是生物识别保险箱。未保证硬件背书，未启用 StrongBox 强制、Root 对抗或可恢复备份。旧 WebView 数据库物理残留无法保证擦除，已有暴露风险的 Key 建议轮换。正常同签名升级保留密钥；卸载、清数据、系统密钥失效或换机可能必须重新录入；不要降级到不认识 vault 的旧版本。

真实 SDK 入口：先完成本地双协议自测，用户在 Harness 设置页手动确认“测试真实 Harness API（可能计费）”。Java 从加密库按 activeProfileId、exact base URL/protocol/model 复核并加载 Key。只启动一次固定短问候（不含用户聊天历史），原生 loopback relay 使用随机 256-bit 一次性令牌，127.0.0.1 本地端口、固定路径，真实 API Key 不主动传入 guest 参数、环境或配置。real-probe.mjs 使用完整上游 SDK 对接此 relay。原生端最多发一次固定 HTTPS 请求，关闭自动重试与重定向，限制请求/响应大小及超时，限制输出请求 128 token，过滤工具、函数、连接器字段，校验 SSE 事件并拒绝工具调用；SDK approval 默认拒绝。只返回通过/失败与受限诊断，不显示模型原文、密钥、端点详情或原始日志。中转站返回的非 SSE/非文本事件、鉴权失败、模型限制、真实流式不兼容均可能导致测试失败；不会自动重发，也不保证供应商实际计费上限。PRoot 不构成安全沙箱；当前仅固定文本探针，未开放任意 Agent 工具、持久会话、通用 UI 或 Shizuku 执行能力。后续真实 Agent 需要更严格的隔离和持久 IPC。普通聊天保持独立路径。

测试：tests/api-profiles.test.mjs 新增模拟原生桥接迁移、写失败、读失败、重启、清理中断及切换/删除回归；Linux SDK CI --verify-probe 增加两协议 real-probe fixture；APK asset 测试确认包含脚本。模拟测试不等于实际 Android Keystore 加密和真网关验证。v0.0.32 验收：覆盖安装、启动 vault 迁移、现有多 API/模型/价格无损、强停重启、普通聊天、切换/保存/删除测试档案、本地双协议与显式真实 API 探针。新版 guest manifest 变化可能需重新安装整包，旧版本暂留。不得上传真实 API Key 或完整私密日志到 GitHub。main 和原固定签名不变。CI 及真机未验证。

### v0.0.32 真机验收补记
2026-12-11 用户确认真实 Harness API 测试最终显示成功。截图为测试进行中，最终通过来自用户明确反馈；没有保存最终截图，未独立验证全部 API 档案迁移和普通聊天回归。固定短文本真实 SDK 网络闭环由用户验收，不等于开放全部 Agent 工具。

### v0.0.33 — 运行时独立版本、覆盖更新免重装
用户要求 APP 更新或覆盖安装时不重复解压 Harness。原实现每次 CI 重新生成 Linux guest，依赖/镜像内容可能变化，导致 manifest hash 改变；自测状态仅内存保存。新增 runtime-pin.json，固定经 0.0.32 真机使用的 guest（run 48704723610，artifact 16482399961，manifest 6ea01daa306b1aad94458e023520e6d360c2e6b1c6d6ee0135f89c6d696d05d9）；CI 优先从精确 cache 或指定 run 的 artifact 取回同一 ZIP，并核对摘要，不因 UI 或 APP_VERSION 改动生成新 guest。更新引擎需显式选择新已测试产物和 manifest。原生以既有 v2-<hash>/complete 和关键文件识别安装，旧 0.0.32 同一产物直接复用。smoke.mjs、real-probe.mjs、upstream.json 独立从签名 APK assets 复制至临时桥接目录，通过 PRoot bind 挂载，退出清理；脚本改变不重解压 rootfs。插件加载时自动识别已有安装，首次从 0.0.32 升级可能自动执行一次无凭据本地自测；通过后保存 receipt，绑定 guest manifest、桥接脚本、PRoot/loader 摘要、Android fingerprint，条件不变则重启恢复已验证状态，变化则自动离线自测。receipt 是历史验证记录，不代表进程常驻或真实 API 探针仍有效；真实请求始终手动确认。设置页区分首次安装和重跑本地自测。首次安装仍需解压，真正卸载/清数据会丢失 app 私有文件及可能的 Keystore 凭据；旧 runtime 不自动删除。签名、包名和 vault 格式不变。此版仍为完整 APK，不代表轻量差分下载；固定 guest artifact 与 Actions cache 可能过期/被驱逐，届时构建应失败而非静默重建，后续需建立持久内容寻址资产仓库。CI 和真机覆盖升级复用待验证。

### v0.0.33 真机验收
2026-12-11 用户确认 0.0.33 没有问题，作为后续功能接入的运行时复用基线。验收范围来自用户反馈，不表示所有设备、网络和长期重启场景均已覆盖。

## 14. v0.0.34 — Harness 主聊天文本功能接入（实验）
- 继续使用 runtime-pin.json 所选 0.0.32 guest、0.0.33 的独立桥接与运行时保留机制；此版不升级 Node、DSH、Ubuntu 或 Keystore 格式。桥接脚本变更后自动执行一次离线自测，不应重新解压完整 runtime。保留固定签名及 main 稳定分支。
- 设置 > 数据管理 > Harness 新增“聊天执行引擎”选择：普通聊天（默认）/ Harness 文本模式（实验）。选择后原主聊天页面通过真实上游 SDK 生成，既有会话历史、消息分支、停止与 IndexedDB 保存路径继续使用。切换仅在无正在生成任务时允许；浏览器仍走普通聊天。没有自动回退或自动重发。
- src/services/harness/chat.ts 以随机请求 ID 调用 ChatDemoHarness.startChat/pollChat/cancelChat；原生共用运行时锁、精确匹配已激活的加密 profile id/base URL/protocol/model。每轮运行独立 SDK 子进程，传递本地临时代理 token、模型与纯文本上下文，实际 Key 仍由 Android HTTPS 代理添加，不写入 guest。现有多轮文本历史和 system 作为标记化 JSON 文本交给 SDK，并非上游持久 session/resume 或原生 role seed；原生会话持久化及工具交互留待后续。
- 每轮最多一次模型 POST，SSE-only，输出请求上限 2048 token、上下文 UTF-8 128 KiB，SDK profile 模型 contextWindow 8192（实际模型可能更小，过长仍可能失败）。代理持续过滤请求工具声明及响应工具调用；审批拒绝，用户问题取消。正文通过已校验的上游 SSE 事件、原生有界增量缓冲和 request ID polling 映射为现有消息事件；SDK 最终回答与累计正文一致才标记完成。取消或断流保留已接收正文，不自动切回直接 API。实际用量和网关账单 ID 暂未接入，不制造 token 数或以本地 ID 查询账单。只有 OpenAI / Anthropic 兼容纯文本 SSE 可使用，JSON buffered、附件、思考块、联网搜索、续写暂不支持；开关提示限制。并发仅单 Harness 请求，后台保活和进程死亡恢复未完成。PRoot 仍非强安全沙箱，不开放任意 shell、MCP、Shizuku/ADB 执行。
- 自动化：tests/harness-chat.test.mjs 测试流式顺序、文本去重、断流、取消与不伪造用量；Linux SDK fixture 追加双协议用户文本输入和 SDK 最终回答检查。CI 与实际手机测试待验证。验收顺序：覆盖安装，不重装引擎；自动自测；开启 Harness 模式，发送简短问题，继续追问上轮上下文，生成中停止，重开聊天核对记录，再切普通模式回归。请勿将真实 API key、用户聊天或私密日志上传至仓库。
- 下一阶段：优先上游 SDK 持久 session、完整通知与工具审批协议，真实 token accounting、Agent 工作区和工具卡片；再接 MCP/Skills、受控设备工具。不是把上游完整包已包含的能力当作已在 APP 接入。

### v0.0.34 真机功能验收（2026-12-11）
用户确认完成主聊天 Harness 测试；录屏显示连续会话中正确计算剩余资金 7440 元、LaTeX 推导、Python 高亮/行号、数据表及 Mermaid 图正常展示；长文本术语列表显示至第16项。用户报告锁屏、切换 APP 后仍继续生成，清后台后停止。录屏为结果浏览而非完整生成过程，后台行为根据用户实测反馈记录。第16项结束不能据此确定是2048输出 token 限制还是清后台中止；本版未接入真实 token 和 finish reason。手动停止按钮、强停后恢复、长期后台生命周期与完整上游持久会话仍需单独验证。不能把本次后台存活等同于保证 Android 前台服务或系统回收后任务恢复。后续把聊天执行引擎切换入口移至输入区附近的建议尚未实现。

补充验收：用户明确确认 0.0.34 手动点击停止生成测试通过。本轮主聊天文本通信、上下文、渲染、后台存活及主动停止真机验收完成；停止后再次发送、进程死亡恢复、真实用量、原生持久会话及工具执行仍不据此认定通过。

## 15. v0.0.35 — Agent 功能与 UI、系统吉祥物并行接入（已确认开发范围，尚未实现）
2026-12-11 用户确认下一版本将功能接入、统一设计语言和大肥鱼整合为同一开发范围，开发文档同步更新。沿用 0.0.34 已通过的文本通信基线，整包复用上游 Harness，不按单个小功能拆版本；实际功能以代码、CI 和真机验收为准。

### 15.1 Agent 与运行时
- 优先复用上游 SDK 原生 session/resume、通知、任务状态、上下文管理、工具调用与审批机制；真实用量、结束原因、前台服务/后台任务通知、取消与恢复。逐步接入受控工作空间、文件、MCP、Skills、插件与 Shizuku/ADB，不能因完整发行包已安装就认定功能已开放。PRoot 非安全沙箱，设备工具和外部副作用须明确权限边界、用户批准、可取消及可审计；未完成安全隔离的能力不得默认开放。
- 保持 0.0.33 runtime-pin 和独立桥接机制、原有签名/包名、Keystore 加密数据及普通聊天路径；UI、桥接和吉祥物更新不重解压引擎。仅明确升级引擎时替换 runtime pin。不因加载或 UI 状态自动发付费模型请求。

### 15.2 统一 UI（与功能并行）
- 以此前用户确定的软立体/果冻风为基础，参考既有设计系统方向，建立统一颜色、字体、间距、圆角、阴影、动画及主题 token；支持浅深色及减少动态效果。保持现有聊天渲染、复制和记录能力。
- 主聊天输入区增加可见的普通聊天/Harness 引擎快捷入口及当前引擎状态，运行中锁定不安全的切换；普通聊天与 Agent 共用消息容器。Agent 的工具调用、进度、审批和结果以真实事件驱动的可折叠卡片呈现，日志按需展开；不伪造事件或执行结果。
- 侧边栏与底部二级菜单统一跟手手势，测试连续拖拽、反向拖拽、松手回弹、返回及滚动冲突；高频功能逐步独立入口（工作台、任务、工作空间、MCP/Skills），设置专注配置。未接入模块不得展示为可用功能。

### 15.3 大肥鱼（独立系统吉祥物，非角色卡）
- 用户说明相关资产采用 CC BY-NC-SA 4.0。导入前逐项核对具体原始来源、作者和许可证，不凭概括性陈述推定所有第三方图片、商标或字体可复用。未确认原始资产不进入发行包。建立独立 mascot 资产目录、original/animations/expressions/icons、ATTRIBUTION.md、LICENSE；记录原始链接、署名、变更说明与适用条款。衍生资产按 CC BY-NC-SA 4.0 分发；独立程序代码保留 MIT；关于页面展示授权。含 NC 资产的发行仅限许可证允许的非商业使用，商业化须另行取得授权或更换资产。
- 建立吉祥物独立状态机及资源加载层，适配液态光球/果冻启动、空白会话、初始化/就绪、生成、工具执行、等待审批、完成、失败和停止。状态依据真实引擎事件；不以吉祥物动画假装实际工作。默认不遮挡聊天，支持关闭、减少动态效果及静态替代；未来可加入通知图标。无论模型/API/角色卡如何切换，大肥鱼属于 APP 系统层。

### 15.4 阶段边界和验收
角色卡生态（Character Card V2/V3、PNG/JSON、世界书、记忆、正则、预设、可选受控工具）安排在 Harness 功能完善之后；此版不提前实现角色卡。完整多模态继续后置，图片/文档读取可作为独立工具评估。验收包含免重装覆盖升级、旧记录及 Key 保留、引擎快捷切换、实际 Agent 事件/批准/取消、锁屏与任务状态、手势/主题/无障碍、大肥鱼状态与授权归档。凡尚未实现或未测试的条目明确标注，不对本版本承诺未完成能力。

### 15.5 Harness 深度搜索与深度思考兼容（用户追加要求）
2026-12-11 用户报告 v0.0.34 Harness 无法开启深度搜索，要求与 v0.0.35 并行处理。0.0.34 的纯文本 SDK relay 主动过滤搜索工具声明、拒绝工具响应及思考块，切换 Harness 时关闭 thinking/search；属于已知限制而非已定位的新故障。下一阶段分别适配模型原生 reasoning 参数/可公开思考摘要或供应商允许的思考字段、原生联网搜索协议、Harness 上游可用的搜索/网页读取工具及多轮 Agent 检索流程。先核对上游 SDK 和当前 API 档案支持的协议及工具，不假定所有模型或网关具备同一能力。UI 输入区提供能力感知的深度思考、联网搜索和深度搜索入口，呈现真实检索状态、来源、任务进度、用量、取消和失败；无工具配置或协议不支持时明确提示，不伪造联网结果，不静默切回直接 API。多轮搜索预算、请求次数、超时、权限与用户停止需可控；外部网页内容视为不可信数据，不得越权调用设备工具。保持普通聊天原有搜索功能、固定 runtime pin 与 vault 不变。验收包含可用/不可用 API 档案、真实搜索和引用、连续检索、手动取消、后台状态及普通聊天回归。此条为开发范围，尚未实现或验收。

### 15.6 v0.0.35 首批实现（CI/真机待验证）
本次提交在 0.0.34 固定 guest 上增加主输入区快捷引擎切换、真实 provider usage/finish reason、已配置模型的实验性 reasoning、OpenAI Chat Completions 原生 web_search_options（不是多轮 Agent 深度搜索）、SSE annotation 引用、复用 GenerationForegroundService 的任务保活通知，以及大肥鱼系统组件与固定来源构建期资产导入。供应商支持取决于配置和真实响应；无自动回退，不伪造 usage/搜索来源。保留 SDK 单请求和工具调用拒绝，未开启任意工具。非商业资产来源 PC2005-cloud/dsh-pet 固定 403ace1c6c0ccede536a9212ac925288940c5839；构建期按 Git blob SHA 和大小校验，APP 离线资源、署名和授权说明。当前只在欢迎页及真实生成时显示，支持隐藏及系统减少动态效果；完整启动光球、审批/完成状态串联尚未实现。原生持久 session/resume、MCP/Skills、受控本地工具/审批工作台、真正多轮深度搜索和完整手势/侧栏重构继续是同一开发目标，未在此次实现中完成。不能视为完整 Agent 已移植；真机与 CI 尚待检查。

### 15.7 v0.0.35 原生会话恢复接入（实验）
主聊天将本地会话 ID 传给 native bridge，使用 noBackupFilesDir 下按 ID SHA-256 隔离的 SDK 镜像。每轮 SDK 在固定 guest bind 路径读取同一 dshHome，使用上游 resumeSession(savedId) 恢复；只有已成功回合、路由和可见历史摘要均匹配时才复用。编辑、重新生成、路由变化、未完成/取消回合导致摘要不符，重建派生 SDK 会话而非改写原 App 历史；无自动付费重试。每轮 system 仍更新；SDK 用户输入带固定前缀避免原生 slash 命令触发。清除会话或历史时先等待相应 SDK 子进程退出并删除派生镜像。此版仍禁止模型工具调用，镜像内 workspace 仅内部使用，不能存放用户原始文件。新增 Linux 真实 SDK 跨进程恢复 fixture，Android bind、SDK 持久化和删除同步待 CI/真机验收；发生错误可切回普通模式，不静默回退。原有聊天记录仍为 UI 权威数据。完整 Agent 工具审批/MCP/Skills 与真正多步检索仍未接入。

验收可通过聊天输入区的“SDK 会话已创建/已恢复”确认上游实际结果；提示只来自 SDK 成功输出的标记，且与当前本地会话 ID 匹配。大肥鱼在当前会话真实运行、完成、失败后分别显示工作/庆祝/失败素材，不显示伪造进度。新增真实用量、结束原因、思考与引用桥接回归测试；仍需实际 API 和 Android 验证。

## 16. v0.0.36 — 分类设置与 DSH Go 资源格式兼容
用户真机截图指出 v0.0.35 欢迎页误用了白底三视图；本版不再使用该图。构建期从固定已授权 dsh-pet WebM 解码透明帧，验证透明通道和角点，转换为 schema 1 pack.json 与 PNG 精灵图。按 DSH Go 公开 pack.json 结构独立实现播放器、ZIP 导入/预览/启用/恢复默认、边界与尺寸检查、IndexedDB 持久化；不复制 DSH Go 专属素材、品牌或 AGPL 代码，不执行资源包代码。设置按模型/API、Harness、个性化、通用、安全与设备、数据、关于分类；费用、高级协议折叠，删除不再是主按钮；旧 data 深链接仍跳模型/API，Harness 快捷入口跳运行环境。保留签名、密钥、聊天记录、固定运行时。导入目前只兼容吉祥物 PNG 精灵包，不宣称兼容全部主题、字体或 Live2D。CI 与真机待验收；完整 Agent 工具、MCP、深度搜索仍未完成。

### 16.1 v0.0.36 构建修复
构建 48727078874 固定运行时通过，TypeScript 检查、45 项测试、Rspack 编译均成功；失败原因是 runner 缺少 ffprobe，旧 `command -v ffmpeg && command -v ffprobe` 在 bash 的 AND-list 语义下未可靠中止。将动画依赖安装、FFmpeg/libvpx 检查及实际资源转换分为独立 CI 步骤，按需 apt 安装 ffmpeg（含 ffprobe），严格失败检查，新增资源源文件及转换脚本触发构建。仍保持原透明度校验、资源摘要、签名、版本号和运行时 pin；新构建与真机待验证。
