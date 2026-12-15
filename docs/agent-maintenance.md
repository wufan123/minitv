# MiniTV Agent 维护指南

核对日期：2026-12-11。长期约束以 [AGENTS.md](../AGENTS.md) 为入口，历史依据见 [项目决策](project-decisions.md)。本指南中的环境信息是检查时的快照，操作前核实；不会因写在文档里就自动授权发布。

## 1. 接手任务与资料入口

在仓库根目录执行：

```powershell
git status --short
git branch -vv
git remote -v
```

确认任务涉及哪些端、环境和接口，阅读实际实现及相关专题文档。开发仓库为 `wufan123/minitv`，本机 `github` 的 fetch 为 HTTPS、push 为 SSH；`develop` 跟踪 `github/develop`。原 `origin` 是上游仓库入口，保留它，不依赖远程名称推断目标。

| 任务 | 阅读入口 |
|---|---|
| 架构、模块边界 | [README](../README.md)、[技术架构](technical-architecture.md)、[软件架构](software-architecture.md) |
| 发布、回滚、锁 | [发布流程](release-process.md)、[develop CI](github-actions-test.md) |
| 测试部署、样片 | [马尼拉测试环境](aliyun-test-deployment.md) |
| 媒体、上传、转码 | [Bunny 配置](bunny-media-setup.md)、[媒体网关](../backend/app/modules/common/bunny.py) |
| 会员、金币、支付 | [账务梳理](membership-coins-unlock.md)、[钱包服务](../backend/app/modules/wallet/service.py)、[支付服务](../backend/app/modules/billing/service.py) |
| 后台权限、supplier | [员工账号](admin-staff-accounts-plan.md)、[supplier 角色](supplier-role-plan.md) |
| APK / 独立 Flutter | [Android 测试包](android-apk.md)、[App 与 H5 对照](app-h5-feature-parity.md) |
| 评论及异步审核 | [评论架构](comment-architecture.md)、[异步审核](comment-async-moderation.md) |
| CLI | [命令参考](cli-reference.md) |

旧专题文档中的价格、线上数据、缺陷清单和行号可能过期；以当前实现核实，不能直接转为待开发需求。

## 2. 环境与本地开发

### 当前环境快照

| 环境 | 入口与隔离方式 |
|---|---|
| 本地 API | `127.0.0.1:18110`；本地 PostgreSQL `15432`、Redis `16379` |
| 本地前端 | admin `5173`、web `5174`、H5 `5175`；分别运行 Vite |
| 马尼拉测试 | H5 `http://8.220.191.169:3001/`、后台 `/admin/`、健康检查 `/health`、源码版本 `/test-version.json` |
| 测试 API 与数据 | API `127.0.0.1:18111`；Compose 项目 `minitv-test`，独立数据库 / Redis volumes 和 `/opt/minitv-test/media` |
| 原部署资料 | Byteplus 新加坡及 `47.86.26.136` 演示环境属于历史记录；不是当前测试默认目标 |
| 原官网域名 | `minitv.us`、`h5.minitv.us`、`admin.minitv.us`、`api.minitv.us` 为仓库既有部署资料；使用前核实归属、目标和访问情况 |

当前测试实例为 `i-5ts855rfiw9x8u2q1h4t`，地域 `ap-southeast-6`。本机已有 Workbench `aliyun-intl` 配置；先检查 `Get-Command workbench` 与已有连接能力。不要因为缺少旧 SSH 别名就新建实例或要求用户重复提供密钥。

测试服务复用 `/opt/minitv-test/.env`，后续部署保留配置与数据。当前站点使用 HTTP + IP 和演示模式；这不是正式环境的发行配置。测试、正式可以同机，但数据库、Redis、上传、日志、服务必须隔离。

### 开发命令（PowerShell）

后端 Python 3.11+；前端 Node 18+，当前 CI 使用 Node 22。已有环境优先复用；缺依赖时按 [README](../README.md) 初始化。

```powershell
$env:PYTHONUTF8='1'
# 使用项目虚拟环境，避免系统 Python 缺依赖。
.venv/Scripts/python.exe scripts/check_local_env.py
.venv/Scripts/python.exe -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 18110
```

三个前端在各自终端启动，依赖缺失时先在对应目录执行 `npm ci`：

```powershell
npm --prefix admin run dev
npm --prefix web run dev
npm --prefix h5 run dev
```

H5 / admin 的 `VITE_PROXY_TARGET` 可指向本地 API 或已授权使用的测试 API。局域网联调使用当前网卡 IP，不硬编码历史 `172.20.*` 地址。本地代理配置放对应项目的 `.env.development.local`；修改后重启 Vite。`VITE_PROXY_TARGET` 是开发代理地址，不能代替生产构建的 `VITE_API_BASE`。

生产构建变量只允许公开客户端配置，禁止放服务端密钥。shell 变量会覆盖环境文件，切换环境时先检查变量来源，完成后恢复任务前的值或在独立终端操作。

## 3. 按改动范围验证

