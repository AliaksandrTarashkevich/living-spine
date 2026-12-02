// Screenshot of a plate crop with a labelled pixel grid (and the current calibration on top).
// Used to read landmark coordinates off the plate and to check the fit by eye.
//   node tools/grid.mjs --plate plate_01 --crop 0,0,3456 [--overlay 0] --out renders/qa/grid_full.png
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, serve, browser } from './lib.mjs';
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
const plate = arg('plate', 'placeholder'), crop = arg('crop', '0,0,1000'), ov = arg('overlay', '1'), size = Number(arg('size', 1000));
const out = path.join(ROOT, arg('out', `renders/qa/grid_${crop.replace(/,/g, '_')}.png`));
const { srv, url } = await serve();
const b = await browser();
const page = await b.newPage({ viewport: { width: size, height: size } });
page.on('pageerror', (e) => console.error('[page]', e.message));
await page.goto(`${url}/tools/calibrate.html?plate=${plate}&grid=${crop}&overlay=${ov}&size=${size}`);
await page.waitForFunction(() => window.gridDone === true);
fs.mkdirSync(path.dirname(out), { recursive: true });
await page.locator('#cv').screenshot({ path: out });
console.log(path.relative(ROOT, out));
await b.close(); srv.close();
