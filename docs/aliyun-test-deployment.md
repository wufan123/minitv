# develop 测试环境

阿里云国际 ECS：`i-5ts855rfiw9x8u2q1h4t`，马尼拉 `ap-southeast-6`。
使用本机 Workbench 的 `aliyun-intl` profile，凭证不进入 Git 或发布包。

- H5：`http://8.220.191.169:3001/`
- 管理后台：`http://8.220.191.169:3001/admin/`
- 健康检查：`http://8.220.191.169:3001/health`
- 代码版本：`http://8.220.191.169:3001/test-version.json`
- 后台账号密码：本机忽略文件 `work/aliyun-test/access.txt`。

Nginx 监听 3001；API 仅监听 `127.0.0.1:18111`。Docker Compose 项目
`minitv-test` 使用独立数据库、Redis volumes 和 `/opt/minitv-test/media`。
首次生成服务端 `/opt/minitv-test/.env`，后续更新保留配置和数据。
测试环境启用现有 `APP_ENV=demo` / `DEMO_MODE=1`，提供体验账号、测试金币和
三部自制样片。真实支付、邮件和视频转码服务需要另行配置。

无域名时通过 HTTP + IP 访问。安全组仅为测试站点添加 TCP 3001 入站规则，
数据库、Redis 和 API 不开放公网；测试页面返回 `X-Robots-Tag: noindex, nofollow`。

## 发布

在 develop 分支构建，显式覆盖前端的正式 API 地址：

```powershell
$env:PYTHONUTF8='1'
$env:VITE_API_BASE='http://8.220.191.169:3001'
$env:VITE_DEMO_MODE='1'
$env:VITE_ROUTER_BASE='/admin'
npm --prefix h5 run build
npm --prefix admin run build
python scripts/deploy_workbench_test.py --prepare
# 先提交任务相关源码；不要提交 work/ 中的账号和构建产物。
python scripts/release.py status
python scripts/release.py run --target aliyun-test --note 'develop on Manila ECS port 3001' -- python scripts/deploy_workbench_test.py
python scripts/release.py status
```

依赖未安装时先分别执行 `npm --prefix h5 ci` 和 `npm --prefix admin ci`。
所有上传、安装、切换都由 `release.py run` 在共享锁内执行。
发布包仅包含已提交的后端和部署源码，以及本次构建的前端与独立测试配置。

## 运维

```powershell
workbench exec -P aliyun-intl -r ap-southeast-6 -i i-5ts855rfiw9x8u2q1h4t -c 'docker compose --env-file /opt/minitv-test/.env -f /opt/minitv-test/current/deploy/test/compose.yml ps'
workbench exec -P aliyun-intl -r ap-southeast-6 -i i-5ts855rfiw9x8u2q1h4t -c 'tail -n 40 /var/log/minitv-test-install.log'
```
