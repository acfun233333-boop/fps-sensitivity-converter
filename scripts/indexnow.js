const HOST = 'acfun233333-boop.github.io';
const KEY = 'f4c8a9e2b7d14036958e2a1c6f3b0d94';
const BASE = `https://${HOST}/fps-sensitivity-converter/`;
const PATHS = [
  '', 'zh/', 'ja/', 'es/', 'pt/',
  'valorant-to-cs2-sensitivity.html', 'cs2-to-valorant-sensitivity.html',
  'valorant-to-apex-sensitivity.html', 'valorant-to-roblox-sensitivity.html',
  'edpi-calculator-valorant-cs2.html', 'cm-per-360-calculator.html'
];
const payload = { host: HOST, key: KEY, keyLocation: `${BASE}${KEY}.txt`, urlList: PATHS.map(p => BASE + p) };
fetch('https://api.indexnow.org/indexnow', {
  method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' }, body: JSON.stringify(payload)
}).then(r => console.log('IndexNow HTTP', r.status)).catch(e => { console.error(e); process.exit(1); });
