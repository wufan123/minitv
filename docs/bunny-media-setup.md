# Bunny 媒体配置

项目使用 Bunny Stream 处理视频上传、转码与 HLS 分发，Bunny Storage 保存封面和字幕，普通 CDN Pull Zone 分发静态媒体。会员、免费集与金币权限仍由 MiniTV 后端判断，后端签发短期视频目录 Token。

## 资源发现与配置

使用账号 API Key 文件查询已有资源；命令不会输出密钥：

```powershell
python scripts/configure_bunny.py --key-file "<账号密钥文件路径>" --library-id <视频库ID>
```

加 `--apply` 会创建缺失的图片 Pull Zone、为没有视频的 Stream 库启用 CDN 与播放器 Token 鉴权，并写入 Git 忽略的本地 `.env`。已存在的非 Bunny 配置会保留。视频库和 Storage Zone 必须已创建，默认 Storage 名称为 `minitv`，图片 Pull Zone 名称为 `minitv-media`。有现存视频时，脚本不会自动从公开播放切换为强制 Token，避免破坏已有客户端。

```powershell
python scripts/configure_bunny.py --key-file "<账号密钥文件路径>" --library-id <视频库ID> --apply
```

当前验证资源：

| 资源 | 标识 |
|---|---|
| Stream Library | `839360` / `minitv` |
| 视频 Pull Zone | `7180802` / `vz-ba08d459-248.b-cdn.net` |
| Storage Zone | `2126067` / `minitv`，新加坡主存储 |
| 图片 Pull Zone | `7181116` / `minitv-media.b-cdn.net` |

这些资源属于账号级配置，并非独立测试库。`BUNNY_MODE=real` 时上传会产生真实文件与相应账单。

## 密钥用途

- `BUNNY_API_KEY`：账号级资源配置、缓存刷新。
- `BUNNY_STREAM_API_KEY`：视频库写入 API，创建视频、上传文件。
- `BUNNY_STREAM_READONLY_API_KEY`：只读 API Key，也是官方原生 Webhook v1 的验签密钥。
- `BUNNY_STREAM_TOKEN_KEY`：视频 Pull Zone 的 `ZoneSecurityKey`，签发直接 HLS 播放地址；不要当作视频库上传密钥。
- `BUNNY_STORAGE_PASSWORD`：Storage Zone 写入密码。
- `BUNNY_IMAGE_TOKEN_KEY`：图片 Pull Zone 的签名密钥。
- `BUNNY_CALLBACK_SECRET`：内部/本地回调签名，不能代替官方 Webhook 签名。

图片 CDN 保持公开访问，因为封面地址会长期保存在数据库中。字幕虽有签名地址，当前与封面共用公开 CDN，因此该签名不构成私密字幕访问控制。如需要私密字幕，应单独配置受保护的分发区域。

## 转码回调

先部署代码并将媒体配置安全写入目标服务器，再配置视频库的 HTTPS Webhook：

```powershell
python scripts/configure_bunny.py --key-file "<账号密钥文件路径>" --library-id <视频库ID> --apply --webhook-url "https://<API域名>/v1/bunny/callback"
```

`--apply` 默认不会修改 Webhook 地址。不要将新视频库的回调接到尚未更新配置的旧 API。

真实模式仅接受官方 `X-BunnyStream-Signature`、版本 `v1`、算法 `hmac-sha256`，用原始请求体和只读库密钥验证 HMAC。回调中的库 ID 必须匹配配置。状态 `3/4` 表示可用，`5/8` 表示失败，其余上传/AI 事件不改变视频就绪状态。替换前的视频回调不影响新上传，已完成回调重复到达不重复更新。

本地假模式继续接受原有 `X-Bunny-Signature`。后台已有定时轮询可以补偿漏掉的转码通知。

## 验证与部署

```powershell
.venv/Scripts/python.exe -m pytest backend/tests/test_bunny_webhook.py backend/tests/test_bunny_integration.py -q -k "not create_upload_session and not playback_uses_bunny"
```

上述测试不需要数据库。另两项现有集成测试需要专用 PostgreSQL 测试库和 Redis，不能在生产库执行。

上线须遵循 `docs/release-process.md`，先提交相关源码，再通过 `scripts/release.py` 发布，并在发布前后检查状态。本地配置脚本不会部署 API，也不会迁移数据库中原有视频 ID 或资源地址；如果已有历史媒体，必须另行核对其所属账号和视频库。

官方参考：[Stream Webhooks](https://bunny.net/docs/stream/webhooks)、[CDN Advanced Token Authentication](https://bunny.net/docs/cdn/security/token-authentication/advanced)。

## 复用马尼拉测试 API

已有 API 位于 `http://8.220.191.169:3001`，可以继续使用，无需新建服务器。配置通过 Workbench CLI 的已有 `aliyun-intl` 档案下发，数据库密码和其他运行配置保持不变。

先提交源码、检查发布状态，再执行：

```powershell
$env:PYTHONUTF8='1'
python scripts/release.py status
python scripts/release.py run --target aliyun-test --wait 3600 --note "Enable Bunny media on existing Manila API" -- python scripts/deploy_bunny_media.py
python scripts/release.py status
```

发布脚本备份原有媒体配置，更新 Bunny 变量并通过已有部署流程发布后端；部署或媒体检查失败时恢复原配置。API、数据库集成测试及真实上传、转码、HLS 清单与分片、未签名拒绝、后台预览、原生回调均在服务器验证。临时测试视频会被删除。

显式演示环境中的 `demo-1-1` 等样片 ID 和旧的 32 位本地上传 ID 继续走原本的样片接口，新 Bunny UUID 走视频 CDN。生产环境不启用这一例外。

目前公网入口为 HTTP，脚本不会配置 Bunny 的外部 Webhook；后台状态同步和轮询仍然可用。配置公网 HTTPS API 域名后，再将其 `/v1/bunny/callback` 注册到视频库。

视频 CDN 使用签名 Token 保护，不依赖 Referer。当前 H5 的 `same-origin` 策略及原生播放器可能不发送跨域 Referer，因此配置脚本关闭 `BlockNoneReferrer`，同时保持视频 URL 和播放器 Token 鉴权开启。
