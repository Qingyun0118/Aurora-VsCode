# Aurora for VS Code

[English](README.md) · **简体中文**　|　[下载 v0.1.4 安装包](https://github.com/Qingyun0118/Aurora-VsCode/raw/main/downloads/aurora-vscode-0.1.4.vsix) · [性能实测](VALIDATION.md) · [Aurora Desktop](https://github.com/Qingyun0118/Aurora-Desktop)

Aurora Light 和 Aurora Dark 是两套可单独使用的 VS Code 主题。配合 [Aurora Desktop](https://github.com/Qingyun0118/Aurora-Desktop)，打开的窗口会跟随 GNOME 切换深浅模式、强调色和本地壁纸。侧栏、编辑器和集成终端共用同一张图片，各自控制透出比例。

> **从 0.1.3 升级**时，如果之前启用了整窗壁纸，请安装新版 VSIX，在 Aurora 面板点击 **重新启用壁纸**，确认[更新工作台补丁](#壁纸与还原)后重载所有 VS Code 窗口。只使用主题或配色同步时，安装新版即可。

![Aurora Dark 深色主题下的外观面板、TypeScript 编辑器与集成终端](docs/screenshots/dark-terminal.png)

## 开始使用

1. [下载 v0.1.4 VSIX](https://github.com/Qingyun0118/Aurora-VsCode/raw/main/downloads/aurora-vscode-0.1.4.vsix)，在 VS Code 1.100 或更高版本中打开 **扩展 → … → 从 VSIX 安装**，选择下载的文件。首次安装会保留原主题。
2. **只用主题**时，在命令面板搜索「颜色主题」，选择 **Aurora Light** 或 **Aurora Dark**。无需安装桌面套件，也无需管理员权限。
3. **跟随桌面**时，先在 Aurora Desktop 应用桌面主题，再点击 VS Code 活动栏里的 Aurora 图标，打开 **跟随桌面**。深浅模式和八种强调色随桌面切换。手动选择其他 VS Code 主题会暂停同步。
4. **显示壁纸**前，请先阅读[壁纸与还原](#壁纸与还原)。点击 **启用壁纸**，确认安装后重载所有窗口。

桌面联动适用于 Ubuntu GNOME。请使用 VS Code 默认配置文件，远程开发时将扩展安装在本地 UI 端。工作区指定了自己的主题时，扩展会保留该设置。

## 调整壁纸

![Aurora Light 浅色主题与本地壁纸《田野与积云》](docs/screenshots/light.png)

两张实测截图均使用 30% 强度，模糊为 0。面板会列出各区域经过对比度限制后的实际透出比例。壁纸细节较多时，可以试试 24% 强度和 2 像素模糊。

| 设置 | 范围 | 默认值 | 用途 |
| --- | --- | --- | --- |
| `aurora.strength` | 0–35 | 20 | 默认侧栏透出 20%，编辑器 14%，终端 12%。设为 0 隐藏壁纸。 |
| `aurora.blur` | 0–16 像素 | 0 | 只模糊图片。设为 0 可减少渲染开销。 |

主题分别定义工作台颜色、TextMate 与语义高亮、16 色终端。配色测试覆盖纯黑、纯白、复杂高亮和十张本地壁纸。对比度目标为主文字 7∶1，注释和辅助文字 4.5∶1，焦点指示 3∶1。其他扩展自绘页面、终端程序和用户自定义颜色可能影响实际效果。

## 壁纸与还原

> **整窗壁纸需要修改 VS Code 安装文件。** 启用时，扩展会校验并备份原始 `workbench.js`，再追加一段渲染脚本。此操作影响该安装的所有窗口，可能触发 [VS Code 安装完整性提示](https://code.visualstudio.com/docs/supporting/faq#_installation-appears-to-be-corrupt-unsupported)。Aurora 保留官方校验。只使用主题和桌面配色同步时，无需修改安装文件。

- 使用标准桌面版 VS Code。系统管理的安装在添加或移除补丁时可能需要管理员授权，日常换图无需授权。壁纸补丁不支持 Snap、Flatpak、只读安装及网页版。
- 若已有 Background Cover 补丁，请先通过原插件移除。VS Code 升级后，在 Aurora 面板刷新并根据提示重新启用。
- **卸载前**，点击 **还原原有外观**，恢复之前的主题并移除补丁。想保留配色同步时，单独点击 **移除壁纸补丁**。完成后重载所有窗口。
- 如 VS Code 无法启动，可在源码目录或解压后的 VSIX 的 `extension/` 目录执行下列命令。仅在确认脚本可信且标准系统安装提示权限不足时使用最后一条。

```sh
/usr/bin/python3 -I scripts/wallpaper.py status
/usr/bin/python3 -I scripts/wallpaper.py restore
# 仅在系统安装需要授权时使用
pkexec /usr/bin/python3 -I "$PWD/scripts/wallpaper.py" restore
```

## 性能和隐私

**0.1.4** 在只换壁纸时不再改写 VS Code 的配色设置。切回最近用过的图片时，Aurora 会复用浏览器尚未回收的压缩数据。每个窗口的画布只保留当前画面。

在 Ubuntu GNOME 上，我们以 750 毫秒的间隔循环切换十张本地 JPEG，共四轮。单窗口测试使用 VS Code 1.151.1、软件渲染、19% 壁纸强度和 0 像素模糊。

| 测量项目 | 0.1.3 复测 | 0.1.4 |
| --- | ---: | ---: |
| 换图前相对空白窗口的内存增量 | 21.65 MiB | 26.36 MiB |
| 换图 40 次并静置 55 秒后，相对空白窗口的内存增量 | 38.95 MiB | **27.70 MiB** |
| 从换图前到静置结束，扩展宿主自身的内存增长 | 17.35 MiB | **0.57 MiB** |
| 换图期间 Code 各进程合计 CPU 时间 | 8.12 秒 | **1.83 秒** |

表中内存为单轮测得的分摊内存（PSS），主要改善发生在连续换图后。另一次测试中，隐藏状态栏后，80 次换图均按顺序到达画布，延迟中位数为 138 毫秒。双窗口测试中，两个窗口各自完成了全部 20 次换图。详见[验收记录与原始数据](VALIDATION.md)。

扩展监听桌面变更事件，无常驻壁纸服务和持续轮询。壁纸来自本地 JPEG、PNG 或 WebP 文件。图片路径仅保存在扩展的本地存储中，不参与 VS Code 设置同步。

## 构建与测试

使用 Node.js 24、npm、Python 3 和 GNOME GSettings。预览优先使用 Python GI 和 GdkPixbuf。可选图库测试需要 Pillow 和 `../Aurora-Desktop/wallpapers/` 下的十张桌面壁纸。VSIX 无 npm 运行时依赖。

```sh
npm ci --ignore-scripts
npm test
npm run package
```

构建结果保存在 `dist/`。测试方法、环境和适用范围见[验收记录](VALIDATION.md)。

## 许可与致谢

代码使用 [GPL-3.0-only](LICENSE) 许可。图标来自 Aurora Desktop，壁纸交互参考 [Background Cover](https://github.com/AShujiao/vscode-background-cover)。截图中的壁纸是本地图库里的吉卜力《龙猫》和《魔女宅急便》剧照，作品权利归原权利人所有。扩展未打包壁纸原图。
