# MiniTV Android 测试包

现有 React H5 通过 Capacitor 7 打包，应用 ID 为 `com.minitv.app`。
网页资源随 APK 安装，接口连接 `http://8.220.191.169:3001`。
For You 继续使用 MediaSource / blob，并支持 Android 返回键回到首页。

GitHub Actions 的 `Build Android APK` 在 develop 的 H5 或 Android 配置变更后
自动构建，并使用 Android 15（API 35）模拟器验证首页、接口、视频播放和返回键，
以及顶部状态栏和底部导航区域与页面深色背景一致。
APK、摘要、截图和验证结果保存在 `MiniTV-test-apk` artifact 中。

develop 验证成功后，马尼拉 Runner 通过 `release.py run --target android-test` 将签名包放入
`/opt/minitv-test/media/android`。按构建号与 SHA-256 命名，校验 API 下载内容后原子替换
`latest.json`，旧构建不能覆盖新版本。测试 API 的 `GET /v1/downloads/android` 返回版本、摘要和
下载路径，固定入口为 `/v1/downloads/android/latest.apk`。首次发布前不显示按钮，原生端隐藏下载入口。
此流程仅更新测试 H5 的 Android 下载，不替换官网正式客户端。

测试包使用稳定的调试签名，密钥保存在 GitHub Secret `ANDROID_DEBUG_KEYSTORE`。
本机备份为忽略文件 `work/android/debug.keystore`，请保留以便后续测试包覆盖安装。
此签名仅用于测试；应用商店发布应另设正式签名和 HTTPS 接口。

本机安装 JDK 21 与 Android SDK 35，并设置 `JAVA_HOME` 和 `ANDROID_HOME` 后：

```powershell
npm --prefix h5 ci
npm --prefix h5 run android:build
```

输出：`h5/android/app/build/outputs/apk/debug/app-debug.apk`。
本机可通过 `npm --prefix h5 run android:open` 打开 Android Studio。
