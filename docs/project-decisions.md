# MiniTV 项目决策与验证状态

核对日期：2026-12-11。长期规则见 [AGENTS.md](../AGENTS.md)，执行步骤见 [维护指南](agent-maintenance.md)。本页记录技术选择和证据边界，不能代替发布状态或自动授权操作。

## 1. 来源与使用方式

此次整理依据本机可访问的 **4 个既有聊天、23 份历史记录文件**，其中多个文件是同一聊天的迁移 / 恢复版本；不包含当前规则制定聊天，不声称覆盖其他设备或云端未同步内容。仅保留与项目维护相关的结论，不复制聊天全文、个人讨论、附件密钥或登录授权码。

| 来源 | 聊天 ID | 项目相关内容 / 日期 |
|---|---|---|
| C1 | `01a2532c-c1b0-70d3-9a7b-3e580a93bd4c` | 产品选型、原演示部署、华为浏览器播放修复；2026-12-08～09 |
| C2 | `01a259e1-7d7a-7590-a8db-0a4d0173399e` | 支付、容量讨论、Bunny 配置与媒体验证；2026-12-09～11 |
| C3 | `01a2602a-f831-7d52-b937-22e5a5f5e9c4` | 添加开发远程并推送 develop；2026-12-10 |
| C4 | `01a26038-e745-7f41-b1d0-6493a88f37de` | 马尼拉测试环境、样片、运营预览、CI、Capacitor APK；2026-12-10～11 |

每条决策区分“已采纳”“历史验证”“当前待验证”。当前用户新要求可以替代旧选择；运行事实以当前代码、有效配置、发布记录和实际验证为依据。历史聊天中的预算、报价、在线人数目标及功能建议不自动变成已实现能力或当前开发范围。

## 2. 已采纳的项目决定

### D1：基于现有 MiniTV 迭代，维护各端职责

- **来源 / 日期**：C1，2026-12-08；C4，2026-12-11。
- **决定**：复用现有 FastAPI 后端、React H5 和后台；营销站、H5、后台分别构建。H5 APK 采用 Capacitor。
- **依据**：[README](../README.md)、[Capacitor 配置](../h5/capacitor.config.ts)、[Android 文档](android-apk.md)。
- **状态 / 替代**：已采纳。2026-12-20 起仓库不再包含独立 Flutter 客户端，原 `app/` 已删除。早期从零开发、Flutter 重写、WebView 外壳、TWA 都不是现有 APK 的实现；七种语言、投手后台等预算建议也不是已验收功能。

### D2：开发远程与 develop 分支

- **来源 / 日期**：C3，2026-12-10；C4，2026-12-11。
- **决定**：开发仓库使用 `wufan123/minitv`；本机添加 `github` 并让 `develop` 跟踪 `github/develop`，保留原 `origin`。
- **依据**：2026-12-11 本机 `git remote -v` 与 `git branch -vv` 检查；[CI 文档](github-actions-test.md)。
- **状态 / 替代**：历史推送成功，本机配置仍存在；当前是否已同步须重新检查。原上游入口不是新开发仓库的默认推送目标，不能因缺省 remote 误推。

### D3：复用马尼拉实例，develop 部署到独立测试环境

- **来源 / 日期**：C4，2026-12-10～11；C2，2026-12-11。
- **决定**：复用已有阿里云国际实例和 Workbench `aliyun-intl`，测试站点为 `8.220.191.169:3001`，后台为 `/admin/`；采用独立 Compose、数据库、Redis 和媒体目录，保留服务器现有配置。
- **依据**：[测试部署文档](aliyun-test-deployment.md)、[测试 Compose](../deploy/test/compose.yml)、[部署入口](../scripts/deploy_workbench_test.py)。
- **状态 / 替代**：历史部署与登录 / 播放验证通过；本次仅核对代码和文档，没有重新探测公网。原 `47.86.26.136` 演示、Byteplus SSH 资料及局域网 IP 不再作为默认测试连接；新接入 Bunny 不需要据此另建 API 实例。

### D4：develop 自动测试部署，正式自动部署尚未建立

- **来源 / 日期**：C4，2026-12-11。
- **决定**：云端专用 Runner 构建并部署 develop，电脑关闭不影响运行；CI 检查提交是否仍为最新 develop，并通过 release 入口发布。
- **依据**：[develop 工作流](../.github/workflows/develop-test.yml)、[CI 文档](github-actions-test.md)。
- **状态 / 替代**：历史首次自动部署成功，工作流已存在；当前 Runner 健康需在实际运维时核实。`main/master` 正式部署只是讨论方案，尚未配置；手动 dispatch 的 UI 条件也需核实默认分支。

