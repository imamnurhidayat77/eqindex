// Renders the EQ365 demo packshots from scene.html (made-up demo brands).
// Run: NODE_PATH=<dir with playwright> node shoot.cjs <this folder>
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const out = process.argv[2];
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1200, height: 900 } });
  for (const k of ['joint','paste','hoof','electro','rug','jacket','farrier','boots']) {
    await p.goto('file://' + path.join(__dirname, 'scene.html') + '?p=' + k);
    await p.waitForTimeout(600);
    await p.screenshot({ path: path.join(out, k + '.jpg'), type: 'jpeg', quality: 86 });
  }
  await b.close();
})();
