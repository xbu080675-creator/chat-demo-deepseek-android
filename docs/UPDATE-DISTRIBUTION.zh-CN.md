# APP 内更新与国内镜像
v0.0.41 候选。公开 GitHub Release API 查询，test 仅接受 vX.Y.Z-test prerelease，stable 仅接受正式 vX.Y.Z；只接受更高版本、GitHub asset digest 和明确尺寸。原生 HTTPS 下载、进度、取消、SHA256、包名、versionName/versionCode、安装证书一致性检查，最终 Android 系统安装器再次验证并要求确认。不发送模型 API Key。集成分支默认测试渠道。已验证的下载来源变化后须重新检查。应用进程被杀会中断，暂无断点续传或独立 runtime 更新。活动 Agent/生成任务时原生安装拒绝。
## 测试发布
android-wrapper/test-release-version.txt 明确选定本次 0.0.41，只有集成分支当前 head、固定签名与完整 CI 成功才尝试发布独立预发行，不标 latest、不合并 main、不覆盖旧 tag。附 APK、test.json、运行时来源与构建 provenance；若构建或发布失败，不宣称 APP 已能发现更新。该版本号不自动发布后续未经选择版本。正式发布沿用原流程。公开发行前核对上游许可证及对应源码义务。
## 国内加速
APP 支持用户指定 HTTPS 镜像基址（结尾 /），读取 test.json 或 stable.json 并从同一站点下载 chat-demo-android-vX.Y.Z.apk。不预填未知第三方站点。镜像应由用户控制的服务器/CDN部署；直接反代大型 Release 重定向可能不稳定，推荐在可访问 GitHub 的机器预同步并从国内 CDN/服务器静态分发。仓库提供 scripts/sync-update-mirror.py：
    python3 scripts/sync-update-mirror.py 0.0.41 test /srv/chatdemo-updates
将目录映射为 HTTPS /updates/；仅静态 GET/HEAD，无目录浏览、上传或任意 URL 代理。使用可信 TLS 证书，清单 no-cache，APK 可长缓存；同步脚本先验证 GitHub digest，再原子发布 APK 与清单。当前未部署域名、服务器或 CDN，不承诺国内无代理速度。后续可配置自有域名为默认镜像；不要把 GitHub token 或镜像管理密钥打包。镜像不能代替同签名、包名及递增版本核验。
## 验收
首次需手动覆盖安装 v0.0.41（或有下载器的旧版），测试渠道查看更高版本。v0.0.41 自身不会提示同版本更新；真实升级需更高已发布测试版。使用 GitHub、镜像两条路，检查取消、HTTP错误、磁盘不足、错 SHA/包名/证书、系统安装授权、版本不回退、活动任务拒绝及历史/密钥/运行时保留。尚未真机验证。
