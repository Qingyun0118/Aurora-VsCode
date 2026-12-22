'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const { setImmediate: settle } = require('node:timers/promises');

const renderer = readFileSync(join(__dirname, '../media/renderer.js'), 'utf8');

function simulate() {
  let value = '#00000000', state, update;
  const classes = new Set(['qingyun-aurora-vscode-themes-aurora-light-json']);
  const transferred = [], closed = [], requests = [];
  const board = {
    classList: { contains: k => classes.has(k), add: k => classes.add(k), remove: k => classes.delete(k) },
    style: { setProperty(k,v) { this[k] = v; }, removeProperty(k) { delete this[k]; } },
    prepend(node) { node.isConnected = true; }
  };
  const canvas = {
    style: {}, setAttribute() {}, remove() { this.isConnected = false; },
    getContext(kind) {
      assert.equal(kind, 'bitmaprenderer');
      return { transferFromImageBitmap: frame => transferred.push(frame.name) };
    }
  };
  const document = {
    head: { append(node) { node.isConnected = true; } },
    body: {}, querySelector: () => board,
    createElement: tag => tag === 'canvas' ? canvas : { remove() { this.isConnected = false; } }
  };
  const context = {
    document, URL, AbortController,
    window: { vscode: { context: { configuration: () => ({ userDataDir:'/tmp/user' }) } } },
    getComputedStyle: () => ({ getPropertyValue: () => value }),
    MutationObserver: class {
      constructor(fn) { this.fn = fn; }
      observe(target) { if (target === board) update = this.fn; }
      disconnect() {}
    },
    async fetch(url, { signal }) {
      if (url.pathname.endsWith('/wallpaper.json')) return { ok:true, json:async () => state };
      const req = { signal, name:decodeURIComponent(url.pathname) };
      requests.push(req);
      return { ok:true, blob:async () => req };
    },
    createImageBitmap: req => new Promise(resolve => {
      req.complete = () => resolve({
        width:1920, height:1038, name:req.name, close() { closed.push(this.name); }
      });
    })
  };
  runInNewContext(renderer, context);
  return {
    classes, transferred, closed, requests, board, canvas,
    change(id, file, extra = {}) {
      value = id;
      state = { mode:'light', file, revision:'v1', sidebar:.12, editor:.08, terminal:.07, blur:0, ...extra };
      return update();
    }
  };
}

test('late bitmap decodes cannot replace the most recent wallpaper and all frames are released', async () => {
  const s = simulate();
  const a = s.change('#112233', '/old.jpg');
  await settle();
  const b = s.change('#113344', '/当前 #2.jpg');
  await settle();
  assert.equal(s.requests.length, 2);
  assert.equal(s.requests[0].signal.aborted, true);
  s.requests[1].complete();
  await b;
  s.requests[0].complete();
  await a;
  assert.deepEqual(s.transferred, ['/当前 #2.jpg']);
  assert.deepEqual(s.closed, ['/当前 #2.jpg','/old.jpg']);
  assert.equal(s.classes.has('aurora-wallpaper'), true);
});

test('blur and intensity changes reuse the frame, disabling removes it and ignores a pending decode', async () => {
  const s = simulate();
  const first = s.change('#112233', '/a.jpg');
  await settle();
  s.requests[0].complete();
  await first;
  await s.change('#334455', '/a.jpg', { blur:6, sidebar:.35, editor:.245, terminal:.21 });
  assert.equal(s.requests.length, 1);
  assert.equal(s.canvas.style.filter, 'blur(6px)');
  assert.equal(s.board.style['--aurora-side'], '65%');
  assert.equal(s.board.style['--aurora-code'], '75.5%');
  assert.equal(s.board.style['--aurora-term'], '79%');
  const pending = s.change('#445566', '/a.jpg', { revision:'v2' });
  await settle();
  assert.equal(s.requests.length, 2);
  await s.change('#00000000');
  s.requests[1].complete();
  await pending;
  assert.equal(s.canvas.isConnected, false);
  assert.equal(s.canvas.width, 0);
  assert.equal(s.classes.has('aurora-wallpaper'), false);
  assert.deepEqual(s.transferred, ['/a.jpg']);
  assert.deepEqual(s.closed, ['/a.jpg','/a.jpg']);
});

test('only local static images and the matching Aurora theme can activate a layer', async () => {
  const s = simulate();
  await s.change('#112233', 'https://example.invalid/wall.jpg');
  await s.change('#334455', '/tmp/wall.svg');
  await s.change('#445566', '/tmp/wall.jpg', { mode:'dark' });
  await s.change('#556677', '/tmp/wall.png', { editor:.9 });
  await s.change('#556688', '/tmp/wall.png', { terminal:.9 });
  await s.change('#556699', '/tmp/wall.png', { sidebar:.5 });
  s.classes.clear();
  await s.change('#667788', '/tmp/wall.webp');
  assert.equal(s.requests.length, 0);
  assert.equal(s.classes.has('aurora-wallpaper'), false);
});

test('floating-panels seam rules override inline part sizing and hide corner pseudo-elements', () => {
  assert.match(renderer, /\.floating-panels \.part:is\(\.activitybar,\.sidebar,\.auxiliarybar,\.panel,\.chat\)/);
  assert.match(renderer, /width:\s*100%\s*!important;\s*height:\s*100%\s*!important;/);
  assert.match(renderer, /\.floating-panels:not\(\.nopanel\) \.part\.panel/);
  assert.match(renderer, /\.part\.panel > \.content\s*\{[^}]*flex:\s*1 1 auto !important/);
  assert.match(renderer, /\.pane-composite-part::before/);
});
