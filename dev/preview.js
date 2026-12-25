// 手元で画面を確認する: npm run preview(データは終了すると消える)
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), port = process.env.PORT || 8787;
const gas = require('./fake-gas')();
gas.setup();
if (process.env.TODAY) gas.today_ = () => process.env.TODAY;
gas.props.EDIT_KEY = 'preview-edit';
gas.props.VIEW_KEY = 'preview-view';
gas.call('apiImportCsv', fs.readFileSync(path.join(__dirname, 'players.sample.csv'), 'utf8'));
const TYPES = { '/index.html': 'text/html; charset=utf-8', '/sw.js': 'text/javascript', '/manifest.json': 'application/json', '/icon-192.png': 'image/png', '/icon-512.png': 'image/png', '/apple-touch-icon.png': 'image/png' };
http.createServer((req, res) => {
  if (req.method === 'POST') {
    let body = '';
    req.on('data', c => { body += c; }).on('end', () => res.end(gas.doPost({ postData: { contents: body } }).text));
    return;
  }
  const file = req.url === '/' ? '/index.html' : req.url;
  if (!TYPES[file]) { res.statusCode = 404; return res.end(); }
  res.setHeader('content-type', TYPES[file]);
  let data = fs.readFileSync(root + file);
  if (file === '/index.html') data = data.toString().replace(/const API_URL = '.*?';/, "const API_URL = '/api';");
  res.end(data);
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}  合言葉: preview-edit / preview-view`));
