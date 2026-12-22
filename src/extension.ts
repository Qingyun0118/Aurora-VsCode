import * as vscode from 'vscode';
import { watch, promises as fs } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { readDesktop, watchDesktop, type DesktopState } from './desktop';
import { MAX_STRENGTH, style } from './runtime';
import { nextTheme, mergeColors, signalKey, type Colors } from './settings';
import { atomic, readJson, Store, type Preferences } from './storage';
import { Patch, type PatchStatus } from './patch';
import { Panel } from './panel';

const target = vscode.ConfigurationTarget.Global;
const workbench = () => vscode.workspace.getConfiguration('workbench');
function setting(name: string, fallback: number, max: number) {
    const n = vscode.workspace.getConfiguration('aurora').get<number>(name, fallback);
    return Number.isFinite(n) ? Math.min(max, Math.max(0, Math.round(n))) : fallback;
}

class Companion {
    private readonly store: Store;
    private readonly panel: Panel;
    private readonly patch: Patch;
    private patchState?: PatchStatus;
    private desktop?: ReturnType<typeof watchDesktop>;
    private timer?: NodeJS.Timeout;
    private pending = Promise.resolve();
    private disposed = false;
    private lastProblem = '';
    private lastApplied?: string;
    private pendingMismatch?: string;
    private writing = false;
    private lastInput?: string;
    private wallpaperNotice?: vscode.StatusBarItem;
    private lastWallpaper?: string;
    private wallpaperRevision = 0;

    constructor(ctx: vscode.ExtensionContext) {
        this.store = new Store(ctx.globalStorageUri.fsPath);
        this.patch = new Patch(ctx.extensionPath);
        this.panel = new Panel(ctx.extensionUri, () => this.schedule());
        const register = (name: string, action: () => Promise<unknown>) =>
            vscode.commands.registerCommand('aurora.' + name, () => this.enqueue(action, true));
        ctx.subscriptions.push(this,
            vscode.window.registerWebviewViewProvider('aurora.appearance', this.panel),
            vscode.commands.registerCommand('aurora.open', () => vscode.commands.executeCommand('aurora.appearance.focus')),
            register('start', () => this.sync('start')),
            register('pause', () => this.sync('pause')),
            register('refresh', async () => {
                this.lastInput = undefined;
                this.lastWallpaper = undefined;
                this.patchState = undefined;
                await this.sync();
            }),
            register('enableWallpaper', () => this.changePatch(true)),
            register('restoreWallpaper', () => this.changePatch(false)),
            register('restore', () => this.restore()),
            vscode.workspace.onDidChangeConfiguration(e => {
                if (e.affectsConfiguration('aurora')) this.schedule();
                if (!this.writing && e.affectsConfiguration('workbench.colorTheme') && this.lastApplied) this.schedule(300);
            }),
            vscode.window.onDidChangeWindowState(e => {
                if (e.focused && (this.desktop || this.panel.visible)) this.schedule();
            })
        );
    }

    async init(ctx: vscode.ExtensionContext) {
        await fs.mkdir(this.store.dir, {recursive:true,mode:0o700});
        try {
            const watcher = watch(this.store.dir, {persistent:false}, (_, file) => {
                if (!this.writing && file === 'sync.json') {
                    this.patchState = undefined;
                    this.lastInput = undefined;
                    this.schedule(250);
                }
            });
            watcher.on('error', () => watcher.close());
            ctx.subscriptions.push({dispose: () => watcher.close()});
        } catch {
            // Exhausted inotify quotas should not break theme activation.
            void vscode.window.showWarningMessage('Aurora · 无法监听系统文件，请用“刷新桌面外观”手动同步。');
        }
        await this.enqueue(() => this.sync());
    }

    private enqueue(fn: () => Promise<unknown>, explicit = false) {
        this.pending = this.pending.then(async () => {
            if (this.disposed) return;
            try {
                await fn();
                this.lastProblem = '';
            } catch (err) {
                const error = err instanceof Error ? err.message : String(err);
                if (explicit || this.lastProblem !== error) void vscode.window.showErrorMessage('Aurora · ' + error);
                this.lastProblem = error;
            }
        });
        return this.pending;
    }

    private schedule(delay = 105) {
        if (this.disposed) return;
        clearTimeout(this.timer);
        this.timer = setTimeout(() => void this.enqueue(() => this.sync()), delay);
    }

    private listen(active: boolean) {
        if (!active) {
            this.desktop?.dispose();
            this.desktop = undefined;
        } else {
            this.desktop ??= watchDesktop(() => this.schedule());
        }
    }

    private async status(): Promise<PatchStatus> {
        try { return await this.patch.check(); }
        catch { return { status:'unsupported', message:'壁纸组件不可用，请检查本机 Python 3。主题仍可单独使用。' }; }
    }

