'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, rm, readdir } = require('node:fs/promises');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { Store } = require('../out/storage');
const { mergeColors, nextTheme, signalKey } = require('../out/settings');
const { overrides } = require('../out/palette');

test('first backup survives toggles, and subsequent manual changes survive restore', () => {
  const original = { focusBorder:'#997766', '[Aurora Light]':{ 'focusBorder':'#835566' },
    '[Custom]':{ 'titleBar.activeBackground':'#333333' } };
  const journal = {};
  let theme = nextTheme('Before', journal, 'light');
  let colors = mergeColors(original,journal,'light',{...overrides('light','purple'), [signalKey]:'#332211'});
  assert.equal(colors['[Aurora Light]'].focusBorder,'#835566');
  assert.equal(colors.focusBorder,'#997766');
  assert.equal(theme,'Aurora Light');
  colors['[Aurora Light]']['button.background'] = '#010203';
  theme = nextTheme(theme,journal,'dark');
  colors = mergeColors(colors,journal,'dark',overrides('dark','green'));
  assert.equal(colors['[Aurora Light]'][signalKey],undefined);
  assert.equal(colors['[Aurora Light]']['button.background'],'#010203');
  colors = mergeColors(colors,journal);
  assert.deepEqual(colors, {...original,'[Aurora Light]':{...original['[Aurora Light]'],'button.background':'#010203'}});
  assert.equal(nextTheme(theme,journal),'Before');
  assert.deepEqual(journal,{});
});

test('retain manual theme on pause, re-enable, restore or when no original override existed', () => {
  const journal = {};
  nextTheme('A',journal,'light');
  assert.equal(nextTheme('B',journal),'B');
  nextTheme('A',journal,'light');
  const theme = nextTheme('B',journal,'dark');
  assert.equal(nextTheme(theme,journal),'B');
  assert.equal(nextTheme(nextTheme(undefined,journal,'light'),journal),undefined);
  const empty = {'[Aurora Light]':{}};
  assert.deepEqual(mergeColors(mergeColors(empty,journal,'light',overrides('light','purple')),journal),empty);
});

test('simultaneous window updates share a lock, reuse state and release after failure',async t=>{
  const folder=await mkdtemp(join(tmpdir(),'aurora-sync-'));
  t.after(()=>rm(folder,{recursive:true,force:true}));
  const a = new Store(folder), b = new Store(folder);
  await Promise.all([a.change(async s=>{s.follow=true;await new Promise(r=>setTimeout(r,90));}),
    b.change(async s=>{s.wallpaper=true;})]);
  assert.deepEqual(await a.load(),{follow:true,wallpaper:true,journal:{}});
  await assert.rejects(b.change(async s=>{s.wallpaper=false;throw Error('failed');}));
  assert.equal((await a.load()).wallpaper,true);
  assert.deepEqual(await readdir(folder),['sync.json']);
});

test('runtime lookup matches the contrast calculation at every slider position', () => {
  const { style, ACCENTS, MAX_STRENGTH } = require('../out/runtime.js');
  const { palette } = require('../out/palette.js');
  for (const mode of ['dark','light']) for (const key of Object.keys(ACCENTS)) {
    for (let strength=0;strength<=MAX_STRENGTH;strength++) {
      const {sidebar,editor,terminal,colors}=palette(mode,key,strength);
      assert.deepEqual(style(mode,key,strength),{sidebar,editor,terminal,paper:colors['editor.background'],colors:overrides(mode,key,strength)});
    }
  }
});
