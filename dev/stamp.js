// 画面のファイルの中身から、sw.js の版の印を付ける
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const mark = () => {
  const h = require('crypto').createHash('sha256');
  ['index.html', 'manifest.json', ...fs.readdirSync(root + '/app').sort().map(f => 'app/' + f)].forEach(f => h.update(fs.readFileSync(path.join(root, f))));
  h.update(fs.readFileSync(root + '/sw.js', 'utf8').replace(/formation-[0-9a-f]+/, ''));
  return 'formation-' + h.digest('hex').slice(0, 10);
};
module.exports = mark;
if (require.main === module) {
  const f = root + '/sw.js';
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/formation-[0-9a-f]+/, mark()));
}
