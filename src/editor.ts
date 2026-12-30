// The CodeMirror setup shared by every pane.
import { acceptCompletion, autocompletion, closeBrackets, closeBracketsKeymap, completeAnyWord, completionKeymap } from '@codemirror/autocomplete'
import { defaultKeymap, indentLess, indentMore } from '@codemirror/commands'
import { bracketMatching, codeFolding, foldGutter, foldKeymap, indentOnInput, indentUnit, syntaxHighlighting } from '@codemirror/language'
import { highlightSelectionMatches } from '@codemirror/search'
import { Compartment, EditorSelection, EditorState } from '@codemirror/state'
import type { Extension } from '@codemirror/state'
import { EditorView, crosshairCursor, drawSelection, dropCursor, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, keymap, lineNumbers, rectangularSelection, scrollPastEnd, tooltips } from '@codemirror/view'
import type { Command } from '@codemirror/view'
import type { Indent } from './files'
import type { Lang } from './languages'
import { closeFind, findPanel } from './find'
import { settings } from './settings'
import { highlight } from './theme'

export const langSlot = new Compartment()
export const indentSlot = new Compartment()
export const prefSlot = new Compartment()

/** Tab indents selected lines; with just a cursor it goes to the next tab stop. */
const tab: Command = (view) => {
  const { state } = view
  if (state.readOnly) return false
  if (state.selection.ranges.some((r) => !r.empty)) return indentMore(view)
  const unit = state.facet(indentUnit)
  view.dispatch(
    state.changeByRange((r) => {
      const line = state.doc.lineAt(r.from)
      const col = r.from - line.from
      const insert = unit === '\t' ? unit : ' '.repeat(unit.length - (col % unit.length))
      return { changes: { from: r.from, insert }, range: EditorSelection.cursor(r.from + insert.length) }
    }),
    { scrollIntoView: true, userEvent: 'input' },
  )
  return true
}

const base: Extension = [
  lineNumbers(),
  highlightActiveLineGutter(),
  highlightSpecialChars(),
  codeFolding({ placeholderText: '…' }),
  foldGutter({
    markerDOM: (open) => {
      const el = document.createElement('span')
      el.className = open ? 'fold' : 'fold folded'
      return el
    },
  }),
  drawSelection(),
  dropCursor(),
  EditorState.allowMultipleSelections.of(true),
  indentOnInput(),
  syntaxHighlighting(highlight),
  bracketMatching(),
  closeBrackets(),
  rectangularSelection(),
  crosshairCursor(),
  highlightActiveLine(),
  highlightSelectionMatches({ minSelectionLength: 2 }),
  scrollPastEnd(),
  findPanel,
  tooltips({ parent: document.body }), // panes clip what they contain
  EditorView.contentAttributes.of({ 'aria-label': 'Editor' }),
  keymap.of([
    { key: 'Tab', run: (v) => acceptCompletion(v) || tab(v), shift: indentLess },
    ...closeBracketsKeymap,
    ...completionKeymap,
    { key: 'Escape', run: (v) => v.state.selection.ranges.length === 1 && closeFind(v) },
    // The app's own shortcuts (commands.ts) run first; these are the plain editing keys.
    ...defaultKeymap,
    ...foldKeymap,
  ]),
]

export const langExt = (lang: Lang, support: Extension): Extension =>
  lang.prose ? support : [support, autocompletion({ icons: false }), EditorState.languageData.of(() => [{ autocomplete: completeAnyWord }])]

export const indentExt = (i: Indent): Extension => [indentUnit.of(i.tabs ? '\t' : ' '.repeat(i.size)), EditorState.tabSize.of(i.size)]

/** Set once minimap.ts has loaded. */
let minimap: Extension = []
export const setMinimap = (ext: Extension) => void (minimap = ext)
export const prefExt = (): Extension => [settings.wrap ? EditorView.lineWrapping : [], settings.minimap ? minimap : []]

export const extensions = (lang: Extension, indent: Indent): Extension => [
  prefSlot.of(prefExt()),
  langSlot.of(lang),
  indentSlot.of(indentExt(indent)),
  base,
]
