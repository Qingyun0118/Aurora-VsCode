'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { existsSync } = require('node:fs');
const { resolve } = require('node:path');
const { ACCENTS, MAX_STRENGTH, palette, overrides } = require('../out/palette.js');

const modes = ['light', 'dark'];
const accents = Object.keys(ACCENTS);
const black = [0, 0, 0], white = [255, 255, 255];
const channels = hex => [...Buffer.from(hex.slice(1), 'hex')];
function composite(base, [r, g, b, alpha = 255], opacity = alpha / 255) {
  return [r, g, b].map((channel, i) => Math.round(base[i] * (1 - opacity) + channel * opacity));
}

// Compute WCAG ratios independently of the extension, with no rounding of
// pass/fail values. Test the final pixels, never the nominal opacity alone.
function luminance(rgb) {
  const [r, g, b] = rgb.map(x => x <= 10 ? x / 3294.6 : ((x + 14.025) / 269.025) ** 2.4);
  return .2126 * r + .7152 * g + .0722 * b;
}
function check(foreground, surface, minimum, context) {
  const bg = typeof surface === 'string' ? channels(surface) : surface;
  const x = luminance(composite(bg, channels(foreground))), y = luminance(bg);
  const ratio = (Math.max(x, y) + .05) / (Math.min(x, y) + .05);
  if (!(ratio >= minimum)) assert.fail(`${context}: ${foreground} on ${bg} = ${ratio} < ${minimum}`);
}
function allTokens(p) {
  return new Set([
    ...p.tokenColors.map(rule => rule.settings.foreground),
    ...Object.values(p.semanticTokenColors).map(token => typeof token === 'string' ? token : token.foreground)
  ]);
}

function verifyImage(p, pixel, context) {
  const c = p.colors;
  const chrome = composite(channels(c['sideBar.background']), pixel, p.sidebar);
  const editor = composite(channels(c['editor.background']), pixel, p.editor);
  const terminal = composite(channels(c['terminal.background']), pixel, p.terminal);
  for (const key of ['foreground', 'sideBar.foreground', 'sideBarSectionHeader.foreground',
    'titleBar.activeForeground', 'sideBarTitle.foreground', 'activityBar.foreground']) {
    check(c[key], chrome, 7, context + ' ' + key);
  }
  for (const key of ['descriptionForeground', 'textLink.foreground', 'activityBar.inactiveForeground',
    'titleBar.inactiveForeground', 'tab.inactiveForeground', 'list.highlightForeground',
    'list.warningForeground', 'list.errorForeground', ...Object.keys(c).filter(k => k.startsWith('gitDecoration.'))]) {
    check(c[key], chrome, 4.5, context + ' ' + key);
  }
  for (const key of ['focusBorder', 'activityBar.activeBorder', 'tab.activeBorderTop', 'icon.foreground']) {
    check(c[key], chrome, 3, context + ' ' + key);
  }
  check(c['editor.foreground'], editor, 7, context + ' editor');
  check(c['editorCursor.foreground'], editor, 3, context + ' cursor');
  for (const key of ['editorLineNumber.foreground', 'editorCodeLens.foreground', 'editorGhostText.foreground']) {
    check(c[key], editor, 4.5, context + ' ' + key);
  }
  for (const token of allTokens(p)) check(token, editor, 4.5, context + ' code');
  check(c['terminal.foreground'], terminal, 7, context + ' terminal');
  for (const key of Object.keys(c).filter(k => k.startsWith('terminal.ansi'))) {
    check(c[key], terminal, 4.5, context + ' ' + key);
  }
}