| 改动 | 最小有效验证 |
|---|---|
| 文档 | 链接与引用存在、命令 / flags 对应实现、无密钥、`git diff --check`；不构建或部署 |
| web / admin / H5 | 受影响端的 `npm run build`，再操作实际界面；检查控制台、网络、刷新和必要的手机 / 桌面宽度 |
| 播放器 | 三段样片播放、暂停恢复、快速上下切换、离页停止、资源释放；同时回归 Home → PlayPage、MP4 与 HLS 路径 |
| 运营首页预览 | 真实 H5 与后台预览的 Banner、楼层顺序、卡片、榜单、语言一致；修改草稿及时更新，消息来源校验保留 |
| 后端 | 相关 pytest；改接口同时检查对应客户端。权限检查包括未登录、角色拒绝及 supplier 数据边界 |
| 账务 / 支付 | 重试、跨用户同 key、会员免扣、已解锁、余额不足无部分写入、未发布内容；支付验签、重复事件和权益有效期 |
| Alembic | 在隔离库从现有版本和空库升级；检查约束及与部署顺序的兼容性，不对正式库试验迁移 |
| APK | 构建 / 签名校验、覆盖安装、启动与接口、blob 播放、返回键、安全区域和系统栏；区别模拟器与真机结果 |
| 发布机制 | 相关发布测试、Linux 上的共享锁验证；检查并发、失败记录和版本不复用，禁止拿真实发布锁做破坏性演练 |

前端构建示例，仅执行本任务受影响的项目：

```powershell
npm --prefix h5 run build
npm --prefix admin run build
npm --prefix web run build
```

已有 H5 `verify:home` / `verify:auth` / `verify:me` / `verify:rewards` 和官网 `accept:preview` 可按任务使用；运行前阅读脚本的浏览器、地址和账号要求。需要看见并操作界面，脚本日志或构建成功不能代替交互验证。检查工具缺失时报告验证缺口，不声称 UI 已验收。

### 数据库测试的执行前提

[pytest fixture](../backend/tests/conftest.py) 会对 `MINITV_TEST_DB`（默认 `minitv_test`）执行 DROP / CREATE，再经 Alembic 建表；每例 TRUNCATE，Redis 默认使用 DB 15 并 FLUSHDB。

**先核实 `DATABASE_URL` 的主机 / 实例、测试库名及 Redis 的实例 / DB 均为专用测试资源。** 测试库名不能等于任何需保留的库；更换库名并不会让一个正式数据库实例变成安全的测试环境。并行数据库测试也不能共享同一套被重建和清空的资源。连接来源可来自 shell 或 `.env`，检查时不要输出密码。

满足前提后使用项目虚拟环境执行相关测试，例如：

```powershell
.venv/Scripts/python.exe -m pytest backend/tests/test_wallet.py backend/tests/test_unlock_endpoint.py -q
```

Bunny 无数据库的签名 / 回调检查可按 [媒体指南](bunny-media-setup.md) 选择：

```powershell
.venv/Scripts/python.exe -m pytest backend/tests/test_bunny_webhook.py backend/tests/test_bunny_integration.py -q -k "not create_upload_session and not playback_uses_bunny"
```

测试默认 fake Bunny、禁用真实邮件与审核后台 worker。不要移除这些隔离设置来伪装真实集成验证。真实媒体上传涉及账号级资源和费用，必须在任务授权范围内，保留旧资源并清理本次临时资源。

### APK 与发布测试

```powershell
# 需要 JDK 21、Android SDK 35；执行时会构建并同步 Android 工程。
npm --prefix h5 run android:build
```

输出 `h5/android/app/build/outputs/apk/debug/app-debug.apk`。稳定测试签名由 CI 的 `ANDROID_DEBUG_KEYSTORE` 提供；本机备份为忽略路径 `work/android/debug.keystore`。本机测试时核实实际签名与既有包一致，不能仅因 assembleDebug 成功就声称支持覆盖安装。

当前 CI 的 [APK 工作流](../.github/workflows/android-apk.yml) 使用 Android 15 / API 35，保存签名摘要、截图、启动 / 播放验证。`verify-android.mjs` 和 `verify-system-bars.py` 是实际验证入口；弱网重试成功与启动成功分别判断。正式商店版本另配置正式签名、HTTPS、关闭调试和演示设置。

共享锁测试入口为 `python scripts/test_release_authority.py`，在 Linux 的临时目录验证，Windows 会跳过；跳过不能报告为已验证跨进程 flock。其他发布测试见 [test_release_local.py](../backend/tests/test_release_local.py)。

## 4. 发布与版本核验

以下命令是**已授权发布任务**的执行参考；文档维护任务不要执行。

### develop 测试发布

[develop 工作流](../.github/workflows/develop-test.yml) 在云端专用 Runner 构建 H5 / admin，检查远端 develop 是否仍为当前 SHA，串行发布并保存记录。推送 develop 属于会触发发布的操作；核实授权和远程后再推送，发布已在 CI 进行时不要额外手工发布同一提交。

