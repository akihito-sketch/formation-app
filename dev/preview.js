// 手元で画面を確認する: npm run preview(データは終了すると消える)
const http = require('http'), fs = require('fs'), path = require('path');
const gas = require('./fake-gas')();
gas.setup();
gas.call('apiImportCsv', fs.readFileSync(path.join(__dirname, 'players.sample.csv'), 'utf8'));
const shim = `<script>
const runner = (ok, ng) => new Proxy({}, { get: (_, k) =>
  k === 'withSuccessHandler' ? f => runner(f, ng) : k === 'withFailureHandler' ? f => runner(ok, f) :
  (...args) => fetch('/api', { method: 'POST', body: JSON.stringify({ fn: k, args }) }).then(r => r.json())
    .then(r => r.error ? ng(new Error(r.error)) : ok(r.value)) });
window.google = { script: { run: runner() } };
</script>`;
http.createServer((req, res) => {
  if (req.method !== 'POST') {
    res.setHeader('content-type', 'text/html; charset=utf-8');
    return res.end(fs.readFileSync(path.join(__dirname, '../src/index.html'), 'utf8')
      .replace('<head>', () => '<head><meta name="viewport" content="width=device-width, initial-scale=1">' + shim));
  }
  let body = '';
  req.on('data', c => { body += c; }).on('end', () => {
    let out;
    try {
      const { fn, args } = JSON.parse(body);
      if (!/^api[A-Z]\w*$/.test(fn)) throw new Error('呼べない関数です');
      out = { value: gas.call(fn, ...args) };
    } catch (e) { out = { error: e.message }; }
    res.end(JSON.stringify(out));
  });
}).listen(process.env.PORT || 8787, '127.0.0.1', () => console.log('http://localhost:' + (process.env.PORT || 8787)));
