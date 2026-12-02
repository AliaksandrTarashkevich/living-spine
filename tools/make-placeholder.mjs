// Writes assets/plates/placeholder.png and calibration/placeholder.json (see tools/placeholder.html).
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, serve, browser } from './lib.mjs';

const { srv, url } = await serve();
const b = await browser();
const page = await b.newPage();
await page.goto(`${url}/tools/placeholder.html`);
const r = await page.evaluate(() => ({ calib: window.result.calib, png: window.result.png }));
fs.mkdirSync(path.join(ROOT, 'assets/plates'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'assets/plates/placeholder.png'), Buffer.from(r.png.split(',')[1], 'base64'));
fs.writeFileSync(path.join(ROOT, 'calibration/placeholder.json'), JSON.stringify(r.calib, null, 1));
console.log('anchors', Object.keys(r.calib.anchors).length, 'canal pairs', r.calib.measures.canal.length);
await b.close(); srv.close();
