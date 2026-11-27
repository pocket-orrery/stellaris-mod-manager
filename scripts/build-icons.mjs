// Renders the app icon into build/icon.png and build/icon.ico.
// - logo.svg (full detail) is used for 48 px and up
// - logo-small.svg (simplified, thicker strokes) is used for 16–32 px, where fine lines disappear
// Usage: npm run icons
import { Resvg } from '@resvg/resvg-js'
import pngToIco from 'png-to-ico'
import { readFile, writeFile } from 'node:fs/promises'

const read = (name) => readFile(new URL(`../src/renderer/src/assets/${name}`, import.meta.url), 'utf8')
const [full, small] = await Promise.all([read('logo.svg'), read('logo-small.svg')])
const render = (size) => new Resvg(size <= 32 ? small : full, { fitTo: { mode: 'width', value: size } }).render().asPng()

await writeFile(new URL('../build/icon.png', import.meta.url), render(512))
const ico = await pngToIco([256, 128, 64, 48, 32, 24, 16].map(render))
await writeFile(new URL('../build/icon.ico', import.meta.url), ico)
console.log('build/icon.png and build/icon.ico written')
