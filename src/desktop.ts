import { execFile } from 'node:child_process';
import { constants, FSWatcher, watch } from 'node:fs';
import { open, stat, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

export interface DesktopState {
  active: boolean;
  mode: 'light' | 'dark';
  accent: string;
  wallpaper?: string;
  revision?: string;
}

const run = promisify(execFile);
const accents = new Set(['blue', 'purple', 'pink', 'red', 'orange', 'yellow', 'green', 'grey']);

function xdg(name: string, fallback: string): string {
  const path = process.env[name];
  return path && isAbsolute(path) ? path : join(homedir(), fallback);
}

function stateDir(): string {
  return join(xdg('XDG_STATE_HOME', '.local/state'), 'aurora-desktop');
}

// Never follow a command or load code from Aurora's installation record.
async function record(name: string): Promise<Record<string, unknown> | undefined> {
  try {
    const file = await open(join(stateDir(), name), constants.O_RDONLY | constants.O_NONBLOCK);
    try {
      const info = await file.stat();
      if (!info.isFile() || info.size > 1024 * 1024) return;
      const data = JSON.parse(await file.readFile('utf8'));
      if (data && typeof data === 'object' && !Array.isArray(data)) return data;
    } finally {
      await file.close();
    }
  } catch {
    // An absent or malformed installation marker is not an active installation.
  }
}

async function settings(group: 'interface' | 'background'): Promise<Map<string, string>> {
  const values = new Map<string, string>();
  try {
    const { stdout } = await run('/usr/bin/gsettings', ['list-recursively', 'org.gnome.desktop.' + group],
      { encoding: 'utf8', timeout: 750, maxBuffer: 64 * 1024 });
    for (const line of stdout.split('\n')) {
      // These settings are GVariant strings. Local filenames are URI-encoded.
      const parts = /^\S+ (color-scheme|accent-color|picture-uri(?:-dark)?) (['"])(.*)\2$/.exec(line);
      if (parts) values.set(parts[1], parts[3].replace(/\\([\\'"])/g, '$1'));
    }
  } catch {
    // Fall back to the remembered pair when the GNOME schema is unavailable.
  }
  return values;
}

function imageHeader(extension: string, bytes: Buffer): boolean {
  switch (extension) {
    case '.jpg':
    case '.jpeg':
      return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    case '.png':
      return bytes.toString('hex', 0, 8) === '89504e470d0a1a0a' && bytes.toString('latin1', 12, 16) === 'IHDR';
    case '.webp':
      return bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP'
        && ['VP8 ', 'VP8L', 'VP8X'].includes(bytes.toString('latin1', 12, 16));
    default:
      return false;
  }
}

async function image(uri: unknown): Promise<Pick<DesktopState, 'wallpaper' | 'revision'>> {
  if (typeof uri !== 'string' || !uri.startsWith('file:/')) return {};
  try {
    const url = new URL(uri);
    if (url.hostname || url.search || url.hash) return {};
    const wallpaper = fileURLToPath(url);
    const file = await open(wallpaper, constants.O_RDONLY | constants.O_NONBLOCK);
    try {
      const info = await file.stat({ bigint: true });
      if (!info.isFile() || info.size < 24n) return {};
      // Inspect only the signature. The renderer decodes the picture on revision changes.
      const head = Buffer.alloc(16);
      const { bytesRead } = await file.read(head, 0, head.length, 0);
      if (bytesRead !== head.length || !imageHeader(extname(wallpaper).toLowerCase(), head)) return {};
      return { wallpaper, revision: [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':') };
    } finally {
      await file.close();
    }
  } catch {
    return {};
  }
}

export async function readDesktop(): Promise<DesktopState> {
  const active = process.platform === 'linux' && await record('active.json');
  if (!active) return { active: false, mode: 'light', accent: 'blue' };
  const [ui, background, prefs] = await Promise.all([
    settings('interface'), settings('background'), record('v2.json'),
  ]);
  // Aurora's light/dark preference numbers are panel opacities, not its mode.
  const mode = ui.get('color-scheme') === 'prefer-dark' ? 'dark' : 'light';
  const color = ui.get('accent-color') ?? prefs?.accent;
  const accent = color === 'slate' ? 'grey' : typeof color === 'string' && accents.has(color) ? color : 'blue';
  const pair = active.pair as Record<string, unknown> | undefined;
  const uri = background.get(mode === 'dark' ? 'picture-uri-dark' : 'picture-uri') ?? pair?.[mode];
  return { active: true, mode, accent, ...await image(uri) };
}

// Atomic saves replace inodes. Watch their directory, or the nearest existing
// ancestor while waiting for the first installation to create that directory.
function watchFiles(folder: string, names: string[], changed: () => void): () => void {
  let watcher: FSWatcher | undefined;
  function attach(): void {
    watcher?.close();
    let dir = folder;
    let targets = names;
    for (;;) {
      try {
        const current = watch(dir, { persistent: false }, (event, name) => {
          if (current !== watcher) return;
          const moved = event === 'rename' && name === basename(dir);
          if (name && !moved && !targets.includes(name)) return;
          if (dir !== folder || moved || !name) attach();
          changed();
        });
        current.on('error', () => current.close());
        watcher = current;
        return;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || dir === dirname(dir)) return;
        targets = [basename(dir)];
        dir = dirname(dir);
      }
    }
  }
  attach();
  return () => {
    watcher?.close();
    watcher = undefined;
  };
}

export function watchDesktop(onChange: () => void) {
  let disposed = false;
  const config = xdg('XDG_CONFIG_HOME', '.config');
  const stopState = watchFiles(stateDir(), ['active.json', 'v2.json'], onChange);
  // GLib atomically commits the GNOME user database. Read effective settings
  // through GSettings after the event, without a resident monitor subprocess.
  const keyfile = process.env.GSETTINGS_BACKEND === 'keyfile';
  const folder = keyfile ? join(config, 'glib-2.0', 'settings') : join(config, 'dconf');
  const database = keyfile ? 'keyfile' : 'user';
  let last: string | undefined;
  let sequence = 0;
  const stopSettings = watchFiles(folder, [database], async () => {
    const request = ++sequence;
    try {
      const file = join(folder, database);
      const info = await stat(file, { bigint: true });
      // GLib also emits events when an unrelated preference is saved. Avoid
      // launching gsettings for duplicate events or unchanged keyfile values.
      const key = keyfile && info.isFile() && info.size < 1024n * 1024n
        ? (await readFile(file, 'utf8')).split('\n')
            .filter(line => /^(color-scheme|accent-color|picture-uri(-dark)?)=/.test(line)).join('\n')
        : [info.ino, info.size, info.mtimeNs].join(':');
      if (disposed || sequence !== request || key === last) return;
      last = key;
    } catch {
      last = undefined;
    }
    if (!disposed && request === sequence) onChange();
  });
  let current: string | undefined;
  let stopImage: (() => void) | undefined;
  return {
    watchWallpaper(file?: string) {
      if (disposed || file === current) return;
      stopImage?.();
      current = file;
      stopImage = file ? watchFiles(dirname(file), [basename(file)], onChange) : undefined;
    },
    dispose() {
      disposed = true;
      stopState();
      stopSettings();
      stopImage?.();
    },
  };
}