### D5：所有发布沿用唯一入口，并使用跨机器共享锁

- **来源 / 日期**：仓库原有 AGENTS / 发布流程；C4，2026-12-11。
- **决定**：服务器与 R2 发布统一使用 `scripts/release.py`，先提交任务源码，本机 Git 公共目录锁加服务器共享锁串行化；版本和记录由脚本管理。
- **依据**：[发布流程](release-process.md)、[release 入口](../scripts/release.py)、[共享锁实现](../scripts/release_authority.py)、[共享锁测试](../scripts/test_release_authority.py)。
- **状态 / 替代**：已采纳，历史共享锁测试与 CI 发布通过；不以手工上传或独立版本计数替代。发布失败记录保留，tag 的自动清理由脚本负责，Agent 不手工处理。

### D6：For You 的 MP4 使用 MediaSource/blob

- **来源 / 日期**：C1，2026-12-09；C4，2026-12-11。
- **决定**：Feed 的 MP4 使用 MediaSource/blob，HLS 保留现有路径；切换时取消旧请求、停止播放器并释放资源。Home → PlayPage 也必须回归。
- **依据**：[EpisodeView](../h5/src/player/EpisodeView.tsx)、[MP4 MSE](../h5/src/player/mp4-mse.ts)、[HLS 适配](../h5/src/player/hls.ts)。
- **状态 / 替代**：C1 中用户确认鸿蒙 7 华为浏览器恢复上下滑动；C4 记录浏览器和 Android 模拟器播放验证。仅增强内联属性 / 手势层的早期方案未解决该真机问题，已由 MSE/blob 替代；当前实现不依赖旧 `VITE_FEED_MSE` 开关。不能外推为所有设备均已通过。

### D7：样片替换保留备份与播放元数据一致

- **来源 / 日期**：C1，2026-12-08；C4，2026-12-11。
- **决定**：演示样片替换通过既有部署流程，保留旧媒体备份，使用兼容浏览器的 H.264/AAC 与 faststart，同步时长、尺寸和播放映射。
- **依据**：[测试媒体说明](aliyun-test-deployment.md)、[媒体替换脚本](../scripts/replace_workbench_test_media.py)。
- **状态 / 替代**：历史三段新样片播放通过；自动生成的早期 15 秒样片已被替换。样片时间和本机文件位置只属历史，不作为后续媒体的硬编码要求。

### D8：运营预览复用真实首页，响应式改动同时检查手机与桌面

- **来源 / 日期**：C4，2026-12-11。
- **决定**：后台通过 iframe / 草稿消息驱动真实 H5 首页组件；消息保留 source / origin 校验。桌面轮播缩略图在低于 `1024px` 时隐藏。
- **依据**：[后台 HomeOps](../admin/src/pages/HomeOps.tsx)、[H5 HomePreview](../h5/src/pages/HomePreview.tsx)、[真实首页](../h5/src/pages/HomePage.tsx)。
- **状态 / 替代**：历史预览一致性与手机 / 桌面检查通过。独立旧预览布局及移动端多余缩略图问题已解决，不再列为待修复缺陷；组件迭代仍需回归。

### D9：Capacitor 测试 APK 保持签名与原生行为

- **来源 / 日期**：C4，2026-12-11。
- **决定**：内置 H5 资源，应用 ID `com.minitv.app`；稳定测试签名支持覆盖安装，保留原生生命周期和返回键。系统栏匹配页面 `#0C0A0B`，保留白色系统图标及安全区域。
- **依据**：[Android 文档](android-apk.md)、[APK 工作流](../.github/workflows/android-apk.yml)、[MainActivity](../h5/android/app/src/main/java/com/minitv/app/MainActivity.java)、[Capacitor 配置](../h5/capacitor.config.ts)。
- **状态 / 替代**：历史编译后启动失败和上下白边已有修复，最终 Android 15 颜色 / 启动 / 播放检查通过；不是仅生成 APK 就完成验收。最新 APK 尚无用户真机确认记录；测试签名、HTTP 与调试配置不能直接作为商店发行配置。

### D10：Bunny 负责新媒体，后端继续管理权益

