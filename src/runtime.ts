import type { Mode } from './settings';

type Table = { paper: string; levels: { sidebar: number; editor: number; terminal: number }[]; colors: Record<string, Record<string,string>> };
const data: Record<Mode, Table> & { accents: Record<string,string> } = require('./runtime.json');
export const ACCENTS = data.accents;
export const MAX_STRENGTH = data.light.levels.length - 1;

export function style(mode: Mode, accent = 'blue', strength = 20) {
    const row = data[mode];
    const level = Number.isFinite(strength) ? Math.min(row.levels.length - 1, Math.max(0, Math.round(strength))) : 20;
    return { ...row.levels[level], paper: row.paper, colors: row.colors[accent] ?? row.colors.blue };
}
