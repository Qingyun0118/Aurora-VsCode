'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, readFile, rm, stat, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { createRequire } = require('node:module');
const { compileFunction } = require('node:vm');
const { signalKey } = require('../out/settings');

// Run the real extension against an isolated profile and the small part of
// VS Code's API used for synchronization. No desktop or editor installation.
async function start(t) {
  const dir = await mkdtemp(join(tmpdir(), 'aurora-profile-'));
  const prefs = join(dir, 'sync.json');
  await writeFile(prefs, JSON.stringify({ follow:true, wallpaper:true, journal:{} }));
  const desktop = { active:true, mode:'light', accent:'blue', wallpaper:'/initial.jpg', revision:'0' };
  const config = { colorTheme:'Original' }, writes = [], notices = [], errors = [], commands = {};
  const noop = () => ({ dispose() {} });
  let released = 0;
  const vscode = {
    ConfigurationTarget: { Global:1 }, StatusBarAlignment: { Right:2 },
    workspace: {
      getConfiguration: () => ({
        get: (key, fallback) => config[key] ?? fallback,
        inspect: key => ({globalValue:config[key]}),
        async update(key, value) { writes.push(key); config[key] = value; }
      }),
      onDidChangeConfiguration:noop
    },
    commands: { registerCommand(id, fn) { commands[id] = fn; return noop(); } },
    window: {
      registerWebviewViewProvider:noop, onDidChangeWindowState:noop,
      showErrorMessage: message => errors.push(message),
      createStatusBarItem(id) {
        assert.equal(id, 'wallpaper');
        return { show() {}, dispose() { released++; }, set color(value) { notices.push(value); } };
      }
    }
  };
  const mocks = {
    vscode,
    './desktop': {
      readDesktop: async () => ({...desktop}),
      watchDesktop: () => ({watchWallpaper() {}, dispose() {}})
    },
    './panel': { Panel:class { update() {} } },
    './patch': { Patch:class { async check() { return {status:'installed'}; } } }
  };
  const path = require.resolve('../out/extension');
  const load = createRequire(path);
  const entry = compileFunction(await readFile(path, 'utf8'), ['exports','require'], {filename:path});
  const extension = {};
  entry(extension, id => mocks[id] ?? load(id));
  const ctx = {subscriptions:[], globalStorageUri:{fsPath:dir}};
  t.after(async () => {
    ctx.subscriptions.forEach(s => s.dispose());
    await rm(dir,{recursive:true,force:true});
    assert.deepEqual(errors, []);
  });
  await extension.activate(ctx);
  return {
    desktop, config, writes, notices, prefs, command: id => commands['aurora.' + id](),
    get released() { return released; },
    imageFile: join(dir, 'wallpaper.json'),
    picture: async () => JSON.parse(await readFile(join(dir, 'wallpaper.json'), 'utf8'))
  };
}

test('40 wallpaper changes update the image without rewriting VS Code settings or the recovery journal', async t => {
  const s = await start(t);
  assert.equal(s.config.colorTheme, 'Aurora Light');
  const before = await stat(s.prefs, {bigint:true});
  const initial = structuredClone(s.config);
  s.writes.length = 0;
  for (let i = 1; i <= 40; i++) {
    s.desktop.wallpaper = '/picture-' + i + '.jpg';
    await s.command('start');
    assert.equal((await s.picture()).file, s.desktop.wallpaper);
  }
  assert.equal(new Set(s.notices).size, 41);
  assert.deepEqual(s.config, initial);
  assert.deepEqual(s.writes, []);
  assert.equal((await stat(s.prefs, {bigint:true})).ctimeNs, before.ctimeNs);
  await s.command('start');
  assert.equal(s.notices.length, 41);
  await s.command('refresh');
  assert.equal(s.notices.length, 42);
  s.desktop.revision = 'new-file-in-place';
  await s.command('start');
  assert.equal(s.notices.length, 43);
  assert.deepEqual(s.writes, []);
});

test('a second window sends its own notification even when the first window already saved the wallpaper', async t => {
  const s = await start(t);
  const next = { ...await s.picture(), file:'/from-peer.jpg' };
  await writeFile(s.imageFile, JSON.stringify(next));
  const before = await stat(s.imageFile, {bigint:true});
  s.desktop.wallpaper = next.file;
  s.writes.length = 0;
  await s.command('start');
  assert.equal(s.notices.length, 2);
  assert.deepEqual(s.writes, []);
  assert.equal((await stat(s.imageFile, {bigint:true})).ctimeNs, before.ctimeNs);
});

test('real theme changes still apply and disabling the wallpaper releases the notifier', async t => {
  const s = await start(t);
  s.writes.length = 0;
  s.desktop.accent = 'orange';
  await s.command('start');
  assert.deepEqual(s.writes, ['colorCustomizations']);
  s.desktop.mode = 'dark';
  await s.command('start');
  assert.equal(s.config.colorTheme, 'Aurora Dark');
  assert.ok(s.config.colorCustomizations['[Aurora Dark]'][signalKey]);
  s.config.strength = 0;
  await s.command('start');
  assert.equal(s.released, 1);
  assert.equal(s.config.colorCustomizations['[Aurora Dark]'][signalKey], undefined);
  await assert.rejects(s.picture(), {code:'ENOENT'});
  s.config.strength = 20;
  await s.command('start');
  assert.equal((await s.picture()).mode, 'dark');
  assert.equal(s.notices.length, 3);
});
