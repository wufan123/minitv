# 阿里云 MiniTV 功能演示

目标实例：`i-j6c2t89srk74yg3esis7`（香港，Ubuntu 22.04，约 2GB 内存）。

- H5：`http://47.86.26.136/`
- 管理后台：`http://47.86.26.136/admin/`
- 健康检查：`http://47.86.26.136/health`
- 后台密码保存在本机未提交的 `work/demo-access.txt`。
- H5 登录弹窗选择「进入体验账号」，使用测试金币演示解锁。

当前演示视频已替换为用户提供的三个 MP4，播放文件位于 `/opt/minitv-demo/media/sample-{1,2,3}.mp4`。
原文件为 HEVC，已转换为浏览器兼容的 H.264/AAC，时长约 46、90、128 秒，分辨率均为 576×1024。
旧文件备份位于 `/opt/minitv-demo/media/backups/`。三部演示剧仍保留原来的分集和解锁规则。
第三部剧中已有的两条手动上传记录保留原视频标识，通过 `media/aliases.json` 映射到对应的播放文件。
不包含正式剧集版权；Stripe、邮件、Google/Facebook、真实 Bunny 转码均未配置。
原有上传界面的模拟模式不等于真实上传转码验收。

## 发布

Windows 安装 Workbench CLI 后，先配置本机凭证。凭证不随项目打包。

```powershell
$env:VITE_API_BASE='http://47.86.26.136'
$env:VITE_DEMO_MODE='1'
cd h5
npm ci
npm run build
cd ../admin
$env:VITE_ROUTER_BASE='/admin'
npm ci
npm run build
cd ..
python scripts/deploy_workbench_demo.py --prepare
python scripts/release.py status
# 先提交本次源码，再通过唯一发布入口上传和部署。
python scripts/release.py run --target aliyun-demo --note 'Hong Kong IP demo deployment' -- python scripts/deploy_workbench_demo.py
python scripts/release.py status
```

服务部署在 `/opt/minitv-demo`，数据库和 Redis 使用持久化 Docker volumes。
数据库和 Redis 不开放公网；API 只监听主机 `127.0.0.1:18110`，由 Nginx 转发。
后续更新保留 `/opt/minitv-demo/.env` 和数据卷，不重新生成密码。

## 运维

通过 Workbench exec 执行：

```sh
docker compose --env-file /opt/minitv-demo/.env -f /opt/minitv-demo/current/deploy/demo/compose.yml ps
docker compose --env-file /opt/minitv-demo/.env -f /opt/minitv-demo/current/deploy/demo/compose.yml logs --tail 50 api
```

IP 演示当前使用 HTTP，仅放测试数据。接入自己的域名和 HTTPS 后再配置真实收款和真实用户数据。
生产环境必须关闭 `DEMO_MODE`，并使用真实视频托管服务。
