import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as path from 'node:path';
import * as vscode from 'vscode';

const run = promisify(execFile);
export interface PatchStatus {
    status: 'installed' | 'clean' | 'conflict' | 'unsupported' | 'permission' | 'changed';
    message: string;
}

export class Patch {
    constructor(private readonly root: string) {}

    async check(action: 'status' | 'install' | 'restore' = 'status'): Promise<PatchStatus> {
        if (process.platform !== 'linux') return { status:'unsupported', message:'工作台壁纸仅支持 Ubuntu 桌面版。' };
        const script = path.join(this.root, 'scripts', 'wallpaper.py');
        const args = ['/usr/bin/python3', '-I', script, action, '--app-root', vscode.env.appRoot];
        const invoke = async (elevate: boolean): Promise<PatchStatus> => {
            const [bin, ...argv] = elevate ? ['/usr/bin/pkexec', ...args] : args;
            let output: string;
            try {
                output = (await run(bin, argv, { timeout: elevate ? 120000 : 12000, maxBuffer: 8192 })).stdout;
            } catch (err) {
                const e = err as { stdout?:string; code?:number };
                if (!e.stdout) throw new Error(elevate ? '未获得授权，壁纸组件未更改。' : '无法运行壁纸工具，请检查 Python 3 和安装路径。');
                output = e.stdout;
            }
            return JSON.parse(output.trim().split('\n').pop()!) as PatchStatus;
        };
        const result = await invoke(false);
        if (result.status !== 'permission' || action === 'status' || vscode.env.appRoot !== '/usr/share/code/resources/app') return result;
        const consent = await vscode.window.showWarningMessage('此安装由系统管理，是否授权 Aurora 修改工作台入口文件？', {
            modal: true, detail: '仅本次' + (action === 'install' ? '安装' : '还原') + '需要系统授权。日常换图不需要管理员权限。'
        }, '继续授权');
        return consent === '继续授权' ? invoke(true) : result;
    }
}
