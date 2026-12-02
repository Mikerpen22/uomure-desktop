// Added for uomure: on macOS the menu bar takes the app's name from the bundle's Info.plist, and
// the unpackaged run uses Electron's own bundle, named "Electron". This names that dev bundle after
// the product. Packaged builds never read it: electron-builder writes their own Info.plist.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

if (process.platform === 'darwin') {
  const require = createRequire(import.meta.url)
  const { productName } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  // require('electron') is the path of the bundle's executable, Contents/MacOS/Electron.
  const plist = join(require('electron'), '..', '..', 'Info.plist')
  for (const key of ['CFBundleName', 'CFBundleDisplayName']) execFileSync('plutil', ['-replace', key, '-string', productName, plist])
}
