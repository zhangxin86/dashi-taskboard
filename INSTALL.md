# 在 macOS 安装 Dashi Taskboard

> 帮我安装这个仓库中的插件 https://github.com/zhangxin86/dashi-taskboard

这是 zhangxin86 维护的源码版，面向带 Codex 桌面界面的 Mac。通过本地启动器和私有调试管道把任务面板嵌入 Codex。安装前请确认信任代码，启动器能接触当前窗口的内容。首次使用可能需要登录。此路径无需全局 Node、npm、Rust、Xcode 或管理员权限。

## 给执行安装的 Codex

1. 用户给出仓库根地址时，使用 `zhangxin86/dashi-taskboard` 的远端 `main` 最新提交。用户明确指定分支、标签或提交时，使用指定版本。在新目录中取得完整源码。可以用 Git，也可以下载 GitHub 对应版本的 ZIP 并用系统 `ditto -x -k` 解压。复用已有源码前，先确认工作区干净且提交与目标版本一致。不要修改已有开发目录，不要安装上游发行包。
2. 在源码根目录检查本文件和脚本，然后执行 `/bin/bash install.sh`。若沙箱禁止联网、检查进程或写入用户应用目录，请按宿主要求申请本次安装所需权限。无需另行执行 npm 命令、启用调试端口或修改系统配置。
3. 安装器检查桌面应用和已有文件，按本机架构下载并校验固定版本 Node，用锁文件在临时目录构建，启动临时服务验证页面和 CLI，通过后安装到 `~/Applications/Dashi Taskboard.app`，并尝试打开。
4. 检查最后的状态。若当前 Codex 正在运行，告知用户保存工作，自己正常退出后双击个人应用目录里的 **Dashi Taskboard**。不要代为关闭、重启或附加到现有窗口。之后也通过该入口启动带任务面板的 Codex。
5. 启动后在源码目录执行 `/bin/bash install.sh doctor`，或直接运行 `"$HOME/Applications/Dashi Taskboard.app/Contents/MacOS/Dashi" doctor`。只有 `sidebar_verified` 表示本次启动已实际加载过看板。可再点“任务面板 → 对话 → 任务面板”确认切换。向用户报告真实结果及遗留步骤，勿创建项目、任务、自动化或改写项目规则。

| 状态 | 含义和处理 |
| --- | --- |
| `package_verified` | 临时服务、前端入口和 CLI 通过包内自检，继续查看安装结果。 |
| `restart_required` | 已装好，等待用户退出普通 Codex 后从 Dashi Taskboard 打开。 |
| `installed_not_running` | 已安装，尚未启动或已退出。 |
| `starting`、`service_only`、`sidebar_unverified` | 尚未确认侧栏。检查登录和面板可见性，待窗口加载后重跑 doctor。 |
| `sidebar_verified` | 本次启动已收到入口、可见面板、内嵌页加载及就绪回执，服务和 CLI 检查也通过。 |

`doctor` 未能确认侧栏时返回非零。安装成功且等待重启时安装命令会正常退出，不能仅用退出码判断侧栏可用。

## 运行与维护

- 首次下载需能访问 nodejs.org 和 npm 仓库。默认查找 `/Applications` 和 `~/Applications` 下的 ChatGPT.app 或 Codex.app。若安装在其他位置，可在终端以 `DASHI_CODEX_APP="/实际目录/Codex.app" /bin/bash install.sh` 指定路径，之后每次启动也需提供此变量。
- 安装器建立 `~/.local/bin/taskctl` 和 `~/.agents/skills/` 下 `manage-taskboard`、`track-project-progress` 的链接。已有其他版本占用同名位置时会停止并保留原件。先确认使用哪个版本，勿强制覆盖。
- 仅监听本机动态端口。通过该启动器运行时，请用 `"$HOME/.local/bin/taskctl" --json project list` 访问对应服务。看板、附件和独立窗口配置位于 `~/Library/Application Support/Dashi Taskboard/`。不会自动迁移其他看板，也不会自动开启认领。进度跟踪按需在项目内启用。
- 重新打开用 `/bin/bash install.sh open`。更新前正常退出由 Dashi 启动的 Codex，按第 1 步重新获取本仓库 `main` 的最新源码或用户指定的版本，再在源码根目录运行 `/bin/bash install.sh update`。该命令安装当前源码，不会自动拉取更新。
- 正常退出后，用 `/bin/bash install.sh uninstall` 移除本版应用及指向它的链接。看板数据、附件、窗口配置和下载缓存保留。