仓库默认分支历史记录为 `main`；`workflow_dispatch` 的 UI 可用性取决于默认分支是否包含工作流，不能仅看 develop 上的 YAML 就承诺能手动触发。正式环境自动部署尚未配置。

手工测试发布按 [测试部署文档](aliyun-test-deployment.md) 先构建、准备和提交任务源码，再执行：

```powershell
python scripts/release.py status
python scripts/release.py run --target aliyun-test --wait 3600 --note 'Deploy reviewed develop commit to Manila test' -- python scripts/deploy_workbench_test.py
python scripts/release.py status
```

测试构建需要 `VITE_API_BASE=http://8.220.191.169:3001`、`VITE_DEMO_MODE=1`，后台额外使用 `VITE_ROUTER_BASE=/admin`。具体准备步骤见专题文档，不能用带正式 API 地址的旧 dist 发布。

### R2 目标核对

| 项目 | dist / source | 桶 / 前缀 | 构建与路由检查 |
|---|---|---|---|
| 官网 | `web/dist` / `web` | `minitv-web` / 根 | 核实生产 `VITE_API_BASE` |
| 后台 | `admin/dist` / `admin` | `minitv-web` / `admin` | Vite build base `/admin/`，核实 API、资源路径及 SPA 深链兜底 |
| H5 | `h5/dist` / `h5` | `minitv-h5` / 根 | 显式指定独立桶，核实 API 与站点路由 |

通过 `scripts/release.py r2` 的 `--dist`、`--source`、`--bucket`、`--prefix` 指定实际目标，完整命令见 [发布流程](release-process.md)。`--dry-run` 不上传但仍可能访问桶，不能当作离线检查。

源码提交在发布前完成，脚本再自动生成发布记录提交；两者 SHA 不一定相同。核验记录中的源码 SHA、目标、状态及限制，再核验线上 `/test-version.json` 或 R2 指针 / 资源。本机记录、服务器持久记录、CI artifact 和聊天说法不一致时查明原因，不能手工改记录对齐。

锁忙用 `--wait` 或汇报；失败保留记录，R2 回滚只走 `release.py rollback r2 --to <version>`。脚本生成的日期 tag 不推送；不要手工创建、移动、删除它们。其他服务端回滚能力先读实际部署实现，不能把 R2 回滚命令用于 API 或数据库。

## 5. 故障定位、交付与文档维护

首页运营的滚动广告在 Banner 下方，编辑草稿后需单独保存，使用 `/admin/v1/home-ads`；
公开首页 `/v1/home/groups` 仅返回启用的广告。测试 APK 的自动发布、版本清单及固定下载地址见
[Android 测试包](android-apk.md)，核验时比较下载文件 SHA-256 和清单，并检查 android-test 发布记录。

| 现象 | 优先核实 |
|---|---|
| 首屏接口 404 | dist 中实际 API 地址、shell 覆盖、目标环境；R2 没有 Vite 开发代理 |
| 后台刷新 / 静态资源 404 | build base `/admin/`、router base、部署前缀和 SPA rewrite |
| 手机 For You 被厂商播放器接管 | MP4 是否走 MSE/blob、设备 / 浏览器、手势层；Home 播放正常不能证明 Feed 正常 |
| 移动首页多出缩略图 | `1024px` 断点两侧的布局与缩略图隐藏规则 |
| Bunny 上传成功但播不了 | 新视频转码状态、清单及分片、签名和过期时间；旧样片属于不同播放路径 |
| Bunny 回调不生效 | HTTPS 回调入口、库 ID、原始请求体验签和只读库密钥；漏通知可由现有轮询补偿 |
| APK 编译成功但启动失败 | 原生生命周期、WebView、网络 / 重试、logcat；读取 CI 的验证阶段与 artifact |
| 上下白边 | Android 系统栏颜色、edge-to-edge 与页面安全区域，不简单隐藏原生生命周期或内容 |
| 版本与聊天描述不同 | 发布记录、源码 SHA、目标环境版本、未同步提交；历史措辞不是当前证据 |

真实 Bunny 使用账号级资源，不是独立沙盒；字幕签名也不代表当前公开图片 CDN 已限制访问。已知状态与限制见 [项目决策](project-decisions.md) 和 [Bunny 指南](bunny-media-setup.md)。不能为消除报错擅自撤掉 Token、验签或权限检查。

交付说明写明改动目的、实际验证、仍待验证项；提交 / 推送 / 部署分别报告。发布附目标、版本、源码 SHA 与核验结果；APK 附可下载文件、签名 / 摘要与设备验证范围。无压测数据不承诺容量。

有其他会话改动时，只用明确路径暂存，提交前读 `git diff --cached`；不使用 `git add -A`、`git commit -a` 或回滚他人文件。相关验证通过后不无故重复全量检查。

环境、接口或关键行为改变时更新对应专题文档和本指南；形成长期技术决定时在项目决策中记录来源、日期、证据和替代关系。已解决缺陷标记已解决，过期价格 / 测试数量不进入常驻规则。
