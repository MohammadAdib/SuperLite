// What gets which color. The colors themselves are CSS variables (--c-keyword and so on in style.css),
// so switching themes is one class on <html> and never touches the editors.
import { HighlightStyle } from '@codemirror/language'
import { tagHighlighter, tags as t } from '@lezer/highlight'
import type { Tag } from '@lezer/highlight'

const TOKENS: [name: string, tags: Tag[], style?: Record<string, string>][] = [
  ['comment', [t.comment, t.lineComment, t.blockComment, t.docComment], { fontStyle: 'italic' }],
  ['meta', [t.meta, t.processingInstruction, t.documentMeta, t.annotation, t.modifier]],
  ['keyword', [t.keyword, t.operatorKeyword, t.controlKeyword, t.definitionKeyword, t.moduleKeyword, t.self]],
  ['string', [t.string, t.special(t.string), t.character, t.docString, t.attributeValue]],
  ['escape', [t.escape, t.regexp, t.special(t.brace)]],
  ['number', [t.number, t.integer, t.float, t.bool, t.null, t.atom, t.unit, t.color, t.constant(t.variableName), t.standard(t.name)]],
  ['func', [t.function(t.variableName), t.function(t.propertyName), t.function(t.definition(t.variableName)), t.function(t.definition(t.propertyName)), t.macroName]],
  ['type', [t.typeName, t.className, t.namespace, t.definition(t.typeName), t.standard(t.typeName), t.definition(t.className)]],
  ['prop', [t.propertyName, t.definition(t.propertyName), t.special(t.variableName), t.labelName]],
  ['var', [t.variableName, t.definition(t.variableName), t.local(t.variableName), t.name]],
  ['tag', [t.tagName, t.standard(t.tagName)]],
  ['attr', [t.attributeName]],
  ['op', [t.operator, t.compareOperator, t.logicOperator, t.arithmeticOperator, t.bitwiseOperator, t.updateOperator, t.definitionOperator, t.typeOperator, t.controlOperator, t.derefOperator]],
  ['punct', [t.punctuation, t.separator, t.contentSeparator, t.bracket, t.angleBracket, t.squareBracket, t.paren, t.brace]],
  ['heading', [t.heading, t.heading1, t.heading2, t.heading3, t.heading4, t.heading5, t.heading6], { fontWeight: '700' }],
  ['link', [t.link, t.url], { textDecoration: 'underline', textUnderlineOffset: '3px' }],
  ['quote', [t.quote], { fontStyle: 'italic' }],
  ['code', [t.monospace]],
  ['add', [t.inserted]],
  ['del', [t.deleted, t.invalid]],
  ['chg', [t.changed]],
]
export const TOKEN_NAMES = TOKENS.map((x) => x[0])

export const highlight = HighlightStyle.define([
  ...TOKENS.map(([name, tag, style]) => ({ tag, color: `var(--c-${name})`, ...style })),
  { tag: t.strong, fontWeight: '700' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strikethrough, textDecoration: 'line-through' },
])
/** The same mapping as plain names, for the minimap. */
export const tokenNames = tagHighlighter(TOKENS.flatMap(([name, tags]) => tags.map((tag) => ({ tag, class: name }))))
/** Marks the names being defined, for Goto Symbol. */
export const symbolTags = tagHighlighter([
  { tag: t.function(t.definition(t.variableName)), class: 'function' },
  { tag: t.function(t.definition(t.propertyName)), class: 'method' },
  { tag: [t.definition(t.className), t.definition(t.typeName)], class: 'type' },
  { tag: [t.heading1, t.heading2, t.heading3, t.heading4, t.heading5, t.heading6, t.heading], class: 'heading' },
])
