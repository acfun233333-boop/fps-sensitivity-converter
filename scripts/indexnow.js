const urls = [
  "https://acfun233333-boop.github.io/fps-sensitivity-converter/",
  "https://acfun233333-boop.github.io/fps-sensitivity-converter/zh/",
  "https://acfun233333-boop.github.io/fps-sensitivity-converter/ja/",
  "https://acfun233333-boop.github.io/fps-sensitivity-converter/es/",
  "https://acfun233333-boop.github.io/fps-sensitivity-converter/pt/",
  "https://acfun233333-boop.github.io/fps-sensitivity-converter/valorant-to-cs2-sensitivity.html",
  "https://acfun233333-boop.github.io/fps-sensitivity-converter/cs2-to-valorant-sensitivity.html",
  "https://acfun233333-boop.github.io/fps-sensitivity-converter/valorant-to-apex-sensitivity.html",
  "https://acfun233333-boop.github.io/fps-sensitivity-converter/valorant-to-roblox-sensitivity.html",
  "https://acfun233333-boop.github.io/fps-sensitivity-converter/edpi-calculator-valorant-cs2.html",
  "https://acfun233333-boop.github.io/fps-sensitivity-converter/cm-per-360-calculator.html"
];
fetch("https://api.indexnow.org/indexnow", {
  method: "POST",
  headers: { "Content-Type": "application/json; charset=utf-8" },
  body: JSON.stringify({
    host: "acfun233333-boop.github.io",
    key: "f4c8a9e2b7d14036958e2a1c6f3b0d94",
    keyLocation: "https://acfun233333-boop.github.io/fps-sensitivity-converter/f4c8a9e2b7d14036958e2a1c6f3b0d94.txt",
    urlList: urls
  })
}).then(r => console.log("IndexNow HTTP", r.status)).catch(e => { console.error(e); process.exit(1); });
