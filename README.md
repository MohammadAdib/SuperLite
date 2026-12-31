<img src="public/favicon.svg" width="112" align="right" alt="">

# SuperLite

A super lightweight text and code editor that opens instantly, in the spirit of Sublime Text.
Use it [in your browser](https://mohammadadib.github.io/SuperLite/), where nothing is uploaded and it works offline once loaded.
To keep it on your computer, [install the desktop app](#desktop-app) for Windows, macOS and Linux, or
[install the web app](#web-app) from Chrome or Edge.

**[Open in browser](https://mohammadadib.github.io/SuperLite/)** &nbsp;·&nbsp;
**[Download for Windows, macOS, Linux](https://github.com/MohammadAdib/SuperLite/releases/latest)** &nbsp;·&nbsp;
**[Install the web app](#web-app)** &nbsp;·&nbsp;
**[Keyboard shortcuts](#keyboard-shortcuts)**

![SuperLite on Windows with TypeScript, Python, Markdown and a log file open in four panes](docs/screenshots/grid.jpg)

<table>
  <tr>
    <td><img src="docs/screenshots/drag.jpg" alt="A tab being dragged to the right half of the window, which lights up to show where it will land"></td>
    <td><img src="docs/screenshots/search.jpg" alt="The search panel listing commands that match the word split"></td>
  </tr>
  <tr>
    <td align="center"><b>Drag a tab to any side</b> to split the view</td>
    <td align="center"><b>One search</b> for files, commands and symbols</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/cursors.jpg" alt="Eight cursors renaming a variable in a Python file"></td>
    <td><img src="docs/screenshots/light.jpg" alt="The light theme with a folder open in the side bar"></td>
  </tr>
  <tr>
    <td align="center"><b>Multiple cursors</b> for changing many places at once</td>
    <td align="center"><b>Light and dark</b>, one click apart, and folders in the side bar</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/mariana.jpg" alt="Python code in the Mariana theme"></td>
    <td><img src="docs/screenshots/replace.jpg" alt="Find and replace in the Monokai theme"></td>
  </tr>
  <tr>
    <td align="center"><b>Four themes</b>: Bolt, Mariana, Monokai and Daylight</td>
    <td align="center"><b>Find and replace</b> with match case, whole word and regex</td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/screenshots/render.jpg" alt="A Markdown file as text on the left and previewed as a page on the right"></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><b>Markdown preview</b>, next to the text or in place of it</td>
  </tr>
</table>

## Install

Both give SuperLite its own window and icon, work offline, and can use the shortcuts browsers keep for themselves, such as
`Ctrl+N`, `Ctrl+W` and `Ctrl+Tab`. The desktop app also opens and saves files without asking for permission first, and can
copy a file's path or show it in its folder. On Windows it adds [File Explorer thumbnails](#file-explorer-thumbnails-windows).

### Desktop app

| Platform | File on the [latest release](https://github.com/MohammadAdib/SuperLite/releases/latest) |
| --- | --- |
| Windows 10 / 11 | `SuperLite-Setup-<version>.exe` |
| macOS, Apple silicon | `SuperLite-<version>-arm64.dmg` |
| macOS, Intel | `SuperLite-<version>-x64.dmg` |
| Linux (x64) | `SuperLite-<version>-x86_64.AppImage` |

- **Windows:** installs for your account only, no admin needed. The installer isn't code-signed yet, so
  SmartScreen may ask first: *More info › Run anyway*. It also sets up the
  [File Explorer thumbnails](#file-explorer-thumbnails-windows).
- **macOS:** the app isn't notarized yet. After the first launch is blocked, open
  *System Settings › Privacy & Security* and click *Open Anyway*.
- **Linux:** make the AppImage executable (`chmod +x`) and run it. If it doesn't start on a recent Ubuntu,
  install `libfuse2` (`libfuse2t64` on 24.04 and later).

It shows up in **Open with…** for text and code files on Windows and macOS, without taking over the app that already opens
them. On Windows the app's top bar is also the window's title bar.

The desktop app checks for updates when it starts and downloads them in the background, then asks whether to restart
and update now. If you choose Later, the update installs when you close the app. Unsigned Mac builds can't update
themselves, so on a Mac it shows a link to the new version instead.

### Web app

Open [SuperLite](https://mohammadadib.github.io/SuperLite/) in Chrome or Edge and click **Install** at the top right, or
the install icon in the address bar. Once installed it registers as an **Open with…** handler for text and code files.
When a new version is out it asks whether to reload and update. It never reloads by itself.

Saving straight back to a file and opening folders also need Chrome or Edge. In other browsers, saving downloads the file.

## Languages

| | |
| --- | --- |
| **Web** | HTML, CSS, SCSS, Sass, Less, JavaScript, TypeScript, JSX / TSX, Vue, PHP |
| **Code** | Python, C, C++, C#, Java, Kotlin, Go, Rust, Swift, Objective-C, Dart, Ruby, Scala, Groovy, Lua, Perl, R, Julia, Haskell, Elm, Erlang, Clojure, Pascal, Visual Basic, Verilog, VHDL |
| **Data and config** | JSON, YAML, TOML, XML, CSV, INI, SQL, Protocol Buffers, nginx, ignore lists |
| **Scripts and builds** | Shell, PowerShell, Batch, Dockerfile, Makefile, CMake |
| **Text** | Markdown (with the code inside it), LaTeX, logs, diffs, plain text |

The language comes from the file name or, failing that, the text itself. Each one loads only when a file needs it.
Any other text file opens too, whatever its extension.

## Features

- **Speed:** after the first visit it paints in about 40 ms and is ready to type in about 70 ms (140 ms with four files open
  side by side), measured in Chrome on a desktop PC. A 100 MB log opens in under half a second
- **Tabs:** drag to reorder, drop on another pane to move, or drop on an edge to split. Files dragged in from your desktop
  land the same way
- **Split view:** columns, rows, a four-pane grid or any mix, all animated. Drag a divider to resize, or the point where they
  cross to resize all four panes at once. The same file can be open in several panes
- **Sessions:** tabs, panes, cursors, scroll positions and text you never saved are back on the next launch, even after a crash
- **Search everything:** one box for open and recent files, your folder, every command and the symbols in the current file.
  Type `:120` to go to a line
- **Editing:** multiple cursors, matching brackets, code folding, comment toggling, moving, duplicating and sorting lines, and
  suggestions from the words in the file
- **Find and replace:** match case, whole word, regular expressions, and a cursor on every match
- **Markdown:** a file opened on its own splits into text and a live preview, with its pictures, tables and links. *Preview* on
  any Markdown tab switches between the two
- **Minimap:** the whole file in a floating card. Click to jump, drag to scroll
- **Themes:** Bolt, Mariana, Monokai and Daylight, with a light/dark switch at the top right
- **Careful with your files:** keeps the encoding, line endings and indentation it finds, and asks before replacing a file that
  changed on disk

## Keyboard shortcuts

| | |
| --- | --- |
| `Ctrl+P` | Search files, commands and symbols |
| `Ctrl+Shift+P` / `F1` | All commands |
| `Ctrl+F` / `Ctrl+R` | Find / replace |
| `Ctrl+Shift+R` / `Ctrl+G` | Go to symbol / line |
| `Ctrl+O` / `Ctrl+Shift+O` | Open file / folder |
| `Ctrl+S` / `Ctrl+Shift+S` | Save / save as |
| `Alt+N` / `Alt+W` / `Alt+Shift+T` | New file / close / reopen the last closed |
| `Alt+Shift+N` | New window |
| `Alt+1` … `Alt+9` | Go to a tab |
| `Ctrl+\` / `Ctrl+Shift+\` | Split right / down |
| `Alt+Shift+1` `2` `3` `8` `5` | One pane, 2 columns, 3 columns, 2 rows, grid |
| `F6` | Next pane |
| `Ctrl+D` / `Alt+F3` | Add the next match / select every match |
| `Ctrl+Alt+↑` `↓` | Add a cursor above / below |
| `Ctrl+/` | Toggle comment |
| `Alt+↑` `↓` / `Ctrl+Shift+D` | Move / duplicate the line |
| `Ctrl+B` | Side bar |
| `Alt+Z` | Word wrap |
| `Alt+R` | Preview Markdown, or go back to the text |

On a Mac, `Ctrl` is `⌘`. *Help › Keyboard Shortcuts* in the app has the full list.

## File Explorer thumbnails (Windows)

![File Explorer thumbnails for Python, Markdown, C++ and log files](docs/screenshots/thumbnails.png)

An optional add-on that shows the first lines of **text and code files** in File Explorer the way SuperLite does, instead of
blank icons. The Windows desktop installer sets it up, or you can get it on its own:
[`SuperLite-Thumbnails-Setup.exe`](https://github.com/MohammadAdib/SuperLite/releases/latest/download/SuperLite-Thumbnails-Setup.exe).
It's a small native handler written in Rust; see [`windows-thumbnails/`](windows-thumbnails/README.md).

## Develop

```bash
npm install
npm run dev      # http://localhost:5173/SuperLite/
npm run build    # type-check + production build to dist/
```

Pushing to `main` builds and deploys the site to GitHub Pages (`.github/workflows/deploy.yml`).

The desktop app (`electron/`) wraps the same build with [Electron](https://www.electronjs.org) and serves it
from inside the app, so it works offline:

```bash
npm --prefix electron install
npm run desktop                 # build the site and run it in Electron
./windows-thumbnails/build.ps1  # Windows only: build the thumbnails, which the installer includes
npm --prefix electron run pack  # package for this OS into electron/release/
npm --prefix electron run smoke # launch the packaged app on a test file
```

To release, bump `version` in `electron/package.json` and push a matching tag (`v1.2.3`).
`.github/workflows/desktop.yml` builds Windows, macOS and Linux and opens each packaged app on a test file.
It publishes the release only if all three pass, and installed apps update from that release.

Built with [CodeMirror](https://codemirror.net), [vite-plugin-pwa](https://vite-pwa-org.netlify.app) and
[Electron](https://www.electronjs.org).
