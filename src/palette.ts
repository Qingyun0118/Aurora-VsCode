// Keep the same names and order as Aurora Desktop's themes.py.
export const ACCENTS: Record<string, string> = {
  blue: '#0860f2', purple: '#9a57a3', pink: '#e55e9c', red: '#ed5f5d',
  orange: '#e9873a', yellow: '#f3ba4b', green: '#79b757', grey: '#8c8c8c'
};

type Mode = 'light' | 'dark';
type Colors = Record<string, string>;
const black = '#000000';
const white = '#ffffff';

function rgb(hex: string): number[] {
  return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
}

// The wallpaper is composited in sRGB. Linearize only after composing the
// actual 8-bit background, as required by the WCAG contrast calculation.
function mix(base: string, overlay: string, opacity: number): string {
  const upper = rgb(overlay);
  return '#' + rgb(base).map((v, i) =>
    Math.round(v + opacity * (upper[i] - v)).toString(16).padStart(2, '0')
  ).join('');
}

function luminance(color: string): number {
  const [r, g, b] = rgb(color).map(v => {
    const x = v / 255;
    return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4;
  });
  return .2126 * r + .7152 * g + .0722 * b;
}

function contrast(a: string, b: string): number {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + .05) / (Math.min(x, y) + .05);
}

// Move along the original hue towards the appropriate pole. Check rounded
// hex values rather than relying on an approximate brightness threshold.
function tone(seed: string, pole: string, surface: string, minimum: number): string {
  for (let i = 0; i < 100; i++) {
    const color = mix(seed, pole, i / 100);
    if (contrast(color, surface) >= minimum) return color;
  }
  return pole;
}

function syntax(dark: boolean, ink: string, muted: string, limit: string) {
  // One set of scopes for both TextMate and language servers. These colors
  // stay stable when the desktop accent changes, including inside selections.
  const color = (light: string, night: string) =>
    tone(dark ? night : light, dark ? white : black, limit, 4.6);
  const violet = color('#6736a5', '#d9b4ff');
  const ocean = color('#0845a6', '#9bcbff');
  const teal = color('#00645e', '#76e6d0');
  const moss = color('#276525', '#b7e891');
  const berry = color('#aa2059', '#ffaed0');
  const amber = color('#8c4602', '#ffcc8c');
  const ruby = color('#ac243c', '#ffabb6');
  const sky = color('#175574', '#a2ddfa');
  const rule = (scope: string[], foreground: string, fontStyle = '') =>
    ({ scope, settings: { foreground, fontStyle } });
  const tokenColors = [
    rule(['meta.embedded', 'variable', 'meta.template.expression'], ink),
    rule(['comment', 'punctuation.definition.comment'], muted, 'italic'),
    rule(['keyword', 'storage', 'meta.preprocessor', 'entity.name.tag'], violet),
    rule(['keyword.operator', 'punctuation', 'meta.brace'], muted),
    rule(['keyword.operator.logical', 'keyword.operator.new', 'keyword.operator.wordlike'], violet),
    rule(['entity.name.function', 'support.function', 'variable.function'], ocean),
    rule(['entity.name.type', 'entity.name.class', 'entity.name.namespace', 'support.class',
      'support.type', 'storage.type', 'entity.other.inherited-class'], teal),
    rule(['string', 'markup.inserted', 'markup.inline.raw'], moss),
    rule(['constant.numeric', 'constant.language', 'variable.other.constant',
      'variable.other.enummember', 'constant.character', 'keyword.other.unit'], berry),
    rule(['string.regexp', 'constant.regexp', 'constant.character.escape',
      'punctuation.section.embedded', 'markup.changed'], amber),
    rule(['variable.parameter', 'variable.other.property', 'meta.object-literal.key',
      'entity.other.attribute-name', 'support.type.property-name'], sky),
    rule(['invalid', 'markup.deleted'], ruby),
    rule(['markup.heading', 'entity.name.section'], ocean, 'bold'),
    rule(['markup.underline.link'], ocean, 'underline'),
    rule(['markup.bold', 'strong'], ink, 'bold'),
    rule(['markup.italic', 'emphasis'], ink, 'italic'),
    rule(['markup.strikethrough'], muted, 'strikethrough')
  ];
  const semanticTokenColors = {
    variable: ink, parameter: sky, property: sky, 'variable.readonly': berry,
    class: teal, enum: teal, interface: teal, type: teal, namespace: teal, typeParameter: teal,
    function: ocean, method: ocean, macro: ocean, decorator: violet,
    keyword: violet, operator: muted, number: berry, enumMember: berry,
    string: moss, regexp: amber, comment: { foreground: muted, italic: true },
    newOperator: violet, stringLiteral: moss, numberLiteral: berry
  };
  return { tokenColors, semanticTokenColors, violet, ocean, teal, moss, berry, amber, ruby, sky };
}

