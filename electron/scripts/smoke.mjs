// Starts the packaged app (release/<platform>-unpacked) with a small Python file and checks that it opens in color, that
// typing and saving changes the file on disk, and that the top bar leaves room for the window's own buttons, also once
// settings have been saved.
// Used by CI; run locally after `npm run pack`.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url))) // electron/
const out = path.join(root, 'release', 'smoke')
fs.rmSync(out, { recursive: true, force: true })
fs.mkdirSync(out, { recursive: true })
const file = path.join(out, 'hello world.py')
const text = 'def hello(name: str) -> str:\r\n    """Says hello."""\r\n    return f"Hello, {name}!"  # 42\r\n'
fs.writeFileSync(file, text)

const exe = {
  win32: path.join(root, 'release', 'win-unpacked', 'SuperLite.exe'),
  darwin: path.join(root, 'release', process.arch === 'arm64' ? 'mac-arm64' : 'mac', 'SuperLite.app', 'Contents', 'MacOS', 'SuperLite'),
  linux: path.join(root, 'release', 'linux-unpacked', 'superlite'),
}[process.platform]
if (!fs.existsSync(exe)) {
  console.error(`packaged app not found: ${exe}`)
  process.exit(1)
}
const run = spawnSync(exe, [file, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { env: { ...process.env, SUPERLITE_SMOKE: out, SUPERLITE_DATA: path.join(out, 'data') }, timeout: 90_000, stdio: 'inherit' })

let report = null
try {
  report = JSON.parse(fs.readFileSync(path.join(out, 'smoke.json'), 'utf8'))
} catch {}
const saved = fs.readFileSync(file, 'utf8')
const checks = {
  'no errors': run.status === 0 && report?.errors.length === 0,
  'the file opened, in color': report?.page?.tab === 'hello world.py' && report.page.colors > 2,
  'it was drawn on the screen': report?.launch?.painted > 0,
  'typing and saving changed only what was typed': saved === '#' + text && !report?.page?.unsaved,
  'the top bar is the title bar, clear of the window buttons': report?.page?.barFits === true && report.page.barDrags,
  'it still is once a theme has been picked': report?.again?.barFits === true && report.again.barDrags,
}
console.log(JSON.stringify(report ?? { error: 'no report', exit: run.status, signal: run.signal }, null, 2))
for (const [what, ok] of Object.entries(checks)) console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
process.exit(Object.values(checks).every(Boolean) ? 0 : 1)