    private async sync(operation?: 'start'|'pause'|'enable'|'remove'|'restore') {
        const initial = await this.store.load();
        if (!operation && !initial.follow && !this.panel.visible) {
            this.listen(false);
            this.lastApplied = undefined;
            return;
        }
        this.listen(true);
        const desktop = await readDesktop();
        this.desktop?.watchWallpaper(desktop.wallpaper);
        const strength = setting('strength', 20, MAX_STRENGTH);
        const blur = setting('blur', 0, 16);
        const input = JSON.stringify([desktop, strength, blur, initial.follow, initial.wallpaper, initial.journal.theme,
            workbench().get('colorTheme'), this.panel.visible]);
        if (!operation && !this.pendingMismatch && this.lastInput === input && !this.panel.visible) return;
        this.lastInput = undefined;
        const colors = style(desktop.mode, desktop.accent, strength);
        if (this.panel.visible || initial.wallpaper || operation === 'enable') {
            this.patchState ??= await this.status();
        }
        const patch = this.patchState;
        let hint = '';
        let prefs = initial;
        this.writing = true;
        try {
            await this.store.change(async state => {
                prefs = state;
                // A previous lock holder may have updated the journal before VS Code
                // delivered the matching settings event to this extension host.
                if (!operation && !isDeepStrictEqual(initial, state)) {
                    this.patchState = undefined;
                    this.schedule(280);
                    return;
                }
                const explicit = operation === 'start' || operation === 'enable';
                if (explicit) state.follow = true;
                if (operation === 'pause' || operation === 'restore') state.follow = false;
                if (operation === 'enable') state.wallpaper = true;
                if (operation === 'remove' || operation === 'restore') state.wallpaper = false;
                const theme = workbench().inspect<string>('colorTheme');
                if (state.follow && !explicit && state.journal.theme && theme?.globalValue !== state.journal.theme.applied) {
                    const mismatch = JSON.stringify([theme?.globalValue, state.journal.theme.applied]);
                    if (this.pendingMismatch !== mismatch) {
                        this.pendingMismatch = mismatch;
                        this.schedule(450);
                        return;
                    }
                    state.follow = false;
                    hint = '已保留手动选择的主题，桌面同步已暂停。';
                }
                this.pendingMismatch = undefined;
                if (state.follow && (theme?.workspaceValue !== undefined || theme?.workspaceFolderValue !== undefined)) {
                    hint = '当前工作区指定了主题，已保留工作区设置。';
                    return;
                }
                if (operation === 'restore' || (state.follow && !desktop.active) || hint) {
                    await this.apply(state);
                } else if (state.follow && desktop.active) {
                    await this.apply(state, desktop, strength, blur);
                } else if (operation === 'remove') {
                    await fs.rm(this.store.imageFile, { force: true });
                    this.notifyWallpaper();
                    if (state.journal.theme && theme?.globalValue === state.journal.theme.applied) {
                        const mode = theme.globalValue === 'Aurora Dark' ? 'dark' : 'light';
                        const delta = { ...state.journal.colors?.['[Aurora ' + (mode === 'dark' ? 'Dark' : 'Light') + ']']?.applied };
                        delete delta[signalKey];
                        delete delta['terminal.background'];
                        await this.writeColors(state, mode, delta);
                    }
                }
            });
        } finally {
            this.writing = false;
        }
        if (!operation && isDeepStrictEqual(prefs, initial)) this.lastInput = input;
        this.lastApplied = prefs.follow ? prefs.journal.theme?.applied : undefined;
        this.listen(prefs.follow || this.panel.visible);
        if (!desktop.active) hint = '未检测到 Aurora Desktop。请先在桌面启用 Aurora。';
        else if (!desktop.wallpaper) hint = '当前壁纸不可用，使用纯色背景。';
        else if (patch && !['clean','installed'].includes(patch.status)) hint ||= patch.message;
        else if (prefs.wallpaper && patch?.status !== 'installed') hint ||= '工作台入口已更新，请重新启用壁纸。';
        if (hint && operation === 'start') void vscode.window.showInformationMessage('Aurora · ' + hint);
        this.panel.update({
            ...desktop, image:desktop.wallpaper, follow:prefs.follow, wallpaper:prefs.wallpaper,
            patch:patch?.status ?? 'clean', hint, strength, blur,
            sidebar:Math.round(colors.sidebar * 1000) / 10,
            editor:Math.round(colors.editor * 1000) / 10,
            terminal:Math.round(colors.terminal * 1000) / 10
        });
    }

    private async writeColors(state: Preferences, mode?: 'light'|'dark', desired?: Colors) {
        const existing = workbench().inspect<Colors>('colorCustomizations')?.globalValue;
        const current = existing ?? {};
        const previous = structuredClone(state.journal);
        const updated = mergeColors(current, state.journal, mode, desired);
        if (!isDeepStrictEqual(current, updated)) {
            // Persist the recovery data before making the first user-visible change.
            if (mode) await atomic(this.store.settingsFile, state);
            try {
                await workbench().update('colorCustomizations', Object.keys(updated).length ? updated : undefined, target);
            } catch (error) {
                state.journal = previous;
                await atomic(this.store.settingsFile, state);
                throw error;
            }
        }
    }