- **来源 / 日期**：C2，2026-12-10～11。
- **决定**：Stream 用于视频上传、转码和 HLS，Storage + 图片 Pull Zone 用于封面 / 字幕；后端签发短期视频 Token，官方回调按原始请求体验签。演示旧 ID 保留独立兼容路径，生产不启用演示例外。
- **依据**：[Bunny 指南](bunny-media-setup.md)、[媒体网关](../backend/app/modules/common/bunny.py)、[Bunny 配置脚本](../scripts/configure_bunny.py)、[媒体部署脚本](../scripts/deploy_bunny_media.py)。
- **状态 / 替代**：配置与图片分发已有历史验证，新视频转码 / HLS 仍待验证。只改 CDN 域名不能完成视频供应商迁移；`BUNNY_CALLBACK_SECRET` 不能代替官方回调只读库密钥。当前视频 Token 不依赖跨域 Referer，不能为兼容问题撤掉 Token。

### D11：账务、权限与业务日由后端统一保障

- **来源 / 日期**：仓库现有业务设计与当前实现；C2，2026-12-09～11。
- **决定**：会员以服务端权益窗口判断，支付以验签事件落账；金币解锁按用户隔离幂等，使用行锁和同一事务保存余额 / 流水 / 权益，余额不得为负。保持后台角色和 supplier 数据边界；奖励按洛杉矶业务日，发布按上海日期。
- **依据**：[钱包服务](../backend/app/modules/wallet/service.py)、[支付服务](../backend/app/modules/billing/service.py)、[账号服务](../backend/app/modules/account/service.py)、[发布入口](../scripts/release.py)、[supplier 文档](supplier-role-plan.md)。
- **状态 / 替代**：当前代码已有按用户 scoped key、未发布内容检查和非正价格拒绝。旧 [账务快照](membership-coins-unlock.md) 的相关缺陷与价格不直接视为当前事实；讨论中的 IAP、其他支付或新权益不是已实现能力。

### D12：容量目标必须经实测确认

- **来源 / 日期**：C2，2026-12-10。
- **决定**：区分在线观众、同时到达的 API 请求与每秒请求量；视频走 CDN 不代表 API、数据库或公网带宽没有瓶颈。
- **依据**：C2 容量讨论与 [技术架构](technical-architecture.md)。
- **状态 / 替代**：无万人规模压测证据；4 vCPU / 16GB 等配置是起步讨论，不是 SLA 或容量保证。历史供应商报价需重新查询，不写入长期规则。

## 3. 待验证与证据差异

| 事项 | 截至核对日期的证据 / 后续要求 |
|---|---|
| Bunny 新视频转码与 HLS | 本地 [v2026.12.11.19 发布记录](../deployments/releases/v2026.12.11.19.json) 为 `published`，但 note 明确 HLS 未验证。需检查新 UUID 的就绪状态、签名清单 / 分片、未签名拒绝和后台预览；旧样片播放不替代此检查 |
| 外部 Bunny Webhook | 测试公网入口仍为 HTTP；待提供有效 HTTPS API 后注册并验证原生回调，当前可用轮询补偿 |
| 版本号差异 | C2 最终回复称 `v2026.12.11.20`，本次本地树只有相关 `.19` 记录，没有 `.20`。不判定线上当前版本；实际发布时查服务器持久记录、CI artifact、源码 SHA 与站点版本，禁止手工改记录 |
| Git 同步状态 | 检查时本地 develop 比本机 `github/develop` 跟踪引用领先 8 个提交；跟踪引用可能过期，不能据此判定远端实际状态。本次不 fetch / push，不沿用聊天中的“已同步”结论 |
| APK 真机验证 | 历史最终模拟器通过，但尚无新版 APK 用户真机确认；For You 的华为浏览器确认属于 H5，不能替代 APK 真机验收 |
| 正式自动部署 | 当前只有 develop 测试部署工作流；须另行确定正式环境、隔离配置与触发方式，不能把 main 推送当作已有正式发布 |
| 公开媒体与字幕 | 当前图片 CDN 公开；字幕带签名 URL 不构成访问限制。如需私密字幕，单独设计受保护区域 |
| 容量与现网健康 | 无本次公网探测或负载测试；历史功能通过不是当前服务健康 / 并发保障 |

## 4. 后续更新方式

新增 / 修改决定时记录：决定内容、来源任务或聊天、日期、代码 / 文档依据、验证范围和替代关系。用户明确改变选择时标记旧决定被替代；设备结果、价格、版本和环境地址只作带日期的快照。

关闭待验证项时补实际证据与日期，不凭配置成功删掉缺口。已修复问题保留历史说明，不重复建待办。密钥、账户授权及 keystore 不进入本页；后续 Agent 不需要重读聊天全文即可从本页与维护指南接手任务。
