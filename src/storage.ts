import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { Journal } from './settings';

export interface Preferences {
    follow: boolean;
    wallpaper: boolean;
    journal: Journal;
}

export async function readJson<T>(file: string, fallback: T): Promise<T> {
    try {
        return JSON.parse(await fs.readFile(file, 'utf8')) as T;
    } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return fallback;
        throw err;
    }
}

export async function atomic(file: string, value: unknown): Promise<void> {
    const temp = file + '.' + randomUUID();
    try {
        await fs.writeFile(temp, JSON.stringify(value), { mode: 0o600, flag: 'wx' });
        await fs.rename(temp, file);
    } finally {
        await fs.unlink(temp).catch(() => {});
    }
}

export class Store {
    readonly settingsFile: string;
    readonly imageFile: string;
    constructor(readonly dir: string) {
        this.settingsFile = path.join(dir, 'sync.json');
        this.imageFile = path.join(dir, 'wallpaper.json');
    }

    async load(): Promise<Preferences> {
        const state = await readJson<Preferences>(this.settingsFile, { follow: false, wallpaper: false, journal: {} });
        if (!state?.journal || typeof state.journal !== 'object' ||
            typeof state.follow !== 'boolean' || typeof state.wallpaper !== 'boolean') {
            throw new Error('无法读取 Aurora 同步备份，已停止写入。');
        }
        return state;
    }

    // One critical section per local VS Code profile, even with several windows.
    async change(fn: (state: Preferences) => Promise<void>): Promise<void> {
        await fs.mkdir(this.dir, { recursive: true, mode: 0o700 });
        const lock = path.join(this.dir, 'sync.lock');
        const until = Date.now() + 5000;
        for (;;) {
            try {
                await fs.writeFile(lock, String(process.pid), { flag: 'wx', mode: 0o600 });
                break;
            } catch (e) {
                if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
                const st = await fs.stat(lock).catch(() => null);
                if (!st) continue;
                if (Date.now() - st.mtimeMs > 15000) {
                    const owner = Number(await fs.readFile(lock, 'utf8').catch(() => '0'));
                    try { if (owner > 0) process.kill(owner, 0); else throw new Error(); }
                    catch (error) {
                        if (!owner || (error as NodeJS.ErrnoException).code === 'ESRCH') {
                            await fs.unlink(lock).catch(() => {});
                            continue;
                        }
                    }
                }
                if (Date.now() > until) throw new Error('另一窗口正在更新 Aurora，请稍后重试。');
                await new Promise(resolve => setTimeout(resolve, 60));
            }
        }
        try {
            const state = await this.load();
            const before = structuredClone(state);
            await fn(state);
            if (!isDeepStrictEqual(before, state)) await atomic(this.settingsFile, state);
        } finally {
            await fs.unlink(lock).catch(() => {});
        }
    }
}
