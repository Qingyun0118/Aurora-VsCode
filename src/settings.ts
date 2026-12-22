// Keep an ownership journal, so restoring never undoes a subsequent user edit.
export type Mode = 'light' | 'dark';
export type Colors = Record<string, unknown>;
export type Journal = {
    theme?: { before: string | null; applied: string };
    colors?: Record<string, { before: Colors; applied: Colors; existed: boolean }>;
};
export const names = { light: 'Aurora Light', dark: 'Aurora Dark' };
export const signalKey = 'aurora.wallpaperSignal';

export function mergeColors(current: Colors, journal: Journal, mode?: Mode, desired: Colors = {}): Colors {
    const result = { ...current };
    for (const variant of ['light', 'dark'] as Mode[]) {
        const key = '[' + names[variant] + ']';
        const old = journal.colors?.[key];
        const requested = mode === variant ? desired : {};
        if (!old && !Object.keys(requested).length) continue;
        const value = current[key];
        if (value !== undefined && (!value || typeof value !== 'object' || Array.isArray(value))) continue;
        const section: Colors = { ...value as Colors };
        // A user-defined value always wins, including an edit made during sync.
        for (const [id, last] of Object.entries(old?.applied ?? {})) {
            if (section[id] !== last) continue;
            if (old && id in old.before) section[id] = old.before[id];
            else delete section[id];
        }
        const applied: Colors = {};
        const before: Colors = {};
        for (const [id, next] of Object.entries(requested)) {
            if (id in section && id !== signalKey) continue;
            if (id in section) before[id] = section[id];
            section[id] = applied[id] = next;
        }
        const existed = old?.existed ?? value !== undefined;
        if (Object.keys(section).length || existed) result[key] = section;
        else delete result[key];
        if (Object.keys(applied).length) (journal.colors ??= {})[key] = { before, applied, existed };
        else if (journal.colors) delete journal.colors[key];
    }
    if (journal.colors && !Object.keys(journal.colors).length) delete journal.colors;
    return result;
}

export function nextTheme(current: string | undefined, journal: Journal, mode?: Mode): string | undefined {
    if (mode) {
        journal.theme = { before: journal.theme && journal.theme.applied === current ? journal.theme.before : current ?? null, applied: names[mode] };
        return names[mode];
    }
    const saved = journal.theme;
    delete journal.theme;
    return saved && saved.applied === current ? saved.before ?? undefined : current;
}
