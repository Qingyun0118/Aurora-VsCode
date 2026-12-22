# Aurora for VS Code

**English** · [简体中文](README_zh.md)　|　[Download v0.1.4 (VSIX)](https://github.com/Qingyun0118/Aurora-VsCode/raw/main/downloads/aurora-vscode-0.1.4.vsix) · [Performance tests](VALIDATION.md) · [Aurora Desktop](https://github.com/Qingyun0118/Aurora-Desktop)

Aurora Light and Aurora Dark bring your GNOME desktop colors into VS Code. Use either theme on its own, or let [Aurora Desktop](https://github.com/Qingyun0118/Aurora-Desktop) switch the theme, accent and local wallpaper across your windows. The editor, sidebar and integrated terminal show different amounts of the same picture.

> **Upgrading from 0.1.3?** If you use the wallpaper feature, install the new VSIX, open the Aurora panel and choose **重新启用壁纸** (Re-enable wallpaper). This [updates the workbench adapter](#wallpaper-and-recovery). Reload all VS Code windows afterward. You can skip this step if you only use the themes or color sync.

![Aurora Dark with the appearance controls, TypeScript editor and integrated terminal](docs/screenshots/dark-terminal.png)

## Get started

1. [Download the v0.1.4 VSIX](https://github.com/Qingyun0118/Aurora-VsCode/raw/main/downloads/aurora-vscode-0.1.4.vsix). In VS Code 1.100 or later, open **Extensions → … → Install from VSIX…** and choose the file. VS Code keeps your current theme on first install.
2. For a standalone theme, open **Preferences: Color Theme** and choose **Aurora Light** or **Aurora Dark**. No desktop software or administrator access is needed.
3. To follow GNOME, apply a theme in **Aurora Desktop**, then open the Aurora icon in the Activity Bar and turn on **跟随桌面** (Follow desktop). The extension reads the desktop mode and one of eight accents. Selecting a different VS Code theme pauses sync.
4. For a background image, first read [Wallpaper and recovery](#wallpaper-and-recovery). Choose **启用壁纸** (Enable wallpaper), approve the change, then reload all VS Code windows.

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

In **0.1.4**, changing just the picture leaves VS Code's color settings untouched. When you return to a recent wallpaper, Aurora can reuse its compressed data if the browser still has it. Each window keeps one decoded image on its canvas.

We cycled through ten local JPEGs four times, changing the picture every 750 ms. The single-window test used VS Code 1.151.1 on Ubuntu GNOME with software rendering, 19% strength and no blur.

| Measurement | 0.1.3 retest | 0.1.4 |
| --- | ---: | ---: |
| Memory above a clean window before switching | 21.65 MiB | 26.36 MiB |
| Memory above a clean window after 40 changes and 55 s idle | 38.95 MiB | **27.70 MiB** |
| Extension host growth from before switching to the end of the idle period | 17.35 MiB | **0.57 MiB** |
| Total CPU time across Code processes during switching | 8.12 s | **1.83 s** |

These are proportional memory (PSS) samples from individual runs. The improvement was clearest after repeated changes. In a separate test with the status bar hidden, all 80 pictures reached the canvas in order, with a median delay of 138 ms. Both windows in the two-window test displayed all 20 requested pictures. See the [test report and raw data](VALIDATION.md) for details.

Aurora listens for desktop events without a background service or polling loop. It reads local JPEG, PNG and WebP files. Image paths stay in local extension storage and are excluded from Settings Sync.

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
