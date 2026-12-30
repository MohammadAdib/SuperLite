# SuperLite

**Live:** https://mohammadadib.github.io/SuperLite/

A super lightweight text and code editor in the spirit of Sublime Text, as an installable web app (PWA). It opens in a blink, colors your code like an IDE, and comes back exactly as you left it. Files are read straight from your disk and nothing is uploaded.

![SuperLite with TypeScript, Python, Markdown and a log file open in four panes](docs/screenshots/grid.jpg)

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
</table>

## What it does

- **Opens instantly**: after the first visit it paints in about 40 ms and is ready to type in about 70 ms (140 ms with four files open side by side), measured in Chrome on a desktop PC. It starts from the local cache, so the network never holds it up, and each language loads only when a file needs it.
- **Colors 50+ languages**: TypeScript, Python, C++, Rust, Go, Java, HTML, CSS, JSON, YAML, SQL, Markdown (with the code inside it), shell scripts, logs, CSV and many more. The language comes from the file name or, failing that, the text itself.
- **Tabs you can throw around**: drag to reorder, drop on another pane to move, or drop on an edge to split. Files dragged in from your desktop land the same way.
- **Splits into anything**: columns, rows, a four-pane grid, or any mix, all animated. Drag a divider to resize, or the point where they cross to resize all four at once. The same file can be open in several panes.
- **Remembers everything**: tabs, panes, cursors, scroll positions and text you never saved are there on the next launch, even after a crash.
- **One search box** (`Ctrl+P`): open files, recent files, everything in your folder, every command and the symbols in the current file. Type `:120` to go to a line.
- **Minimap**: the whole file in color, in a floating card. Click to jump, drag to scroll.
- **Edits like you'd expect**: multiple cursors, matching brackets, code folding, comment toggling, moving and duplicating lines, sorting, and suggestions from the words in the file.
- **Handles big files**: a 100 MB log opens in under half a second and typing stays smooth.
- **Careful with your files**: keeps the encoding, line endings and indentation it finds, and asks before replacing a file that changed on disk.
- **Updates when you say so**: a new version waits behind a prompt and never reloads the app by itself.
- Works offline. Once installed it registers as an **Open with…** handler for text and code files.

Saving straight back to disk, folders and **Open with…** need Chrome or Edge. In other browsers, saving downloads the file.

## Keys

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

The installed app also has `Ctrl+N`, `Ctrl+W`, `Ctrl+Shift+T`, `Ctrl+Shift+N` and `Ctrl+Tab`, which browsers keep for themselves in a normal tab. On a Mac, `Ctrl` is `⌘`.

**Help → Keyboard Shortcuts** has the full list.

## Develop

```bash
npm install
npm run dev      # http://localhost:5173/SuperLite/
npm run build    # type-check + production build to dist/
```

Pushing to `main` or `development` builds and deploys to GitHub Pages via `.github/workflows/deploy.yml`.

Built with [CodeMirror](https://codemirror.net) (editing and syntax highlighting) and [vite-plugin-pwa](https://vite-pwa-org.netlify.app).
