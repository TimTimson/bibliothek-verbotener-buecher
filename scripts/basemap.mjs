// Erzeugt src/basemap.json: Landflächen als SVG-Pfad für die Mini-Karten auf den Buchcovern.
// Zwei Ausschnitte: Europa (die meisten Verlagsorte) und Welt (Orte außerhalb Europas).
// Quelle: Natural Earth 1:110m über world-atlas (gemeinfrei). Aufruf: node scripts/basemap.mjs
import fs from 'node:fs'
import path from 'node:path'
import { geoEquirectangular, geoPath } from 'd3'
import { feature } from 'topojson-client'
import { ROOT } from './lib.mjs'

const topo = JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules/world-atlas/land-110m.json'), 'utf8'))
const land = feature(topo, topo.objects.land)
const W = 60, H = 44
const views = {
  // lon/lat-Rahmen; Projektion wird auf W×H eingepasst
  eu: [[-11, 35], [42, 61]],
  world: [[-170, -58], [180, 78]],
}
const out = { W, H }
for (const [k, [[x0, y0], [x1, y1]]] of Object.entries(views)) {
  const frame = { type: 'Polygon', coordinates: [[[x0, y0], [x0, y1], [x1, y1], [x1, y0], [x0, y0]]] }
  const proj = geoEquirectangular().fitSize([W, H], frame).clipExtent([[0, 0], [W, H]])
  out[k] = { d: geoPath(proj).digits(k === 'eu' ? 1 : 0)(land), scale: proj.scale(), translate: proj.translate(), box: [x0, y0, x1, y1] }
}
fs.writeFileSync(path.join(ROOT, 'src', 'basemap.json'), JSON.stringify(out))
console.log('basemap.json', Object.fromEntries(Object.entries(out).filter(([, v]) => v.d).map(([k, v]) => [k, v.d.length])))
