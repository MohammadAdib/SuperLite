# SuperLite Thumbnails for Windows

A small File Explorer add-on that shows the first lines of text and code files instead of blank icons, drawn the way
SuperLite shows them: a dark card with rounded corners, line numbers, and the same colors for the same words.

![Thumbnails drawn by the add-on](../docs/screenshots/thumbnails.png)

It covers the file types SuperLite knows by name, about 170 of them. Three are special:

- **.svg** is left alone, because it's a picture.
- **.ts** and **.mts** are also video formats, and Windows draws their previews itself. TypeScript files get one from this
  add-on only if they don't open in a video player on your PC when you install it.

A web app can't do this on its own: Explorer only takes previews from native thumbnail handlers, so this is a separate,
optional download.

## Install

The [SuperLite desktop app](../README.md#desktop-app) installer for Windows sets this up for you. To install it on its own,
download
[`SuperLite-Thumbnails-Setup.exe`](https://github.com/MohammadAdib/SuperLite/releases/latest/download/SuperLite-Thumbnails-Setup.exe)
and run it.

- Installs for your Windows account only, no admin rights needed (`%LOCALAPPDATA%\Programs\SuperLite Thumbnails`).
- Remove it from **Settings › Apps › Installed apps**, or run `uninstall.exe /uninstall` in that folder. Add `/quiet` to either
  for no dialogs. App updates don't bring it back. Removing the desktop app removes it too.
- It only adds previews; it doesn't change which app opens your files, or replace previews that another app draws.

## How it works

- `thumbs/` is the DLL Explorer loads (`IThumbnailProvider` + `IInitializeWithStream`, so it runs in Explorer's isolated
  thumbnail process). It reads the first 64 KB of the file, colors it with a small lexer, and draws it with GDI, larger than
  needed and scaled down. Registration is per user under `HKCU\Software\Classes`.
- `thumbs/build.rs` takes the colors from `src/style.css` and the languages from `src/languages.ts`, so the previews follow
  the app.
- `setup/` is a one-file installer that embeds the DLL, copies it into place, registers it and adds the Apps entry.

## Build

Needs Rust (MSVC toolchain) and the Windows SDK (for `rc.exe`, included with Visual Studio's C++ workload).

```powershell
./build.ps1          # → dist\SuperLite-Thumbnails-Setup.exe
```

Try it without installing anything:

```powershell
cargo run --release --example render -- 256 out main.py notes.md
cargo run --release --example comtest -- target\release\superlite_thumbs.dll main.py out.png
```

Every desktop release builds and attaches `SuperLite-Thumbnails-Setup.exe`, so the `releases/latest/download/` link always works.