test('packaged standalone themes and minimal deltas match the runtime palette', () => {
  assert.equal(accents.length, 8);
  for (const mode of modes) {
    const base = require(`../themes/aurora-${mode}.json`);
    assert.equal(base.include, undefined);
    assert.equal(base.semanticHighlighting, true);
    assert.deepEqual(base.tokenColors, palette(mode).tokenColors);
    assert.deepEqual(base.semanticTokenColors, palette(mode).semanticTokenColors);
    assert.deepEqual(overrides(mode), {});
    const states = new Set();
    for (const accent of accents) {
      const p = palette(mode, accent);
      assert.equal(p.sidebar, .20);
      assert.equal(p.editor, .14);
      assert.equal(p.terminal, .12);
      const delta = overrides(mode, accent, MAX_STRENGTH);
      assert.deepEqual({ ...base.colors, ...delta }, p.colors);
      assert.deepEqual(palette(mode, ACCENTS[accent]).colors, p.colors);
      assert.ok(Object.keys(delta).every(key => delta[key] !== base.colors[key]));
      assert.ok(Object.values(p.colors).every(color => /^#[0-9a-f]{6}([0-9a-f]{2})?$/.test(color)));
      const c = p.colors;
      for (const key of ['activityBar.background', 'titleBar.activeBackground', 'editorGroupHeader.tabsBackground']) {
        assert.equal(c[key], c['sideBar.background']);
      }
      states.add([c['statusBar.background'], c['tab.activeBorderTop']].join());
    }
    assert.equal(states.size, 8);
    assert.deepEqual(palette(mode, 'constructor', NaN), palette(mode));
    assert.equal(palette(mode, 'yellow', -1).sidebar, 0);
    assert.equal(palette(mode, 'yellow', 500).sidebar, palette(mode, 'yellow', MAX_STRENGTH).sidebar);
  }
});

test('higher strength ceiling scales sidebar, editor and terminal smoothly', () => {
  const { style } = require('../out/runtime.js');
  const config = require('../package.json').contributes.configuration.properties['aurora.strength'];
  assert.equal(config.maximum, MAX_STRENGTH);
  for (const mode of modes) {
    assert.deepEqual(style(mode), style(mode, 'blue', config.default));
    const mid = style(mode, 'purple', 15);
    assert.equal(mid.sidebar, .15);
    assert.equal(mid.editor, .105);
    assert.equal(mid.terminal, .09);
    const high = style(mode, 'purple', MAX_STRENGTH);
    assert.ok(high.sidebar > .25);
    assert.ok(high.editor > .20);
    assert.ok(high.terminal >= .20);
    assert.equal(style(mode, 'purple', 0).editor, 0);
    assert.equal(style(mode, 'purple', 0).terminal, 0);
    for (const strength of [NaN, 100, -1]) {
      assert.deepEqual(style(mode, 'blue', strength), style(mode, 'blue',
        Number.isNaN(strength) ? config.default : strength > 0 ? config.maximum : 0));
    }
  }
});

test('all strengths, eight accents and both modes bound black, white and saturated highlights', () => {
  const highlights = [black, white, [255, 0, 255], [255, 255, 0], [0, 255, 255], [255, 250, 223], [10, 27, 69]];
  for (const mode of modes) for (const accent of accents) {
    let previous = 0, lastEditor = 0, lastTerminal = 0;
    for (let level = 0; level <= MAX_STRENGTH; level++) {
      const p = palette(mode, accent, level);
      assert.ok(p.sidebar >= previous && p.sidebar <= level / 100);
      assert.ok(p.editor >= lastEditor && p.editor <= .25 && p.editor <= p.sidebar);
      assert.ok(p.terminal >= lastTerminal && p.terminal <= .21 && p.terminal <= p.sidebar);
      lastEditor = p.editor;
      lastTerminal = p.terminal;
      previous = p.sidebar;
      for (const pixel of highlights) verifyImage(p, pixel, `${mode} ${accent} ${level}%`);
    }
    assert.ok(previous >= (mode === 'light' ? .34 : .25));
    const max = palette(mode, accent, MAX_STRENGTH);
    verifyImage({ ...max, sidebar:max.sidebar + 1 / 255, editor:max.editor + 1 / 255, terminal:max.terminal + 1 / 255 },
      mode === 'light' ? black : white, mode + ' compositor rounding margin');
  }
});

test('complex bright backgrounds with adjacent shadows and colored highlights', () => {
  // Simulate glints, alternating hard edges and a saturated gradient. Test
  // individual pixels so isolated highlights cannot disappear in an average.
  const pixels = Array.from({ length: 16 * 16 }, (_, i) => {
    const x = i % 16, y = Math.floor(i / 16);
    if ((x + y) % 2 === 0) return [4, y, x * 2];
    return (x * y) % 5 ? [255, 200 + y * 3, 17 * x] : white;
  });
  for (const mode of modes) for (const accent of accents) {
    const p = palette(mode, accent, MAX_STRENGTH);
    for (const pixel of pixels) verifyImage(p, pixel, mode + ' ' + accent);
  }
});

test('opaque panels, buttons, alerts, terminal, selection and code overlays remain readable', () => {
  for (const mode of modes) for (const accent of accents) {
    const p = palette(mode, accent, MAX_STRENGTH);
    const c = p.colors, context = mode + ' ' + accent;
    for (const prefix of ['button.', 'badge.', 'activityBarBadge.', 'input.', 'dropdown.', 'editorWidget.',
      'menu.', 'notifications.', 'quickInput.', 'editorHoverWidget.', 'editorSuggestWidget.', 'terminal.',
      'statusBar.', 'statusBarItem.remote', 'statusBarItem.error', 'statusBarItem.warning', 'statusBar.debugging',
      'tab.active', 'menu.selection', 'quickInputList.focus', 'list.activeSelection', 'editorSuggestWidget.selected']) {
      const key = name => prefix + (prefix.endsWith('.') ? name : name[0].toUpperCase() + name.slice(1));
      const bg = c[key('background')];
      assert.equal(bg.length, 7, prefix + ' must be opaque');
      check(c[key('foreground')], bg, 7, context + ' ' + prefix);
    }
    check(c['button.foreground'], c['button.hoverBackground'], 7, context + ' button hover');
    check(c['input.placeholderForeground'], c['input.background'], 4.5, context + ' placeholder');
    check(c['editorSuggestWidget.focusHighlightForeground'], c['editorSuggestWidget.selectedBackground'], 4.5, context);
    check(c.focusBorder, c['statusBar.background'], 3, context + ' status focus');
    const ansi = Object.keys(c).filter(k => k.startsWith('terminal.ansi'));
    assert.equal(ansi.length, 16);
    for (const key of ansi) check(c[key], c['terminal.background'], 4.5, context + ' ' + key);
    const canvas = composite(channels(c['editor.background']), mode === 'dark' ? white : black, p.editor);
    const tokens = allTokens(p);
    for (const layers of [
      ['editor.selectionBackground'], ['editor.inactiveSelectionBackground'], ['editor.lineHighlightBackground'],
      ['editor.findMatchBackground'], ['editor.findMatchHighlightBackground'], ['editor.selectionHighlightBackground'],
      ['editor.wordHighlightBackground'], ['editor.wordHighlightStrongBackground'],
      ['editor.lineHighlightBackground', 'editor.findMatchHighlightBackground'],
      ['editor.lineHighlightBackground', 'diffEditor.insertedLineBackground', 'diffEditor.insertedTextBackground'],
      ['editor.lineHighlightBackground', 'diffEditor.removedLineBackground', 'diffEditor.removedTextBackground']
    ]) {
      const bg = layers.reduce((under, key) => composite(under, channels(c[key])), canvas);
      check(c['editor.foreground'], bg, 7, context + ' ' + layers);
      for (const token of tokens) check(token, bg, 4.5, context + ' ' + layers);
    }
  }
});

const gallery = resolve(__dirname, '../../Aurora-Desktop/wallpapers');
test('the ten Aurora Desktop wallpapers with both modes and all accents', {
  skip: !existsSync(gallery) && 'Optional sibling Aurora-Desktop gallery is absent'
}, () => {
  // The per-channel extrema bound every pixel, not just a few resized samples.
  // Do not redistribute desktop artwork in the VSIX.
  const images = JSON.parse(execFileSync('python3', ['-B', '-c', `
from pathlib import Path
from PIL import Image
import json, sys
result = {}
for path in Path(sys.argv[1]).glob('*.jpg'):
    with Image.open(path) as image:
        result[path.name] = list(zip(*image.convert('RGB').getextrema()))
print(json.dumps(result))
`, gallery], { encoding: 'utf8' }));
  assert.equal(Object.keys(images).length, 10);
  for (const mode of modes) for (const accent of accents) for (const level of [12, 15, 20, 25, 30, 35]) {
    const p = palette(mode, accent, level);
    for (const [file, extremes] of Object.entries(images)) {
      for (const rgb of extremes) verifyImage(p, rgb, `${mode} ${accent} ${file} ${level}%`);
    }
  }
});
