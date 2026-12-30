// Highlighters for plain formats that CodeMirror has no mode for.
import type { StreamParser } from '@codemirror/language'

const words = (s: string) => new RegExp(`^(?:${s.trim().replace(/\s+/g, '|')})(?![\\w-])`, 'i')

const BATCH = words('if else for in do not exist defined goto call exit set setlocal endlocal shift pause echo off on cd chdir copy xcopy robocopy del erase move ren rename md mkdir rd rmdir start title type cls pushd popd equ neq lss leq gtr geq errorlevel nul')
export const batch: StreamParser<unknown> = {
  name: 'batch',
  languageData: { commentTokens: { line: 'REM' } },
  token(s) {
    if (s.eatSpace()) return null
    if (s.match(/^@?rem\b.*/i) || (s.column() === s.indentation() && s.match(/^::.*/))) return 'comment'
    if (s.column() === s.indentation() && s.match(/^:\w+/)) return 'labelName'
    if (s.match(/^"[^"]*"?/)) return 'string'
    if (s.match(/^%%?~?[\w:~,=*\\.-]+%?|^![\w:~,=-]+!/)) return 'variableName.special'
    if (s.match(BATCH)) return 'keyword'
    if (s.match(/^\/[\w?]+/)) return 'attributeName'
    if (s.match(/^\d+\b/)) return 'number'
    if (s.match(/^(&&|\|\||[&|<>=@])/)) return 'operator'
    if (!s.match(/^[\w.-]+/)) s.next()
    return null
  },
}

/** Each column in its own color. The quote and column state carry over line breaks inside quoted cells. */
const COLS = ['propertyName', 'string', 'number', 'typeName', 'keyword', 'variableName.function', 'attributeName', 'atom']
export const csv: StreamParser<{ col: number; quoted: boolean; sep: string }> = {
  name: 'csv',
  startState: () => ({ col: 0, quoted: false, sep: '' }),
  copyState: (s) => ({ ...s }),
  token(s, st) {
    if (s.sol()) {
      if (!st.sep) st.sep = [',', '\t', ';', '|'].reduce((a, b) => (s.string.split(b).length > s.string.split(a).length ? b : a))
      if (!st.quoted) st.col = 0
    }
    if (!st.quoted && s.eat(st.sep)) {
      st.col++
      return 'punctuation'
    }
    if (!st.quoted && s.eat('"')) st.quoted = true
    while (!s.eol()) {
      if (st.quoted) {
        if (s.next() === '"' && !s.eat('"')) st.quoted = false
      } else if (s.peek() === st.sep) break
      else s.next()
    }
    return COLS[st.col % COLS.length]
  },
}

export const log: StreamParser<unknown> = {
  name: 'log',
  token(s) {
    if (s.eatSpace()) return null
    if (s.match(/^\[?\d{4}[-/]\d\d[-/]\d\d([T ]\d\d:\d\d(:\d\d)?([.,]\d+)?(Z|[+-]\d\d:?\d\d)?)?\]?/) || s.match(/^\[?\d\d:\d\d:\d\d([.,]\d+)?\]?/)) return 'comment'
    if (s.match(/^\[?(fatal|critical|error|err|fail(ed|ure)?|severe|exception)\]?\b/i)) return 'deleted'
    if (s.match(/^\[?(warn(ing)?)\]?\b/i)) return 'atom'
    if (s.match(/^\[?(info|notice|ok|success|passed)\]?\b/i)) return 'inserted'
    if (s.match(/^\[?(debug|trace|verbose)\]?\b/i)) return 'keyword'
    if (s.match(/^"[^"]*"/) || s.match(/^'[^']*'/)) return 'string'
    if (s.match(/^\w+:\/\/\S+/)) return 'link'
    if (s.match(/^(\d{1,3}\.){3}\d{1,3}(:\d+)?/) || s.match(/^(0x[\da-f]+|\d+(\.\d+)?)\b/i)) return 'number'
    if (s.match(/^[\w.-]+(?==)/)) return 'propertyName'
    if (!s.match(/^\w+/)) s.next()
    return null
  },
}

export const ini: StreamParser<{ value: boolean }> = {
  name: 'ini',
  startState: () => ({ value: false }),
  languageData: { commentTokens: { line: '#' } },
  token(s, st) {
    if (s.sol()) st.value = false
    if (s.eatSpace()) return null
    if (!st.value) {
      if (s.match(/^[#;!].*/)) return 'comment'
      if (s.match(/^\[.*?\]/)) return 'heading'
      if (s.eat(/[=:]/)) {
        st.value = true
        return 'operator'
      }
      if (s.match(/^export\b/)) return 'keyword'
      if (s.match(/^"[^"]*"/) || s.match(/^[^=:\s]+/)) return 'propertyName'
    }
    if (s.match(/^[#;](?=\s).*/)) return 'comment'
    if (s.match(/^"([^"\\]|\\.)*"?|^'[^']*'?/)) return 'string'
    if (s.match(/^\$\{?[\w.]+\}?|^%\w+%/)) return 'variableName.special'
    if (s.match(/^(true|false|yes|no|on|off|null|none)\b/i)) return 'atom'
    if (s.match(/^-?\d+(\.\d+)?\b/)) return 'number'
    if (!s.match(/^[^\s"'$%]+/)) s.next()
    return null
  },
}

export const ignore: StreamParser<unknown> = {
  name: 'ignore',
  languageData: { commentTokens: { line: '#' } },
  token(s) {
    if (s.sol() && s.match(/^#.*/)) return 'comment'
    if (s.sol() && s.eat('!')) return 'deleted'
    if (s.match(/^(\*\*?|\?|\[[^\]]*\])/)) return 'keyword'
    if (s.eat('/')) return 'punctuation'
    if (!s.match(/^[^*?[/]+/)) s.next()
    return 'string'
  },
}

const MAKE = words('include -include ifeq ifneq ifdef ifndef else endif define endef export unexport override vpath')
export const make: StreamParser<unknown> = {
  name: 'make',
  languageData: { commentTokens: { line: '#' } },
  token(s) {
    if (s.eatSpace()) return null
    if (s.match(/^#.*/)) return 'comment'
    if (s.match(/^\$[({][^)}]*[)}]|^\$[@<^+?*%$]|^\$\w/)) return 'variableName.special'
    if (s.match(/^"[^"]*"?|^'[^']*'?/)) return 'string'
    if (s.column() === s.indentation() && s.indentation() === 0) {
      if (s.match(MAKE)) return 'keyword'
      if (s.match(/^\.[A-Z_]+(?=\s*:)/)) return 'keyword'
      if (s.match(/^[\w./-]+(?=\s*(::?|\?|\+)?=)/)) return 'propertyName'
      if (s.match(/^[^\s:=#$]+(?=[^=]*:)/)) return 'variableName.function'
    }
    if (s.match(/^(::?=|\?=|\+=|=|:)/)) return 'operator'
    if (!s.match(/^[\w./-]+/)) s.next()
    return null
  },
}
