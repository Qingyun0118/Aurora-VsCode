const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, unlinkSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { test } = require('node:test');
const { setTimeout: wait } = require('node:timers/promises');
const { pathToFileURL } = require('node:url');
const { readDesktop, watchDesktop } = require('../out/desktop.js');

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aZkAAAAASUVORK5CYII=', 'base64');
const webp = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64');
const uri = file => pathToFileURL(file).href;
const gnome = { skip: process.platform !== 'linux' || !existsSync('/usr/bin/gsettings') };

function isolated(t) {
  const home = mkdtempSync(join(tmpdir(), 'aurora-desktop-'));
  const previous = process.env;
  process.env = {
    ...previous, HOME: home, XDG_STATE_HOME: join(home, 'state'), XDG_CONFIG_HOME: join(home, 'config'),
    XDG_CACHE_HOME: join(home, 'cache'), XDG_RUNTIME_DIR: home, GSETTINGS_BACKEND: 'keyfile',
  };
  t.after(() => {
    process.env = previous;
    rmSync(home, { recursive: true, force: true });
  });
  const dir = join(process.env.XDG_STATE_HOME, 'aurora-desktop');
  const active = join(dir, 'active.json');
  function install() {
    mkdirSync(dir, { recursive: true });
    writeFileSync(active, JSON.stringify({ root: home, pair: { light: uri(join(home, 'saved.png')) } }));
    writeFileSync(join(dir, 'v2.json'), JSON.stringify({ accent: 'red', light: 15, dark: 30 }));
  }
  function set(key, value) {
    const schema = key.startsWith('picture') ? 'background' : 'interface';
    execFileSync('/usr/bin/gsettings', ['set', 'org.gnome.desktop.' + schema, key, JSON.stringify(value)]);
  }
  return { home, dir, active, install, set };
}

test('GNOME mode, wallpaper pair and eight accents follow live settings', gnome, async t => {
  const { home, active, install, set } = isolated(t);
  assert.equal((await readDesktop()).active, false);
  install();
  const light = join(home, "亮色 O'Brien #1%.PNG");
  const dark = join(home, '暗色.webp');
  writeFileSync(light, png);
  writeFileSync(dark, webp);
  set('picture-uri', uri(light));
  set('picture-uri-dark', uri(dark));
  set('color-scheme', 'default');
  set('accent-color', 'purple');
  const day = await readDesktop();
  assert.equal(day.active, true);
  assert.equal(day.mode, 'light');
  assert.equal(day.wallpaper, light);
  assert.equal(day.accent, 'purple');
  assert.ok(day.revision);
  assert.equal((await readDesktop()).revision, day.revision);
  set('color-scheme', 'prefer-dark');
  for (const color of ['blue', 'purple', 'pink', 'red', 'orange', 'yellow', 'green', 'slate']) {
    set('accent-color', color);
    const night = await readDesktop();
    assert.equal(night.mode, 'dark');
    assert.equal(night.wallpaper, dark);
    assert.equal(night.accent, color === 'slate' ? 'grey' : color);
  }
  unlinkSync(active);
  assert.equal((await readDesktop()).active, false);
});

test('unreadable, unsupported and remote pictures do not expose a path or revive a saved pair', gnome, async t => {
  const { home, active, install, set } = isolated(t);
  install();
  writeFileSync(join(home, 'saved.png'), png);
  const bad = join(home, 'bad.jpg');
  writeFileSync(bad, '<html>incorrect picture data</html>');
  for (const value of ['', 'https://example.invalid/f.jpg', 'file://server/f.jpg', 'file:///bad%zz.jpg',
    uri(home), uri(join(home, 'missing.png')), uri(bad)]) {
    set('picture-uri', value);
    const result = await readDesktop();
    assert.equal(result.active, true);
    assert.equal(result.wallpaper, undefined);
    assert.equal(result.revision, undefined);
  }
  writeFileSync(active, '{');
  assert.equal((await readDesktop()).active, false);
});

test('directory listeners survive first install, atomic replacements, mode changes and disposal', gnome, async t => {
  const { home, active, install, set } = isolated(t);
  let next;
  let calls = 0;
  const watcher = watchDesktop(() => { ++calls; next?.(); });
  t.after(() => watcher.dispose());
  async function changed(action) {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('missing event: ' + action)), 1500);
      next = () => { next = undefined; clearTimeout(timeout); resolve(); };
      action();
    });
  }
  await changed(install);
  const temp = join(home, 'tmp');
  const file = join(home, 'test.png');
  writeFileSync(file, png);
  await changed(() => set('picture-uri', uri(file)));
  const before = await readDesktop();
  watcher.watchWallpaper(before.wallpaper);
  writeFileSync(temp, png);
  await changed(() => renameSync(temp, file));
  assert.notEqual((await readDesktop()).revision, before.revision);
  await changed(() => set('color-scheme', 'prefer-dark'));
  assert.equal((await readDesktop()).mode, 'dark');
  writeFileSync(temp, '{}');
  await changed(() => renameSync(temp, active));
  await changed(() => unlinkSync(active));
  watcher.dispose();
  const atStop = calls;
  install();
  set('color-scheme', 'default');
  writeFileSync(file, png);
  await wait(45);
  assert.equal(calls, atStop);
});

test('successive GNOME wallpaper changes reach the listener in two full gallery cycles', gnome, async t => {
  const { home, install, set } = isolated(t);
  install();
  const files = Array.from({ length:10 }, (_, i) => join(home, i + '.png'));
  for (const file of files) writeFileSync(file, png);
  set('picture-uri', uri(files.at(-1)));
  let onChange;
  const watcher = watchDesktop(() => onChange?.());
  t.after(() => watcher.dispose());
  for (const file of [...files, ...files]) {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('missing GNOME change for ' + file)), 1000);
      onChange = () => {
        clearTimeout(timeout);
        onChange = undefined;
        resolve();
      };
      set('picture-uri', uri(file));
    });
    const state = await readDesktop();
    assert.equal(state.wallpaper, file);
    watcher.watchWallpaper(state.wallpaper);
  }
});
