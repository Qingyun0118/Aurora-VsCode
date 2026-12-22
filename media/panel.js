(() => {
  'use strict';
  const api = acquireVsCodeApi();
  const el = id => document.getElementById(id);
  const command = command => api.postMessage({ type: 'command', command });
  const colors = {
    blue: '蓝色', purple: '紫色', pink: '粉色', red: '红色',
    orange: '橙色', yellow: '黄色', green: '绿色', grey: '灰色'
  };
  const image = el('image');
  const follow = el('follow');
  const units = { strength: '%', blur: ' px' };

  el('refresh').onclick = () => command('refresh');
  el('enable').onclick = () => command('enableWallpaper');
  el('remove').onclick = () => command('restoreWallpaper');
  el('restore').onclick = () => command('restore');
  follow.onclick = () => command(follow.getAttribute('aria-checked') === 'true' ? 'pause' : 'start');

  function showValue(key) {
    const value = el(key).value + units[key];
    el(key + 'Value').textContent = value;
    el(key).setAttribute('aria-valuetext', value);
  }

  for (const key of Object.keys(units)) {
    const input = el(key);
    input.oninput = () => showValue(key);
    // Keep dragging local. A completed adjustment makes a single settings write.
    input.onchange = () => api.postMessage({ type: 'setting', key, value: input.valueAsNumber });
  }

  function placeholder(message) {
    image.hidden = true;
    el('placeholder').hidden = false;
    el('empty').textContent = message;
  }

  image.onload = () => {
    image.hidden = false;
    el('placeholder').hidden = true;
  };
  image.onerror = () => placeholder('无法预览这张壁纸');

  function preview(state) {
    const src = state.active && state.image;
    const file = el('file');
    file.hidden = !src || !state.file;
    file.textContent = file.title = state.file || '';
    if (!src) {
      image.removeAttribute('src');
      placeholder(state.available ? '无法预览这张壁纸' : state.active ? '当前壁纸不可用' : '请先在 Aurora 中应用桌面主题');
    } else if (image.getAttribute('src') !== src) {
      placeholder('正在读取壁纸…');
      image.src = src;
    }
  }

  function desktop(state) {
    el('theme').hidden = !state.active;
    el('connection').hidden = state.active;
    el('connection').textContent = '未连接 Aurora';
    const dark = state.mode === 'dark';
    el('sun').toggleAttribute('hidden', dark);
    el('moon').toggleAttribute('hidden', !dark);
    el('mode').textContent = dark ? '深色' : '浅色';
    el('color').textContent = colors[state.accent] || '强调色';
    const hex = /^#[0-9a-f]{6}$/i.test(state.accentHex) ? state.accentHex : 'currentColor';
    el('swatch').setAttribute('fill', hex);
    el('accent').title = '桌面强调色 ' + hex;
    follow.disabled = !state.active && !state.follow;
    follow.setAttribute('aria-checked', String(state.follow));
    el('followNote').textContent = state.follow
      ? '深浅模式和强调色随桌面切换。'
      : '开启后同步深浅模式和强调色。';
    el('hint').textContent = state.hint || '';
    el('hint').hidden = !state.hint;
    el('restore').disabled = false;
    preview(state);
  }

  function wallpaper(state) {
    const installed = state.patch === 'installed';
    const enabled = installed && state.wallpaper;
    const blocked = state.patch === 'conflict' || state.patch === 'unsupported';
    const status = {
      installed: enabled ? (state.follow ? '已启用' : '已暂停') : '已安装',
      clean: '未启用', conflict: '存在冲突', unsupported: '暂不支持',
      permission: '需要授权', changed: '需要检查'
    };
    el('status').textContent = status[state.patch] || '';
    const enable = el('enable');
    enable.hidden = enabled || blocked;
    enable.disabled = !state.active || !state.available;
    enable.textContent = state.patch === 'changed' ? '重新启用壁纸…' : '启用壁纸…';
    el('remove').hidden = !installed && !state.wallpaper;
    let note = '';
    if (enabled && !state.follow) note = '开启“跟随桌面”即可恢复同步。';
    else if (blocked && !state.hint) note = '仍可单独使用桌面配色。';
    else if (!enabled && !blocked && state.active) {
      note = !state.available ? '请选择本地 JPEG、PNG 或 WebP 壁纸。'
        : installed ? '启用后将自动跟随桌面。' : '启用会安装壁纸补丁，并开启桌面同步。';
    }
    el('wallNote').textContent = note;
    el('wallNote').hidden = !note;

    for (const key of Object.keys(units)) {
      const input = el(key);
      input.disabled = !state.active || blocked;
      if (!input.matches(':active')) input.value = state[key];
      showValue(key);
    }
    const percent = n => Math.round(n * 10) / 10 + '%';
    const levels = '侧栏 ' + percent(state.sidebar) + ' · 编辑器 ' + percent(state.editor)
      + ' · 终端 ' + percent(state.terminal ?? 0);
    el('actual').textContent = enabled && state.follow && state.available
      ? '实际透出　' + levels : '编辑器与终端会按对比度保护自动控制透出比例。';
  }

  window.addEventListener('message', ({ data }) => {
    if (data?.type !== 'state') return;
    desktop(data);
    wallpaper(data);
  });
  api.postMessage({ type: 'ready' });
})();
