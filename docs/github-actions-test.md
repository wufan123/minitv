# develop 自动部署

GitHub Actions 工作流：`.github/workflows/develop-test.yml`。
推送 `develop` 后自动构建 H5 和 admin，再通过 `python scripts/release.py run`
更新马尼拉测试环境 `http://8.220.191.169:3001/`。其他分支和 PR 不会触发
这个部署任务。仓库默认分支目前是 main；工作流同步到默认分支后，才可在
Actions 页面选择 develop 分支手动运行，自动推送部署不受此限制。

专用 Linux Runner 在 ECS 上作为 systemd 服务运行，名称 `minitv-test-manila`，
标签 `minitv-test`，安装目录 `/opt/minitv-ci/runner`。本机关闭不影响部署。
CI 使用服务器本地传输，复用现有 `/opt/minitv-test/.env`、数据库和视频文件；
不需要把阿里云 AccessKey 或服务器数据库密码放进 GitHub Secrets。

工作流串行执行，并在发布前检查远端 develop 是否仍指向本次提交，避免旧任务
覆盖新提交。发布记录以 Actions artifacts 保存 30 天，源码版本仍通过
`/test-version.json` 核验。失败会保留发布记录。

## 发布锁和版本记录

原仓库 Git 公共目录锁保留，同时 CI、本机 Workbench 发布和其他发布目标使用
服务器 `/opt/minitv-release/release.lock` 的共享 flock。服务器在锁内自动分配
版本并保留 `/opt/minitv-release/records/`，不会因 Runner 清理工作区而复用版本。
`scripts/release.py status` 同时展示本机和服务器状态及最近记录。

CI 发布进程结束时服务器锁自动释放。本机连接异常退出有两小时保护期限；
禁止删除锁文件或绕过发布入口。正常操作均由脚本释放。

## 初始化或维护

初始化仍走唯一发布入口，先提交相关源码并检查状态：

```powershell
$env:PYTHONUTF8='1'
python scripts/release.py status
python scripts/release.py run --target ci-bootstrap --note 'Initialize cloud CI runner' -- python scripts/setup_github_runner.py --install-runner
python scripts/release.py status
```

首次需要通过 GitHub CLI 授权仓库管理权限，可先用同一个命令入口，部署脚本
参数改为 `--authorize-github`，按照给出的 GitHub 设备授权页面完成登录。
注册 Runner 后移除服务器上的临时 GitHub CLI 授权；Runner 保留自己的凭据，
任务仅使用 GitHub 自动提供的只读 `GITHUB_TOKEN`。

```powershell
workbench exec -i i-5ts855rfiw9x8u2q1h4t -c 'cd /opt/minitv-ci/runner && bash svc.sh status'
```

修改代码后正常提交和推送 develop 即可，无须手工运行部署脚本或创建版本 tag。
