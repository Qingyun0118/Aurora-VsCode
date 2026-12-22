'use strict';

const { mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { palette, overrides, ACCENTS, MAX_STRENGTH } = require('../out/palette.js');

// VSCE interprets a missing output directory as the name of the VSIX file.
for (const dir of ['themes', 'dist']) mkdirSync(join(__dirname, '..', dir), { recursive: true });

// Do the contrast search at build time. A desktop event needs only a table lookup.
const runtime = { accents: ACCENTS };
for (const mode of ['light', 'dark']) {
  const { colors, tokenColors, semanticTokenColors } = palette(mode);
  runtime[mode] = {
    paper: colors['editor.background'],
    levels: Array.from({ length: MAX_STRENGTH + 1 }, (_, level) => {
      const { sidebar, editor, terminal } = palette(mode, 'blue', level);
      return { sidebar, editor, terminal };
    }),
    colors: Object.fromEntries(Object.keys(ACCENTS).map(accent => [accent, overrides(mode, accent)]))
  };
  const theme = {
    $schema: 'vscode://schemas/color-theme',
    name: mode === 'light' ? 'Aurora Light' : 'Aurora Dark',
    type: mode,
    colors, tokenColors, semanticHighlighting: true, semanticTokenColors
  };
  writeFileSync(join(__dirname, '..', 'themes', `aurora-${mode}.json`), JSON.stringify(theme, null, 2) + '\n');
}
writeFileSync(join(__dirname, '..', 'out', 'runtime.json'), JSON.stringify(runtime));
