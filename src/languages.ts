// Which language a file is in, and how to load its highlighter. Every highlighter is its own chunk,
// fetched the first time a file needs it, so the list can grow without slowing the launch.
import { LanguageDescription, LanguageSupport, StreamLanguage } from '@codemirror/language'
import type { StreamParser } from '@codemirror/language'
import type { Extension } from '@codemirror/state'

export interface Lang {
  id: string
  name: string
  /** Extensions, and whole file names with a leading "=". The first extension is used for new files. */
  match: string
  load: () => Promise<Extension>
  /** Prose: no suggestions while typing. */
  prose?: boolean
}

const stream = async (p: Promise<StreamParser<any>>, comment?: string) =>
  new LanguageSupport(StreamLanguage.define(comment ? { ...(await p), languageData: { ...(await p).languageData, commentTokens: { line: comment } } } : await p))
const js = (o: { jsx?: boolean; typescript?: boolean }) => () => import('@codemirror/lang-javascript').then((m) => m.javascript(o))
const clike = (k: 'csharp' | 'kotlin' | 'scala' | 'dart' | 'objectiveC') => () => stream(import('@codemirror/legacy-modes/mode/clike').then((m) => m[k]))

const L = (id: string, name: string, match: string, load: Lang['load'], prose?: boolean): Lang => ({ id, name, match, load, prose })
export const PLAIN = L('text', 'Plain Text', 'txt text =LICENSE =AUTHORS =COPYING', async () => [], true)
export const LANGS: Lang[] = [
  PLAIN,
  L('batch', 'Batch File', 'bat cmd', () => stream(import('./modes').then((m) => m.batch))),
  L('c', 'C', 'c h', () => import('@codemirror/lang-cpp').then((m) => m.cpp())),
  L('cpp', 'C++', 'cpp cc cxx hpp hh hxx ino ipp cu glsl vert frag hlsl', () => import('@codemirror/lang-cpp').then((m) => m.cpp())),
  L('csharp', 'C#', 'cs csx', clike('csharp')),
  L('clojure', 'Clojure', 'clj cljs cljc edn', () => stream(import('@codemirror/legacy-modes/mode/clojure').then((m) => m.clojure))),
  L('cmake', 'CMake', 'cmake =CMakeLists.txt', () => stream(import('@codemirror/legacy-modes/mode/cmake').then((m) => m.cmake), '#')),
  L('css', 'CSS', 'css', () => import('@codemirror/lang-css').then((m) => m.css())),
  L('csv', 'CSV', 'csv tsv', () => stream(import('./modes').then((m) => m.csv)), true),
  L('dart', 'Dart', 'dart', clike('dart')),
  L('diff', 'Diff', 'diff patch', () => stream(import('@codemirror/legacy-modes/mode/diff').then((m) => m.diff)), true),
  L('docker', 'Dockerfile', 'dockerfile =Dockerfile =Containerfile', () => stream(import('@codemirror/legacy-modes/mode/dockerfile').then((m) => m.dockerFile), '#')),
  L('elm', 'Elm', 'elm', () => stream(import('@codemirror/legacy-modes/mode/elm').then((m) => m.elm), '--')),
  L('erlang', 'Erlang', 'erl hrl', () => stream(import('@codemirror/legacy-modes/mode/erlang').then((m) => m.erlang))),
  L('go', 'Go', 'go', () => import('@codemirror/lang-go').then((m) => m.go())),
  L('groovy', 'Groovy', 'groovy gradle =Jenkinsfile', () => stream(import('@codemirror/legacy-modes/mode/groovy').then((m) => m.groovy))),
  L('haskell', 'Haskell', 'hs', () => stream(import('@codemirror/legacy-modes/mode/haskell').then((m) => m.haskell), '--')),
  L('html', 'HTML', 'html htm xhtml svelte astro hbs ejs njk', () => import('@codemirror/lang-html').then((m) => m.html())),
  L('ini', 'INI / Properties', 'ini conf cfg properties env editorconfig npmrc gitconfig gitattributes gitmodules desktop service reg inf', () => stream(import('./modes').then((m) => m.ini))),
  L('ignore', 'Ignore List', 'gitignore dockerignore npmignore prettierignore eslintignore', () => stream(import('./modes').then((m) => m.ignore))),
  L('java', 'Java', 'java', () => import('@codemirror/lang-java').then((m) => m.java())),
  L('js', 'JavaScript', 'js mjs cjs', js({ jsx: true })),
  L('jsx', 'JavaScript (JSX)', 'jsx', js({ jsx: true })),
  L('json', 'JSON', 'json jsonc json5 geojson webmanifest ipynb map har code-workspace babelrc eslintrc prettierrc', () => import('@codemirror/lang-json').then((m) => m.json())),
  L('julia', 'Julia', 'jl', () => stream(import('@codemirror/legacy-modes/mode/julia').then((m) => m.julia))),
  L('kotlin', 'Kotlin', 'kt kts', clike('kotlin')),
  L('latex', 'LaTeX', 'tex sty cls bib', () => stream(import('@codemirror/legacy-modes/mode/stex').then((m) => m.stex)), true),
  L('less', 'Less', 'less', () => import('@codemirror/lang-less').then((m) => m.less())),
  L('log', 'Log', 'log', () => stream(import('./modes').then((m) => m.log)), true),
  L('lua', 'Lua', 'lua', () => stream(import('@codemirror/legacy-modes/mode/lua').then((m) => m.lua))),
  L('make', 'Makefile', 'mk mak =Makefile =makefile =GNUmakefile', () => stream(import('./modes').then((m) => m.make))),
  L('md', 'Markdown', 'md markdown mdx mkd', async () => {
    const m = await import('@codemirror/lang-markdown')
    // Fenced blocks are highlighted in their own language, loaded on demand like everything else.
    const seen = new Map<Lang, LanguageDescription>()
    const codeLanguages = (info: string) => {
      const l = langNamed(info.trim().split(/[\s{,]/)[0])
      if (!l || l === PLAIN) return null
      if (!seen.has(l)) seen.set(l, LanguageDescription.of({ name: l.name, load: async () => (await loadLang(l)) as LanguageSupport }))
      return seen.get(l)!
    }
    return m.markdown({ base: m.markdownLanguage, codeLanguages })
  }, true),
  L('nginx', 'nginx', 'nginx =nginx.conf', () => stream(import('@codemirror/legacy-modes/mode/nginx').then((m) => m.nginx), '#')),
  L('objc', 'Objective-C', 'm mm', clike('objectiveC')),
  L('pascal', 'Pascal', 'pas dpr', () => stream(import('@codemirror/legacy-modes/mode/pascal').then((m) => m.pascal))),
  L('perl', 'Perl', 'pl pm', () => stream(import('@codemirror/legacy-modes/mode/perl').then((m) => m.perl))),
  L('php', 'PHP', 'php phtml', () => import('@codemirror/lang-php').then((m) => m.php())),
  L('powershell', 'PowerShell', 'ps1 psm1 psd1', () => stream(import('@codemirror/legacy-modes/mode/powershell').then((m) => m.powerShell))),
  L('proto', 'Protocol Buffers', 'proto', () => stream(import('@codemirror/legacy-modes/mode/protobuf').then((m) => m.protobuf))),
  L('py', 'Python', 'py pyw pyi =SConstruct', () => import('@codemirror/lang-python').then((m) => m.python())),
  L('r', 'R', 'r', () => stream(import('@codemirror/legacy-modes/mode/r').then((m) => m.r))),
  L('ruby', 'Ruby', 'rb rake gemspec ru =Gemfile =Rakefile =Podfile =Vagrantfile', () => stream(import('@codemirror/legacy-modes/mode/ruby').then((m) => m.ruby))),
  L('rust', 'Rust', 'rs', () => import('@codemirror/lang-rust').then((m) => m.rust())),
  L('sass', 'Sass', 'sass', () => import('@codemirror/lang-sass').then((m) => m.sass({ indented: true }))),
  L('scss', 'SCSS', 'scss', () => import('@codemirror/lang-sass').then((m) => m.sass())),
  L('scala', 'Scala', 'scala sc', clike('scala')),
  L('sh', 'Shell Script', 'sh bash zsh fish ksh bashrc zshrc profile bash_profile', () => stream(import('@codemirror/legacy-modes/mode/shell').then((m) => m.shell))),
  L('sql', 'SQL', 'sql', () => import('@codemirror/lang-sql').then((m) => m.sql())),
  L('swift', 'Swift', 'swift', () => stream(import('@codemirror/legacy-modes/mode/swift').then((m) => m.swift))),
  L('toml', 'TOML', 'toml =Cargo.lock =poetry.lock', () => stream(import('@codemirror/legacy-modes/mode/toml').then((m) => m.toml))),
  L('ts', 'TypeScript', 'ts mts cts', js({ typescript: true })),
  L('tsx', 'TypeScript (TSX)', 'tsx', js({ typescript: true, jsx: true })),
  L('vb', 'Visual Basic', 'vb vbs bas', () => stream(import('@codemirror/legacy-modes/mode/vb').then((m) => m.vb))),
  L('verilog', 'Verilog', 'v sv svh vh', () => stream(import('@codemirror/legacy-modes/mode/verilog').then((m) => m.verilog))),
  L('vhdl', 'VHDL', 'vhd vhdl', () => stream(import('@codemirror/legacy-modes/mode/vhdl').then((m) => m.vhdl))),
  L('vue', 'Vue', 'vue', () => import('@codemirror/lang-vue').then((m) => m.vue())),
  L('xml', 'XML', 'xml svg xsd xsl xslt rss atom plist csproj vcxproj props targets xaml kml gpx urdf launch', () => import('@codemirror/lang-xml').then((m) => m.xml())),
  L('yaml', 'YAML', 'yaml yml clang-format clang-tidy', () => import('@codemirror/lang-yaml').then((m) => m.yaml())),
]

const byId = new Map(LANGS.map((l) => [l.id, l]))
const byExt = new Map<string, Lang>()
const byFile = new Map<string, Lang>()
for (const l of LANGS) for (const m of l.match.split(' ')) m[0] === '=' ? byFile.set(m.slice(1).toLowerCase(), l) : byExt.has(m) || byExt.set(m, l)

export const langById = (id: string) => byId.get(id) ?? PLAIN
const ALIAS: Record<string, string> = { shell: 'sh', console: 'sh', javascript: 'js', typescript: 'ts', python: 'py', markdown: 'md', golang: 'go', 'c++': 'cpp', 'c#': 'csharp', dockerfile: 'docker' }
/** For code fences: "ts", "python", "C++"… */
export const langNamed = (n: string) => byId.get(ALIAS[n.toLowerCase()] ?? n.toLowerCase()) ?? byExt.get(n.toLowerCase())
export const extFor = (l: Lang) => (l.match[0] === '=' ? '' : '.' + l.match.split(' ')[0])
/** Every extension we know, for the installed app's file associations and the open dialog. */
export const ALL_EXTS = [...byExt.keys()]

export function detect(name: string, head = ''): Lang {
  const file = name.toLowerCase()
  const known = byFile.get(file) ?? (/^dockerfile\b/.test(file) ? byId.get('docker') : null) ?? (/^\.env\b/.test(file) ? byId.get('ini') : null) ?? byExt.get(file.slice(file.lastIndexOf('.') + 1))
  if (known && file.includes('.')) return known
  return known ?? sniff(head)
}

const SHEBANG: [RegExp, string][] = [[/\b(ba|z|k|da|fi)?sh\b/, 'sh'], [/python/, 'py'], [/\b(node|bun)\b/, 'js'], [/\bdeno|ts-node|tsx\b/, 'ts'], [/ruby/, 'ruby'], [/perl/, 'perl'], [/php/, 'php'], [/lua/, 'lua'], [/Rscript/, 'r'], [/pwsh/, 'powershell']]
const HINTS: [RegExp, string][] = [
  [/^\s*<\?xml/, 'xml'],
  [/^\s*<\?php/, 'php'],
  [/^\s*(<!doctype html|<html|<head|<body|<div|<script)/i, 'html'],
  [/^\s*<svg/, 'xml'],
  [/^(diff --git|--- .+\n\+\+\+ )/m, 'diff'],
  [/^\s*#include\s*[<"]/m, 'cpp'],
  [/^package \w+\n[\s\S]*^(func|import|type|var|const)\b/m, 'go'],
  [/^\s*(using [\w.]+;|namespace [\w.]+)/m, 'csharp'],
  [/^\s*(import java|package [\w.]+;|public (final |abstract )?class )/m, 'java'],
  [/^\s*(use (std|crate)::|(pub )?fn \w+.*\{|impl\b.*\{)/m, 'rust'],
  [/^\s*(def \w+\(.*\).*:|class \w+.*:|from [\w.]+ import |if __name__)/m, 'py'],
  [/^\s*(interface \w+|type \w+ =|(export )?(const|let|function) \w+.*: ?(string|number|boolean|void|Promise))/m, 'ts'],
  [/^\s*(import .* from ['"]|export (default|const|function)|const \w+ = |let \w+ = |function \w*\(|module\.exports)/m, 'js'],
  [/^\s*(select\b[\s\S]+\bfrom\b|insert into|create (table|index|view)|update \w+ set|alter table)/i, 'sql'],
  [/^\s*([.#]?[\w-]+|@media[^{]*|:root)\s*\{\s*[\w-]+\s*:/m, 'css'],
  [/^(#{1,6} \S.*|```\w*)$/m, 'md'],
  [/^---\n|^[\w-]+:( .+)?\n([ -]+[\w-]+.*\n)+/, 'yaml'],
]
/** Best guess from the text itself, for files without a telling name and code pasted into a new tab. */
export function sniff(text: string): Lang {
  const head = text.slice(0, 4000)
  if (head.startsWith('#!')) {
    const line = head.slice(0, head.indexOf('\n') + 1 || 200)
    for (const [re, id] of SHEBANG) if (re.test(line)) return langById(id)
  }
  if (/^\s*[[{]/.test(head) && /^\s*(\{\s*("|\})|\[\s*([[{"\d\]-]|true|false|null))/.test(head)) return langById('json')
  for (const [re, id] of HINTS) if (re.test(head)) return langById(id)
  return PLAIN
}

const loading = new Map<Lang, Promise<Extension>>()
/** The highlighter, loaded once. Rejects if its chunk can't be fetched, and can then be tried again. */
export function loadLang(l: Lang): Promise<Extension> {
  let p = loading.get(l)
  if (!p) {
    loading.set(l, (p = l.load()))
    p.catch(() => loading.delete(l))
  }
  return p
}
