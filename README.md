# Aurora for VS Code

**English** · [简体中文](README_zh.md)　|　[Download v0.1.3](https://github.com/Qingyun0118/Aurora-VsCode/raw/main/downloads/aurora-vscode-0.1.3.vsix) · [Performance tests](VALIDATION.md) · [Aurora Desktop](https://github.com/Qingyun0118/Aurora-Desktop)

Aurora Light and Aurora Dark bring your GNOME desktop colors into VS Code. Use either theme on its own, or let [Aurora Desktop](https://github.com/Qingyun0118/Aurora-Desktop) switch the theme, accent and local wallpaper across your windows. The editor, sidebar and integrated terminal show different amounts of the same picture.

![Aurora Dark with the appearance controls, TypeScript editor and integrated terminal](docs/screenshots/dark-terminal.png)

## Get started

1. [Download the VSIX](https://github.com/Qingyun0118/Aurora-VsCode/raw/main/downloads/aurora-vscode-0.1.3.vsix). In VS Code, open **Extensions → … → Install from VSIX…** and choose the file. VS Code keeps your current theme until you make a selection.
2. For a standalone theme, open **Preferences: Color Theme** and choose **Aurora Light** or **Aurora Dark**. No desktop software or administrator access is needed.
3. To follow GNOME, apply a theme in **Aurora Desktop**, then open the Aurora icon in the Activity Bar and turn on **跟随桌面** (Follow desktop). The extension reads the desktop mode and one of eight accents. Selecting a different VS Code theme pauses sync.
4. For a background image, first read [Wallpaper and recovery](#wallpaper-and-recovery). Choose **启用壁纸** (Enable wallpaper), approve the change, then reload all VS Code windows. If you already have a previous adapter installed, use **重新启用壁纸** to update it.

Desktop sync targets Ubuntu GNOME. The extension uses the local UI host, including in remote sessions. Use the default VS Code profile. The appearance panel is currently in Simplified Chinese.

## Make the picture fit the code

![Aurora Light with a local landscape and the wallpaper controls](docs/screenshots/light.png)

Both screenshots use 30% strength and no blur. The panel shows the effective values after contrast limits are applied. To see more of a busy image without sharpening its edges, try 24% strength and 2 px blur.

| Setting | Range | Default | Effect |
| --- | --- | --- | --- |
| `aurora.strength` | 0–35 | 20 | At 20%, the sidebar shows 20% of the image, the editor 14% and the terminal 12%. Zero hides the picture. |
| `aurora.blur` | 0–16 px | 0 | Softens the image without blurring text. Zero avoids the blur pass. |

The themes define workbench colors, TextMate and semantic highlighting, and 16 ANSI colors. The contrast tests cover text over black, white, saturated highlights and ten local wallpapers. Targets are 7∶1 for main text, 4.5∶1 for comments and supporting text, and 3∶1 for focus indicators. Custom colors, third-party views and terminal programs can change the result.

## Wallpaper and recovery

> **The optional wallpaper feature modifies the VS Code installation.** It appends a small renderer to `workbench.js` and keeps a verified original backup. The change affects the installation across windows and can trigger a [VS Code integrity warning](https://code.visualstudio.com/docs/supporting/faq#_installation-appears-to-be-corrupt-unsupported). Aurora leaves the check enabled. The two themes and GNOME color sync work without this modification.

- Use a standard writable desktop installation. System-owned files may require authorization to install or remove the adapter. Normal wallpaper changes require no elevation. Snap, Flatpak, read-only installations and the web client are unsupported for this feature.
- Remove any Background Cover patch with its own controls first. After a VS Code update, refresh the panel and re-enable the adapter if prompted.
- **Before uninstalling**, choose **还原原有外观** to restore the previous theme and remove the adapter. To keep theme sync, choose **移除壁纸补丁** instead. Reload all windows to finish.
- If VS Code cannot start, run these commands from this repository or the unpacked VSIX's `extension/` directory. Use the last command only if the verified system installation needs administrator access.

```sh
/usr/bin/python3 -I scripts/wallpaper.py status
/usr/bin/python3 -I scripts/wallpaper.py restore
# Only if file ownership requires it
pkexec /usr/bin/python3 -I "$PWD/scripts/wallpaper.py" restore
```

## Performance and privacy

In a software-rendered VS Code 1.151.1 session, the synced window used **19.3 MiB** more proportional memory than a clean window at 50 seconds, including **1.6 MiB** in the extension host. After 40 rapid wallpaper changes and 55 seconds of rest, the difference was about **42 MiB**. See the [measurements and limitations](VALIDATION.md) before comparing machines.

Aurora listens for desktop changes and keeps one static image layer per window. It reads local JPEG, PNG and WebP files, has no wallpaper service or background polling loop, and stores the image path in local extension storage. Color overrides are scoped to Aurora themes in user settings. The image path is excluded from settings sync.

## Build and test

Use Node.js 24, npm, Python 3 and GNOME GSettings. The preview uses Python GI and GdkPixbuf when available. The optional gallery test needs Pillow and the ten images in `../Aurora-Desktop/wallpapers/`. The VSIX includes no npm runtime dependencies.

```sh
npm ci --ignore-scripts
npm test
npm run package
```

The build writes a VSIX to `dist/`. See [the validation report](VALIDATION.md) for the test setup and measured limits.

## Credits

[GPL-3.0-only](LICENSE). The icon comes from Aurora Desktop. [Background Cover](https://github.com/AShujiao/vscode-background-cover) inspired the wallpaper controls. The screenshots show two local Studio Ghibli stills from *My Neighbor Totoro* and *Kiki’s Delivery Service*. The artwork belongs to its respective owners. No wallpaper files are bundled in the extension.
