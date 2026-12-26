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
  const f = root + '/sw.js', page = root + '/index.html';
  const put = (file, re, to) => fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(re, to));
  if (!fs.readFileSync(f, 'utf8').includes("'" + mark() + "'")) {   // 中身が変わったときだけ、版の日時も進める
    const now = new Date(Date.now() + 9 * 3600e3).toISOString(), v = Number(now.slice(5, 7)) + '/' + Number(now.slice(8, 10)) + ' ' + now.slice(11, 16);
    put(f, /const V = '.*?'/, `const V = '${v}'`);
    put(page, /const VERSION = '.*?'/, `const VERSION = '${v}'`);
    put(f, /formation-[0-9a-f]+/, mark());
  }
}
