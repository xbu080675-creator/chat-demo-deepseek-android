# DSH Go 二次开发迁移决议与接续清单（2026-12-12）

用户已确认：经原作者群及管理团队沟通，允许基于 DSH Go 二次开发，按协议办理；本次用户同意切换技术底座。此为用户报告，不作为独立素材授权书。此前“不 Fork、不基于 DSH Go”是历史方案，现停止作为新产品约束。

## 基线与仓库

- 旧工程 chat-demo-deepseek-android 保留，原 React/Capacitor 源码、历史、签名、版本、运行时和用户数据不变。旧开发分支最后产品代码提交 e0ee584f3b38d4a7d7543110ab2a1ed9d931cd6f，v0.0.43 [Android CI](https://github.com/xbu080675-creator/chat-demo-deepseek-android/actions/runs/48947155849) 成功；真机验收未确认。旧仓库不直接覆盖为新 Flutter 工程。
- 新工程优先独立 Fork 完整上游历史：[DSH Go v1.8.2](https://github.com/ccch1mneyyy/dsh-Go/releases/tag/v1.8.2)，固定提交 2a5a8514ca31769e064af496e60042e4b87600f0。以稳定 tag 开发，不将 main HEAD 自动当作正式版。
- 当前连接器没有创建仓库/Fork 接口，已查账户仓库清单，未见 DSH Go Fork。用户需在 [GitHub Fork 页面](https://github.com/ccch1mneyyy/dsh-Go/fork) 创建新仓库并授予连接器访问。此文档提交不等于 Fork、迁移、构建或发布已完成。
- 新仓库保留 upstream remote、未改动的上游追踪分支和独立开发分支，不修改原作者仓库，不强推；命名、包名、版本体系待用户确定。旧项目不是 Kiko AI。

## 授权与发行边界

- [LICENSE](https://github.com/ccch1mneyyy/dsh-Go/blob/v1.8.2/LICENSE) AGPL-3.0；sdk/、examples/ 原有 MIT 及第三方各自许可证保留。公开二改明确注明上游及修改记录，提供对应完整源码及必要构建/安装信息，网络交互源码提供义务依 AGPL 条款处理。保留版权和通知，核查 [THIRD_PARTY_NOTICES](https://github.com/ccch1mneyyy/dsh-Go/blob/v1.8.2/THIRD_PARTY_NOTICES.md)。
- [ASSETS.md](https://github.com/ccch1mneyyy/dsh-Go/blob/v1.8.2/ASSETS.md) 将名称、品牌图形、Deepy、鲸娘、小粉鱼等排除于 AGPL；仅原仓库构建/测试许可不能推导为衍生品发布授权。公开发行前替换启动图标、品牌、宠物、贴纸、展示页、二维码及相关资源，或取得明确单独授权。旧大肥鱼资源见旧工程 ATTRIBUTION，记录 CC BY-NC-SA 4.0，须核实授权链并保留署名、非商业与相同方式共享条件；不将独立素材自动声明 AGPL。
- 禁用原作者内测 token、发布密钥、默认更新渠道及自有服务标识。独立 applicationId 与签名，先并行安装验证；不卸载原应用、不直接读取其他 APP 私有数据。用户显式导入/导出，明确数据映射、兼容与回退。不得自动搬运 API 密钥、聊天或账户。

## 技术路线

1. 保留 Flutter + Android Kotlin + 原生 DSH Go runtime、bridge、官方 SDK、插件及酒馆。先在新仓库建立可独立构建的 Android ARM64 基线，检查上游 CI 自托管 release runner、签名和服务依赖；改为自己的测试构建，不调用原作者发布基础设施。上游 README 指定 Linux x86_64、JDK17、Flutter 3.47.7、Dart ^3.13.4；以固定 tag 的实际工具链为准。
2. 继承其引导、后台解压、版本复用、分层升级、进程恢复、动态 composer/dock/pet、真实会话、权限、设备操作、插件、更新机制。保持运行时独立生命周期：普通 UI 改动不重建 guest；严格缓存/校验，只有运行时输入改变或必要修复才执行对应构建与验证。
3. 上游 v1.8.2 的 runtime/build-runtime.sh 默认 DSH 0.2.2-rc.1、Node 24.22.1、revision r15；与旧工程 0.2.3-alpha.4 不同。先保持新底座原 pin 验证，随后独立适配 0.3.0-alpha.1（上游 commit 741a7ae1a55f760398cf93ae3fd9dbd97cb07e90），审核其所有 pinned patches、桥接、SDK、session/Agent、插件和 Node engines。旧项目 Linux 新 SDK 兼容通过不代表 Flutter 底座兼容，禁止只改版本号。
4. 对旧工程总纲中的功能需求重新做差异矩阵，不把已有功能全部重写。重点：多 API / 模型级配置及费用统计（缓存/汇率）、更完善的消息/代码渲染、长期记忆、SillyTavern 扩展与双向角色-Agent 协作、跨模型编排、工作流、自动化和智能家居。保留大肥鱼与角色卡独立，完整多模态生成长期后置，图片及文档读取正常开发。已有 DSH Go 功能以实际源码与真机验收为准，不因继承就标记全通过。
5. 独立品牌、数据隔离、权限及供应链审计通过后再给签名测试 APK；每次只增加可验证功能，不自动发布稳定版本。维护上游同步及贡献修复的路径。新开发文档在新仓库建立后按实际底座重写，旧文档留作需求档案。

## 当前执行状态

- [x] 用户确认路线、核对上游稳定 tag / commit / 许可 / 构建说明。
- [x] 保留旧工程及历史文档、记录迁移决议。
- [ ] 创建并连接新 Fork；确认可写权限和实际 HEAD。
- [ ] 独立标识/资源与 CI、运行时基线构建。
- [ ] 真机测试、引擎升级兼容、差异开发及新总纲。

## 跨产品回归门禁：BUG-002（读屏抢前台）

2026-12-13 用户报告两个 APP 在读到一个答案后会闪回自身页面，导致后续读屏失败。新 DSH Go 底座必须在基线构建阶段同步处理此问题。已核实 Kiko 的对应修复提交 [c2f2c37](https://github.com/xbu080675-creator/dsh-Go-Kiko/commit/c2f2c372b0169365e836b28707ef449140d18c44)：上游 `PhoneReturnPrefController` 默认开启，native exact run-end 与 legacy turn-end 可能调用 `finishTask(reopen: true)`。新产品默认保留目标 APP 前台，不依赖 Kiko 专有品牌开关；保留用户主动返回、点击通知及系统授权。旧工程读屏根因尚未验证，不能把 Kiko 根因直接归为旧工程根因，本次不更改已归档的旧实现。

- [ ] 新底座检查 native/legacy 完成回调、保存的返回偏好、悬浮窗和通知；只读任务与连续读取不得自动启动本 APP Activity。明确区分单次工具完成与整个任务完成。
- [ ] 回归：从目标 APP 连续读屏至少 3 次，包含中间模型回复、目标页面滚动、结束、取消及失败；检查前台包名和窗口焦点，不能跳回自身 APP 或读取自身聊天内容。
- [ ] 测试已有偏好 true/false、首次安装、覆盖更新、主动点击通知返回、显式授权界面以及不同 ROM；记录实际结果，未通过不宣称修复或发布稳定版。

## BUG-003：前台相关运行窗口导致读屏不完整

用户报告 DSH Go 或相关运行界面在前台时通常无法读取整个屏幕。Kiko 静态核对确认上游自身包名默认拒读、截图来源包含拒读包时省略图片、OCR 有单窗口及隐私条件。新底座同步采用 [Kiko BUG-003 验收矩阵](https://github.com/xbu080675-creator/dsh-Go-Kiko/blob/89807966113c710c496a9b054bbdd4a3753ef21b/docs/KIKO-DEVELOPMENT.zh-CN.md)：区分自身实际前台、外部目标 APP 被本应用悬浮层影响、系统无法提供完整屏幕。保留原安全边界；诊断窗口归属、截图范围及拒绝原因，不记录屏幕正文或密钥。后台 runtime 存活不应单独导致外部目标读屏失败。实际外部窗口误判尚未复现，不能标记已修复；旧工程不覆盖。
