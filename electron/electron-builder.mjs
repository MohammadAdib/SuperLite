// Desktop builds of the web app (../dist), published to GitHub Releases, which is also the update feed.
import fs from 'node:fs'
import { ALL_EXTS } from '../src/languages.ts'

// "Open with" on Windows, for build/installer.nsh
fs.writeFileSync(new URL('./build/extensions.nsh', import.meta.url), `; Written by electron-builder.mjs\n!macro forEachExtension DO\n${ALL_EXTS.map((e) => `  !insertmacro \${DO} "${e}"`).join('\n')}\n!macroend\n`)

// Everywhere else. SuperLite is only ever offered as an alternative, never made the default.
const fileAssociations = [{ ext: ALL_EXTS, name: 'Text file', role: 'Editor', rank: 'Alternate', icon: 'file' }]

export default {
  appId: 'com.mohammadadib.superlite',
  productName: 'SuperLite',
  copyright: 'Copyright © 2026 Mohammad Adib',
  directories: { output: 'release', buildResources: 'build' },
  files: ['main.cjs', 'preload.cjs', 'smoke.cjs', 'package.json'],
  extraResources: [{ from: '../dist', to: 'web', filter: ['**/*', '!sw.js', '!manifest.webmanifest', '!pwa-*', '!maskable-*', '!apple-*'] }],
  electronLanguages: ['en-US', 'en'], // the app is in English only, and the rest are a good part of the download

  publish: { provider: 'github', owner: 'MohammadAdib', repo: 'SuperLite', releaseType: 'draft' }, // the workflow publishes it once every platform has uploaded

  // No fileAssociations here: on Windows electron-builder would make SuperLite the default for every type, and
  // double-clicking a .bat or .js would stop running it. build/installer.nsh adds it to "Open with" instead.
  win: {
    icon: 'build/icon.ico',
    target: 'nsis',
    extraResources: [
      { from: 'build/file.ico', to: 'file.ico' },
      { from: '../windows-thumbnails/dist/SuperLite-Thumbnails-Setup.exe', to: 'thumbnails/SuperLite-Thumbnails-Setup.exe' }, // File Explorer previews, installed by build/installer.nsh
    ],
  },
  nsis: { oneClick: true, perMachine: false, artifactName: 'SuperLite-Setup-${version}.${ext}', shortcutName: 'SuperLite', uninstallDisplayName: 'SuperLite', include: 'build/installer.nsh' },

  mac: {
    icon: 'build/icon-mac.png',
    category: 'public.app-category.developer-tools',
    fileAssociations,
    target: [
      { target: 'dmg', arch: ['arm64', 'x64'] },
      { target: 'zip', arch: ['arm64', 'x64'] }, // the zip is what updates download
    ],
    // Not signed with an Apple Developer ID yet: ad-hoc sign so Apple Silicon will run it.
    // To sign and notarize, set identity to your "Developer ID Application" name (or CSC_LINK in CI),
    // turn hardenedRuntime back on, set MAC_SIGNED = true in main.cjs.
    identity: '-',
    hardenedRuntime: false,
  },
  dmg: { artifactName: 'SuperLite-${version}-${arch}.${ext}' },

  linux: {
    icon: 'build/icon.png',
    category: 'Utility;TextEditor;Development;',
    executableName: 'superlite',
    mimeTypes: ['text/plain', 'text/markdown', 'text/x-log', 'text/csv', 'application/json', 'application/xml', 'application/x-yaml', 'application/x-shellscript', 'inode/directory'],
    target: 'AppImage', // the format that can update itself
  },
  appImage: { artifactName: 'SuperLite-${version}-${arch}.${ext}' },
}