    // The local workbench adapter observes this empty item even with the bar hidden.
    // Only a window-local counter crosses the UI boundary, never the file path.
    private notifyWallpaper(key?: string) {
        if (this.disposed) return;
        if (key) {
            if (key === this.lastWallpaper) return;
            if (!this.wallpaperNotice) {
                this.wallpaperNotice = vscode.window.createStatusBarItem('wallpaper', vscode.StatusBarAlignment.Right);
                this.wallpaperNotice.name = 'Aurora · 壁纸';
                this.wallpaperNotice.show();
            }
            const sequence = ++this.wallpaperRevision & 0xffffff;
            this.wallpaperNotice.color = '#' + sequence.toString(16).padStart(6, '0');
        } else {
            this.wallpaperNotice?.dispose();
            this.wallpaperNotice = undefined;
        }
        this.lastWallpaper = key;
    }

    private async apply(state: Preferences, desktop?: DesktopState, strength = 20, blur = 0) {
        const { mode, accent, wallpaper, revision } = desktop ?? {};
        const variant = mode ? style(mode, accent, strength) : undefined;
        const desired: Colors = { ...variant?.colors };
        if (mode && variant && wallpaper && strength && state.wallpaper && this.patchState?.status === 'installed') {
            const { sidebar, editor, terminal, paper } = variant;
            const data = { mode, file: wallpaper, revision, sidebar, editor, terminal, blur };
            if (!isDeepStrictEqual(await readJson(this.store.imageFile, null), data)) {
                await atomic(this.store.imageFile, data);
            }
            if (terminal > 0) desired['terminal.background'] = paper + '00';
            // Keep this flag stable: changing a color rebuilds the whole VS Code
            // configuration. Notify this window even if a peer wrote the file.
            desired[signalKey] = '#000001';
            this.notifyWallpaper(JSON.stringify(data));
        } else {
            await fs.rm(this.store.imageFile, {force:true});
            this.notifyWallpaper();
        }
        await this.writeColors(state, mode, desired);
        const before = workbench().inspect<string>('colorTheme')?.globalValue;
        const previous = structuredClone(state.journal);
        const after = nextTheme(before, state.journal, mode);
        if (before !== after) {
            if (mode) await atomic(this.store.settingsFile, state);
            try {
                await workbench().update('colorTheme', after, target);
            } catch (error) {
                state.journal = previous;
                await atomic(this.store.settingsFile, state);
                throw error;
            }
        }
    }

    private async changePatch(install: boolean) {
        const answer = install ? '启用壁纸并同步' : '移除壁纸';
        const detail = install
            ? '将备份并修改本机 VS Code 的 workbench.js，在 Aurora 主题下显示本地壁纸，同时启用桌面同步。影响此安装的所有窗口，可能出现完整性提示。升级后可能需要重新启用。'
            : '移除本安装的 Aurora 壁纸适配层，保留主题及桌面同步设置。';
        if (await vscode.window.showWarningMessage('Aurora · ' + answer, {modal:true, detail}, answer) !== answer) return;
        const result = this.patchState = await this.patch.check(install ? 'install' : 'restore');
        if (result.status !== (install ? 'installed' : 'clean')) {
            await this.sync();
            throw new Error(result.message);
        }
        await this.sync(install ? 'enable' : 'remove');
        this.reload(result.message);
    }

    private async restore() {
        const state = await this.store.load();
        const remove = state.wallpaper || (await this.status()).status === 'installed';
        const detail = '将暂停同步，还原此前的主题与托管颜色，并保留后续手动修改。' +
            (remove ? '同时移除此安装下所有窗口的 Aurora 壁纸适配层。' : '');
        if (await vscode.window.showWarningMessage('还原 VS Code 外观？',{modal:true, detail},'还原外观') !== '还原外观') return;
        await this.sync('restore');
        if (remove) {
            const result = this.patchState = await this.patch.check('restore');
            await this.sync();
            if (result.status !== 'clean') throw new Error('主题已还原。' + result.message);
            this.reload(result.message);
        } else void vscode.window.showInformationMessage('Aurora · 已还原外观。');
    }

    private reload(message: string) {
        void vscode.window.showInformationMessage('Aurora · ' + message, '重载当前窗口').then(choice => {
            if (choice) void vscode.commands.executeCommand('workbench.action.reloadWindow');
        });
    }

    dispose() {
        this.disposed = true;
        this.wallpaperNotice?.dispose();
        this.desktop?.dispose();
        clearTimeout(this.timer);
    }
}

export async function activate(context: vscode.ExtensionContext) {
    await new Companion(context).init(context);
}
