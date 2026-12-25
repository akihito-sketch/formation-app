// 手元で画面を確認する: npm run preview(データは終了すると消える)。/?view で見るだけの人になる
const http = require('http'), fs = require('fs'), path = require('path');
const port = process.env.PORT || 8787;
const gas = require('./fake-gas')();
gas.setup();
gas.shared['viewer@example.com'] = 'view';
gas.call('apiImportCsv', fs.readFileSync(path.join(__dirname, 'players.sample.csv'), 'utf8'));
const shim = `<meta name="viewport" content="width=device-width, initial-scale=1"><script>
const runner = (ok, ng) => ({ withSuccessHandler: f => runner(f, ng), withFailureHandler: f => runner(ok, f),
  apiCall: (fn, args) => { fetch('/api' + location.search, { method: 'POST', body: JSON.stringify({ fn, args }) }).then(r => r.json())
    .then(r => r.error ? ng(new Error(r.error)) : ok(r.value)); } });
window.google = { script: { run: runner() } };
</script>`;
http.createServer((req, res) => {
  if (req.method !== 'POST') {
    res.setHeader('content-type', 'text/html; charset=utf-8');
    return res.end(fs.readFileSync(path.join(__dirname, '../gas/index.html'), 'utf8').replace('<head>', () => '<head>' + shim));
  }
  let body = '';
  req.on('data', c => { body += c; }).on('end', () => {
    let out;
    gas.as(req.url.includes('?view') ? 'viewer@example.com' : 'owner@example.com');
    try { const { fn, args } = JSON.parse(body); out = { value: gas.request(fn, ...args) }; } catch (e) { out = { error: e.message }; }
    res.end(JSON.stringify(out));
  });
}).listen(port, '127.0.0.1', () => console.log('http://localhost:' + port));