export const MAX_STRENGTH = 35;

export function palette(mode: Mode, accent = 'blue', strength = 20) {
  const dark = mode === 'dark';
  const pair = (light: string, night: string) => dark ? night : light;
  const pole = pair(black, white);
  const ink = pair('#0d1424', '#fafbff');
  const shell = pair('#f6f9fe', '#141925');
  const paper = pair('#ffffff', '#10141e');
  const sheet = pair(white, '#1e2536');
  const rim = pair('#cad4e3', '#3b465c');
  const hover = pair('#e7effa', '#283145');
  const selected = pair('#d7e6fb', '#2f3d56');
  // Reserve contrast for selection, line highlights, gutter and diff marks.
  // The luminance limit bounds every surface that can contain colored text.
  const limit = pair('#9ba0aa', '#59606e');
  const muted = tone(pair('#485570', '#bdc9df'), pole, limit, 4.6);
  const code = syntax(dark, ink, muted, limit);
  const { ocean, teal, moss, amber, ruby, violet, berry, sky } = code;
  const ansi = (light: string, night: string) => tone(pair(light, night), pole, limit, 4.6);
  const seed = Object.hasOwn(ACCENTS, accent) ? ACCENTS[accent]
    : Object.values(ACCENTS).includes(accent.toLowerCase()) ? accent.toLowerCase() : ACCENTS.blue;
  const link = tone(seed, pole, limit, 4.6);
  const focus = tone(seed, pole, limit, 3.15);
  const onButton = pair(white, '#101522');
  const button = tone(seed, pole, onButton, 7.1);
  const status = mix(shell, seed, dark ? .16 : .13);
  const onStatus = tone(ink, pole, status, 7.1);
  const selection = mix(selected, seed, .08);

  const lineHighlight = pair('#375a9f0c', '#b0c8ff0c');
  const findMatch = pair('#ffe4ad', '#543e1b');
  const findMatchHighlight = pair('#ffbd4230', '#c9922c1f');
  const diffInsertedLine = pair('#2fa67610', '#248f6410');
  const diffRemovedLine = pair('#f4597510', '#d9486510');
  const diffInsertedText = pair('#2fa67622', '#248f6420');
  const diffRemovedText = pair('#f4597522', '#d9486520');
  const applyLayer = (under: string, over: string) =>
    over.length === 9 ? mix(under, over.slice(0, 7), parseInt(over.slice(7, 9), 16) / 255) : over;
  const syntaxSwatches = [muted, violet, ocean, teal, moss, berry, amber, ruby, sky];
  const editorOverlays = [
    [lineHighlight],
    [lineHighlight, findMatchHighlight],
    [lineHighlight, diffInsertedLine, diffInsertedText],
    [lineHighlight, diffRemovedLine, diffRemovedText]
  ];
  const overlaysReadable = (surface: string) => editorOverlays.every(layers => {
    const bg = layers.reduce(applyLayer, surface);
    return contrast(ink, bg) >= 7.05 && syntaxSwatches.every(swatch => contrast(swatch, bg) >= 4.55);
  });

  // sRGB compositing and luminance are monotone in every channel. Pure
  // black (light mode) or pure white (dark mode) therefore bounds *every*
  // wallpaper pixel, including highlights after blur or resizing. Keep a
  // margin for 8-bit alpha rounding in Chromium.
  const requested = Number.isFinite(strength) ? Math.min(MAX_STRENGTH, Math.max(0, strength)) : 20;
  const bound = (surface: string, target: number, extra?: (bg: string) => boolean) => {
    let level = target;
    while (level > 0) {
      const worst = mix(surface, pole, level + 1 / 255);
      if (contrast(worst, pole) >= contrast(limit, pole) && contrast(ink, worst) >= 7.05 && (!extra || extra(worst))) {
        break;
      }
      level = Math.max(0, level - .001);
    }
    return Math.floor(level * 1000 + 1e-8) / 1000;
  };
  const sidebar = bound(shell, requested / 100);
  const editor = bound(paper, Math.min(.25, requested * .7 / 100), overlaysReadable);
  const terminal = bound(paper, Math.min(.21, requested * .6 / 100));

  const colors: Colors = {
    foreground: ink, descriptionForeground: muted, disabledForeground: muted,
    errorForeground: ruby, focusBorder: focus, 'icon.foreground': ink,
    'selection.background': selection, 'progressBar.background': focus,
    'textLink.foreground': link, 'textLink.activeForeground': link,
    'textBlockQuote.background': hover, 'textBlockQuote.border': muted,
    'textCodeBlock.background': hover, 'textPreformat.background': hover,
    'textPreformat.foreground': violet, 'textSeparator.foreground': rim,
    'widget.shadow': pair('#263e6526', '#00000055'), 'widget.border': rim,
    'button.background': button, 'button.foreground': onButton,
    'button.hoverBackground': mix(button, pole, .13),
    'button.secondaryBackground': hover, 'button.secondaryForeground': ink,
    'button.secondaryHoverBackground': selected,
    'badge.background': button, 'badge.foreground': onButton,
    'input.background': paper, 'input.foreground': ink, 'input.border': rim,
    'input.placeholderForeground': muted, 'inputOption.activeBorder': focus,
    'inputOption.activeBackground': selected, 'inputOption.activeForeground': ink,
    'inputValidation.errorBackground': sheet, 'inputValidation.errorBorder': ruby,
    'inputValidation.warningBackground': sheet, 'inputValidation.warningBorder': amber,
    'inputValidation.infoBackground': sheet, 'inputValidation.infoBorder': ocean,
    'checkbox.background': paper, 'checkbox.foreground': ink, 'checkbox.border': muted,
    'dropdown.background': paper, 'dropdown.foreground': ink,
    'dropdown.border': rim, 'dropdown.listBackground': sheet,
    'keybindingLabel.foreground': ink, 'keybindingLabel.background': hover,
    'keybindingLabel.border': rim, 'keybindingLabel.bottomBorder': rim,

    // All wallpaper surfaces start opaque. Only the optional renderer places
    // the image between these fills and the foreground.
    'titleBar.activeBackground': shell, 'titleBar.activeForeground': ink,
    'titleBar.inactiveBackground': shell, 'titleBar.inactiveForeground': muted,
    'titleBar.border': rim, 'commandCenter.foreground': ink,
    'commandCenter.inactiveForeground': muted, 'commandCenter.background': sheet,
    'commandCenter.activeBackground': hover, 'commandCenter.activeForeground': ink,
    'commandCenter.border': rim, 'commandCenter.activeBorder': focus,
    'activityBar.background': shell, 'activityBar.border': rim,
    'activityBar.foreground': ink, 'activityBar.inactiveForeground': muted,
    'activityBar.activeBorder': focus, 'activityBar.activeFocusBorder': focus,
    'activityBarTop.activeBorder': focus, 'activityBarTop.foreground': ink,
    'activityBarTop.inactiveForeground': muted, 'activityBar.activeBackground': selected,
    'activityBarBadge.background': button, 'activityBarBadge.foreground': onButton,
    'sideBar.background': shell, 'sideBar.foreground': ink, 'sideBar.border': rim,
    'sideBarTitle.foreground': ink, 'sideBarSectionHeader.foreground': ink,
    'sideBarSectionHeader.background': '#00000000', 'sideBarSectionHeader.border': rim,
    'sideBarStickyScroll.background': shell, 'tree.indentGuidesStroke': rim,
    'list.activeSelectionBackground': selection, 'list.activeSelectionForeground': ink,
    'list.activeSelectionIconForeground': ink, 'list.inactiveSelectionBackground': hover,
    'list.inactiveSelectionForeground': ink, 'list.inactiveSelectionIconForeground': ink,
    'list.hoverBackground': hover, 'list.hoverForeground': ink,
    'list.focusBackground': selected, 'list.focusForeground': ink, 'list.focusOutline': focus,
    'list.highlightForeground': link, 'list.focusHighlightForeground': link,
    'list.errorForeground': ruby, 'list.warningForeground': amber,
    'list.deemphasizedForeground': muted, 'list.invalidItemForeground': ruby,
    'gitDecoration.addedResourceForeground': moss, 'gitDecoration.untrackedResourceForeground': teal,
    'gitDecoration.modifiedResourceForeground': amber, 'gitDecoration.renamedResourceForeground': sky,
    'gitDecoration.deletedResourceForeground': ruby, 'gitDecoration.conflictingResourceForeground': berry,
    'gitDecoration.stageModifiedResourceForeground': amber, 'gitDecoration.stageDeletedResourceForeground': ruby,
    'gitDecoration.ignoredResourceForeground': muted, 'gitDecoration.submoduleResourceForeground': violet,

    'editorGroup.border': rim, 'editorGroup.emptyBackground': paper,
    'editorGroupHeader.tabsBackground': shell, 'editorGroupHeader.tabsBorder': rim,
    'editorGroupHeader.noTabsBackground': shell, 'editorGroupHeader.connectedTabsBackground': shell,
    'tab.activeBackground': paper, 'tab.activeForeground': ink, 'tab.activeBorderTop': focus,
    'tab.inactiveBackground': '#00000000', 'tab.inactiveForeground': muted, 'tab.border': rim,
    'tab.hoverBackground': hover, 'tab.hoverForeground': ink,
    'tab.unfocusedActiveBackground': paper, 'tab.unfocusedActiveForeground': ink,
    'tab.unfocusedInactiveBackground': '#00000000', 'tab.unfocusedInactiveForeground': muted,
    'tab.selectedBackground': selected, 'tab.selectedForeground': ink,
    'breadcrumb.background': paper, 'breadcrumb.foreground': muted,
    'breadcrumb.focusForeground': ink, 'breadcrumb.activeSelectionForeground': ink,
    'editor.background': paper, 'editor.foreground': ink, 'editorCursor.foreground': link,
    'editorCursor.background': paper, 'editorLineNumber.foreground': muted,
    'editorLineNumber.activeForeground': ink, 'editorCodeLens.foreground': muted,
    'editorGutter.background': paper, 'editorGutter.addedBackground': moss,
    'editorGutter.modifiedBackground': ocean, 'editorGutter.deletedBackground': ruby,
    'editorStickyScroll.background': paper, 'editorStickyScrollHover.background': hover,
    'editor.lineHighlightBackground': lineHighlight,
    'editor.selectionBackground': selection, 'editor.inactiveSelectionBackground': hover,
    'editor.selectionHighlightBackground': pair('#3b66ab18', '#b0c8ff16'),
    'editor.wordHighlightBackground': pair('#368c8119', '#7adac41b'),
    'editor.wordHighlightStrongBackground': pair('#7253a71b', '#c094ff1b'),
    'editor.findMatchBackground': findMatch,
    'editor.findMatchForeground': ink, 'editor.findMatchBorder': amber,
    'editor.findMatchHighlightBackground': findMatchHighlight, 'editor.findMatchHighlightBorder': amber,
    'editorIndentGuide.background1': rim, 'editorIndentGuide.activeBackground1': muted,
    'editorWhitespace.foreground': pair('#7a889f', '#7d8ba6'),
    'editorInlayHint.foreground': muted, 'editorInlayHint.background': hover,
    'editorGhostText.foreground': muted, 'editorBracketMatch.background': selected,
    'editorBracketMatch.border': muted, 'editorBracketHighlight.foreground1': amber,
    'editorBracketHighlight.foreground2': violet, 'editorBracketHighlight.foreground3': teal,
    'editorError.foreground': ruby, 'editorWarning.foreground': amber,
    'editorInfo.foreground': ocean, 'editorHint.foreground': muted,
    'diffEditor.insertedLineBackground': diffInsertedLine, 'diffEditor.removedLineBackground': diffRemovedLine,
    'diffEditor.insertedTextBackground': diffInsertedText, 'diffEditor.removedTextBackground': diffRemovedText,
    'minimap.background': paper, 'scrollbar.shadow': '#00000000',

    'menu.background': sheet, 'menu.foreground': ink, 'menu.border': rim,
    'menu.selectionBackground': selected, 'menu.selectionForeground': ink, 'menu.separatorBackground': rim,
    'menubar.selectionBackground': hover, 'menubar.selectionForeground': ink,
    'quickInput.background': sheet, 'quickInput.foreground': ink, 'quickInputTitle.background': hover,
    'quickInputList.focusBackground': selected, 'quickInputList.focusForeground': ink,
    'pickerGroup.foreground': muted, 'pickerGroup.border': rim,
    'editorWidget.background': sheet, 'editorWidget.foreground': ink, 'editorWidget.border': rim,
    'editorSuggestWidget.background': sheet, 'editorSuggestWidget.foreground': ink,
    'editorSuggestWidget.selectedBackground': selected, 'editorSuggestWidget.selectedForeground': ink,
    'editorSuggestWidget.border': rim, 'editorSuggestWidget.highlightForeground': link,
    'editorSuggestWidget.focusHighlightForeground': link,
    'editorHoverWidget.background': sheet, 'editorHoverWidget.foreground': ink,
    'editorHoverWidget.statusBarBackground': hover, 'editorHoverWidget.border': rim,
    'peekViewEditor.background': paper, 'peekViewResult.background': sheet,
    'peekViewResult.fileForeground': ink, 'peekViewResult.lineForeground': muted,
    'peekViewTitle.background': hover, 'peekViewTitleLabel.foreground': ink,
    'peekViewTitleDescription.foreground': muted,
    'notifications.background': sheet, 'notifications.foreground': ink, 'notifications.border': rim,
    'notificationCenterHeader.background': hover, 'notificationCenterHeader.foreground': ink,
    'settings.headerForeground': ink, 'settings.modifiedItemIndicator': ocean,
    'settings.rowHoverBackground': hover, 'settings.focusedRowBackground': selected,
    'debugToolBar.background': sheet, 'panel.background': shell, 'panel.border': rim,
    'panelTitle.activeBorder': focus, 'panelTitle.activeForeground': ink,
    'panelTitle.inactiveForeground': muted, 'panelInput.border': rim,
    'terminal.background': paper, 'terminal.foreground': ink,
    'terminalCursor.foreground': ink, 'terminalCursor.background': paper,
    'terminal.selectionBackground': selected, 'terminal.selectionForeground': ink,
    'terminal.inactiveSelectionBackground': hover,
    'terminal.ansiBlack': ansi('#151a28', '#a1aec5'), 'terminal.ansiBrightBlack': muted,
    'terminal.ansiRed': ruby, 'terminal.ansiBrightRed': ansi('#c51938', '#ff8398'),
    'terminal.ansiGreen': moss, 'terminal.ansiBrightGreen': ansi('#06713e', '#80e7b6'),
    'terminal.ansiYellow': amber, 'terminal.ansiBrightYellow': ansi('#926201', '#ffe18a'),
    'terminal.ansiBlue': ocean, 'terminal.ansiBrightBlue': ansi('#1863ce', '#83b8ff'),
    'terminal.ansiMagenta': violet, 'terminal.ansiBrightMagenta': berry,
    'terminal.ansiCyan': teal, 'terminal.ansiBrightCyan': sky,
    'terminal.ansiWhite': ansi('#414d63', '#e1e9f8'), 'terminal.ansiBrightWhite': ink,
    'statusBar.background': status, 'statusBar.foreground': onStatus,
    'statusBar.noFolderBackground': status, 'statusBar.noFolderForeground': onStatus,
    'statusBar.border': rim, 'statusBar.debuggingBackground': pair('#ffe1bb', '#533a28'),
    'statusBar.debuggingForeground': ink, 'statusBarItem.hoverBackground': hover,
    'statusBarItem.hoverForeground': ink, 'statusBarItem.activeBackground': selected,
    'statusBarItem.prominentBackground': selected, 'statusBarItem.prominentForeground': ink,
    'statusBarItem.remoteBackground': button, 'statusBarItem.remoteForeground': onButton,
    'statusBarItem.errorBackground': pair('#931433', '#761735'), 'statusBarItem.errorForeground': white,
    'statusBarItem.warningBackground': pair('#794500', '#6f4212'), 'statusBarItem.warningForeground': white
  };
  return { colors, sidebar, editor, terminal, tokenColors: code.tokenColors, semanticTokenColors: code.semanticTokenColors };
}

// Keep user settings small. Everything except the actual color delta is
// provided by the packaged themes, even with the extension host stopped.
export function overrides(mode: Mode, accent = 'blue', strength = 20): Colors {
  const base = palette(mode).colors;
  const next = palette(mode, accent, strength).colors;
  return Object.fromEntries(Object.entries(next).filter(([key, value]) => base[key] !== value));
}
