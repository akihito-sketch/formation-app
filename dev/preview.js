// 手元で画面を確認する: npm run preview(データは終了すると消える)。/login で編集者、/login?view で見るだけ、/login?no で共有なしの人になる
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), port = process.env.PORT || 8787;
const g = require('./fake-gas')();
g.setup();
g.call('apiImportCsv', fs.readFileSync(process.env.ROSTER || path.join(__dirname, 'players.sample.csv'), 'utf8'));
if (process.env.SEED) { g.gas.SEED_ = JSON.parse(fs.readFileSync(process.env.SEED, 'utf8')); }
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', json: 'application/json', png: 'image/png', mp3: 'audio/mpeg', gz: 'application/octet-stream' };
if (process.env.BIG) g.gas.SpreadsheetApp.openById().insertSheet('関係ないタブ').v = Array.from({ length: 900 }, () => ['x'.repeat(8000)]);
http.createServer((req, res) => {
  const [url, q] = req.url.split('?');
  if (req.method === 'POST') {
    let body = '';
    req.on('data', c => { body += c; }).on('end', () => setTimeout(() => res.end(g.gas.doPost({ postData: { contents: body } }).text), Number(process.env.DELAY || 0)));
    return;
  }
  if (url === '/login') {
    const t = g.login(q === 'view' ? 'viewer@example.com' : q === 'no' ? 'stranger@example.com' : 'editor@example.com');
    res.setHeader('content-type', TYPES.html);
    return res.end(`<script>location.replace('/#t=${t}')</script>`);
  }
  const file = url === '/' ? '/index.html' : url;
  if (!/^\/(app\/\w+\.js|index\.html|sw\.js|manifest\.json|scan\/[\w.-]+|[\w-]+\.(png|mp3))$/.test(file) || !fs.existsSync(root + file)) { res.statusCode = 404; return res.end(); }
  res.setHeader('content-type', TYPES[file.split('.').pop()]);
  let data = fs.readFileSync(root + file);
  if (file === '/index.html') {
    data = data.toString().replace(/const LOGIN_URL = '.*?';/, "const LOGIN_URL = '/login';").replace(/const DATA_URL = '.*?';/, "const DATA_URL = '/api';");
    if (process.env.TODAY) data = data.replace('<script>\nconst $', () => `<script>\ntoday_ = () => '${process.env.TODAY}';\nconst $`);
  }
  res.end(data);
}).listen(port, '127.0.0.1', () => console.log('http://localhost:' + port + '/login'));
