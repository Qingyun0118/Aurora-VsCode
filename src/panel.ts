import * as vscode from 'vscode';
import * as path from 'node:path';
import { readFile, stat } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomBytes } from 'node:crypto';
import type { DesktopState } from './desktop';
import type { Preferences } from './storage';
import type { PatchStatus } from './patch';
import { ACCENTS, MAX_STRENGTH } from './runtime';

export type ViewModel = Omit<DesktopState,'wallpaper'> & { image?:string } & Pick<Preferences,'follow'|'wallpaper'> & {
    patch: PatchStatus['status']; hint: string;
    strength: number; blur: number; sidebar: number; editor: number; terminal: number;
};

export class Panel implements vscode.WebviewViewProvider {
    private preview?: { revision?: string; file: string; url: Promise<string | undefined> };
    private view?: vscode.WebviewView;
    private latest?: ViewModel;
    private readonly media: vscode.Uri;

    constructor(extension: vscode.Uri, private readonly refresh: () => void) {
        this.media = vscode.Uri.joinPath(extension, 'media');
    }
    get visible() { return !!this.view?.visible; }

    async resolveWebviewView(view: vscode.WebviewView) {
        this.view = view;
        const web = view.webview;
        web.options = { enableScripts:true, localResourceRoots:[this.media] };
        const url = (name: string) => web.asWebviewUri(vscode.Uri.joinPath(this.media, name)).toString();
        const substitutions: Record<string,string> = {
            cspSource: web.cspSource, cssUri:url('panel.css'), jsUri:url('panel.js'),
            nonce: randomBytes(18).toString('hex')
        };
        const disposables = [
            web.onDidReceiveMessage(async msg => {
                if (msg?.type === 'ready') {
                    if (this.latest) this.update(this.latest);
                    this.refresh();
                } else if (msg?.type === 'command' &&
                    ['start','pause','refresh','enableWallpaper','restoreWallpaper','restore'].includes(msg.command)) {
                    await vscode.commands.executeCommand('aurora.' + msg.command);
                } else if (msg?.type === 'setting' && ['strength','blur'].includes(msg.key) &&
                    Number.isInteger(msg.value) && msg.value >= 0 && msg.value <= (msg.key === 'blur' ? 16 : MAX_STRENGTH)) {
                    await vscode.workspace.getConfiguration('aurora').update(msg.key, msg.value, vscode.ConfigurationTarget.Global);
                }
            }),
            view.onDidChangeVisibility(() => {
                if (!view.visible) this.preview = undefined;
                this.refresh();
            })
        ];
        view.onDidDispose(() => {
            if (this.view === view) { this.view = undefined; this.preview = undefined; }
            disposables.forEach(d => d.dispose());
            this.refresh();
        });
        const html = await readFile(vscode.Uri.joinPath(this.media, 'panel.html').fsPath, 'utf8');
        web.html = html.replace(/\{\{(\w+)\}\}/g, (_, key) => substitutions[key] ?? '');
    }

    // A small in-memory preview avoids granting the Webview access to the user's picture folder.
    private async thumbnail(file: string): Promise<string | undefined> {
        try {
            const { stdout } = await promisify(execFile)('/usr/bin/python3', ['-IB', '-c',
                'import gi,sys;gi.require_version("GdkPixbuf","2.0");from gi.repository import GdkPixbuf;' +
                'p=GdkPixbuf.Pixbuf.new_from_file_at_scale(sys.argv[1],560,315,True).apply_embedded_orientation();' +
                'sys.stdout.buffer.write(p.save_to_bufferv("jpeg",["quality"],["84"])[1])', file],
                { timeout: 2500, maxBuffer: 512 * 1024, encoding:'buffer' });
            return 'data:image/jpeg;base64,' + stdout.toString('base64');
        } catch {
            // Some sandboxed desktops cannot start the system thumbnailer.
            if ((await stat(file)).size <= 1024 * 1024) {
                const type = path.extname(file).toLowerCase().slice(1).replace(/^jpg$/, 'jpeg');
                return 'data:image/' + type + ';base64,' + await readFile(file, 'base64');
            }
        }
    }

    update(model: ViewModel) {
        this.latest = model;
        if (!this.view?.visible) return;
        const web = this.view.webview;
        const { wallpaper: enabled, ...data } = model;
        if (model.image && (this.preview?.file !== model.image || this.preview.revision !== model.revision)) {
            this.preview = { file:model.image, revision:model.revision, url:this.thumbnail(model.image).catch(() => undefined) };
        }
        if (!model.image) this.preview = undefined;
        void Promise.resolve(this.preview?.url).then(image => {
            if (this.latest !== model || this.view?.webview !== web) return;
            void web.postMessage({
                ...data, type: 'state', wallpaper: enabled, accentHex: ACCENTS[model.accent], image,
                available: !!model.image, file: model.image ? path.basename(model.image) : undefined
            });
        });
    }
}
