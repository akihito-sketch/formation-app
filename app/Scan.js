// グループ分けの表の写真から、枠・グループの列・名前を読む。すべて端末の中で行い、画像はどこにも送らない。
// 文字を読む部品(scan/)は、使うときだけ読み込む。

// 罫線に囲まれた横長の枠を探す。少し傾いた写真でも、囲まれていれば見つかる
function scanCells_(px, w, h) {
  var n = w * h, gray = new Float32Array(n), sum = new Float64Array((w + 1) * (h + 1));
  var x, y, i;
  for (i = 0; i < n; i++) gray[i] = Math.min(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]) * 0.3 + (px[i * 4] + px[i * 4 + 1] + px[i * 4 + 2]) * 0.7 / 3;
  for (y = 0; y < h; y++) for (x = 0, i = 0; x < w; x++) { i += gray[y * w + x]; sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + i; }
  // 薄い線は途切れるので、しきい値を変えて何度か探し、新しく見つかった枠を足す
  var cells = [], stack = new Int32Array(n);
  [0.86, 0.91, 0.95].forEach(function (level) {
    scanPass_(gray, sum, w, h, level, stack).forEach(function (c) {
      var mx = c.x + c.w / 2, my = c.y + c.h / 2;
      if (!cells.some(function (o) { return mx > o.x && mx < o.x + o.w && my > o.y && my < o.y + o.h; })) cells.push(c);
    });
  });
  return cells;
}

function scanPass_(gray, sum, w, h, level, stack) {
  var n = w * h, x, y, i, cells = [];
  var r = Math.max(6, Math.round(w / 110)), seen = new Uint8Array(n);   // 1 = 線や文字、見終わった場所
  for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
    var x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    var mean = (sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
    var here = x && y && x < w - 1 && y < h - 1 ? (gray[y * w + x] * 2 + gray[y * w + x - 1] + gray[y * w + x + 1] + gray[(y - 1) * w + x] + gray[(y + 1) * w + x]) / 6 : 255;
    if (here < mean * level - 2) seen[y * w + x] = 1;
  }
  for (var s = 0; s < n; s++) {
    if (seen[s]) continue;
    var top = 0, area = 0, l = w, t = h, rr = 0, b = 0;
    stack[top++] = s; seen[s] = 1;
    while (top) {
      i = stack[--top]; x = i % w; y = (i - x) / w; area++;
      if (x < l) l = x; if (x > rr) rr = x; if (y < t) t = y; if (y > b) b = y;
      if (x && !seen[i - 1]) { seen[i - 1] = 1; stack[top++] = i - 1; }
      if (x < w - 1 && !seen[i + 1]) { seen[i + 1] = 1; stack[top++] = i + 1; }
      if (y && !seen[i - w]) { seen[i - w] = 1; stack[top++] = i - w; }
      if (y < h - 1 && !seen[i + w]) { seen[i + w] = 1; stack[top++] = i + w; }
    }
    var cw = rr - l + 1, ch = b - t + 1;
    if (ch > h / 120 && ch < h / 6 && cw > ch * 2.8 && cw < ch * 14 && area > cw * ch * 0.45) cells.push({ x: l, y: t, w: cw, h: ch });
  }
  return cells;
}

// 縦に並んだ同じ幅の枠を、1つの列にまとめる
function scanColumns_(cells) {
  var cols = [];
  cells.slice().sort(function (a, b) { return a.y - b.y; }).forEach(function (c) {
    var hit = cols.filter(function (col) {
      var p = col[col.length - 1];
      return Math.abs(p.x + p.w / 2 - c.x - c.w / 2) < p.w * 0.25 && Math.abs(p.w - c.w) < p.w * 0.3 && c.y > p.y + p.h * 0.5;
    })[0];
    if (hit) hit.push(c); else cols.push([c]);
  });
  cols = cols.filter(function (c) { return c.length > 2; });
  return cols.map(scanSplit_).map(scanFill_).sort(function (a, b) { return a[0].x - b[0].x; });
}

// 間の線が薄くて2段つながった枠を分ける
function scanSplit_(col) {
  var mid = col.map(function (c) { return c.h; }).sort(function (a, b) { return a - b; })[col.length >> 1], out = [];
  col.forEach(function (c) {
    var n = c.h > mid * 1.6 ? Math.round(c.h / mid) : 1;
    for (var k = 0; k < n; k++) out.push({ x: c.x, y: Math.round(c.y + c.h * k / n), w: c.w, h: Math.round(c.h / n) });
  });
  return out;
}

function scanBetween_(a, b, t) {
  var f = function (k) { return Math.round(a[k] + (b[k] - a[k]) * t); };
  return { x: f('x'), y: f('y'), w: f('w'), h: f('h') };
}

// 見落とした枠を、上下の間隔から補う
function scanFill_(col) {
  var pitch = scanPitch_(col), out = [col[0]];
  for (var i = 1; i < col.length; i++) {
    var gap = Math.round((col[i].y - col[i - 1].y) / pitch);
    for (var k = 1; k < gap; k++) out.push(scanBetween_(col[i - 1], col[i], k / gap));
    out.push(col[i]);
  }
  return out;
}
function scanPitch_(col) {
  return col.slice(1).map(function (c, i) { return c.y - col[i].y; }).sort(function (a, b) { return a - b; })[(col.length - 1) >> 1] || col[0].h;
}

// 読んだ文字から、表の日付を決める。「/」は「7」と読まれやすいので、日付として成り立つ読み方が1つだけなら採る。
// 年がなければ、today までで一番近い年にする。決められなければ ''
function scanDate_(text, today) {
  var found = {}, t = String(text || '').normalize('NFKC').replace(/[\s|]/g, '').replace(/[年月.\-・]/g, '/').replace(/[日,]+$/, '');
  var add = function (y, m, d) {
    var at = new Date(Date.UTC(y, m - 1, d));
    if (at.getUTCMonth() === m - 1 && at.getUTCDate() === Number(d)) found[at.toISOString().slice(0, 10)] = 1;
  };
  var full = t.match(/20\d\d[\/7]\d[\d\/]*/), short = t.match(/^\D*(\d{1,2})\/(\d{1,2})\D*$/);
  if (full) {
    for (var a = 1; a < 3; a++) for (var b = 1; b < 3; b++) {
      var r = full[0].match(new RegExp('^(20\\d\\d)[/7]([1-9]\\d{' + (a - 1) + '}|0\\d)[/7]([1-9]\\d{' + (b - 1) + '}|0\\d)$'));
      if (r) add(r[1], Number(r[2]), Number(r[3]));
    }
  } else if (short) {
    add(today.slice(0, 4), Number(short[1]), Number(short[2]));
    var one = Object.keys(found)[0];
    if (one > today) { found = {}; add(today.slice(0, 4) - 1, Number(short[1]), Number(short[2])); }
  }
  found = Object.keys(found);
  return found.length === 1 ? found[0] : '';
}

// 文字の近くの明るさと比べて、薄い罫線や影を白くし、文字だけを黒く残す
function scanClean_(px, w, h) {
  var step = 120, x, y, i;
  for (y = 0; y < h; y++) {
    var bg = [];
    for (x = 0; x < w; x += step) {
      var v = [];
      for (i = x; i < Math.min(w, x + step); i++) v.push(px[(y * w + i) * 4 + 1]);
      bg.push(v.sort(function (a, b) { return a - b; })[Math.floor(v.length * 0.85)] || 1);
    }
    for (x = 0; x < w; x++) {
      i = (y * w + x) * 4;
      px[i] = px[i + 1] = px[i + 2] = 255 * Math.min(1, Math.max(0, (px[i + 1] / bg[Math.floor(x / step)] - 0.5) / 0.4));
    }
  }
}

// 見出しの枠か。文字がグループの名前に近ければ、その名前を返す
function scanGroup_(text, groups) {
  var best = '', top = 0.6, t = scanFlat_(text).toLowerCase();
  groups.forEach(function (g) { var s = scanNear_(t, scanFlat_(g.name).toLowerCase()); if (s >= top) { top = s; best = g.name; } });
  return best;
}

// 見出しの地の色に近いグループ。白や灰色の地は、手がかりにしない
function scanTint_(bg, groups) {
  var max = Math.max(bg[0], bg[1], bg[2]), min = Math.min(bg[0], bg[1], bg[2]), best = '', top = 0.93;
  if (max - min < 25) return '';
  var way = function (c) { var hi = Math.max(c[0], c[1], c[2]), d = c.map(function (v) { return hi - v; }), n = Math.sqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2]); return n < 15 ? null : d.map(function (v) { return v / n; }); };
  var a = way(bg);
  groups.forEach(function (g) {
    var m = /^#(..)(..)(..)$/.exec(g.color || ''), b = m && way([parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)]);
    var s = b ? a[0] * b[0] + a[1] * b[1] + a[2] * b[2] : 0;
    if (s > top) { top = s; best = g.name; }
  });
  return best;
}

// 列ごとのグループを決める。表は左からグループの並び順で、1つの列には1つのグループ。
// heads は左の列から順に { text: 見出しの文字で分かったグループ, tint: 地の色で分かったグループ }。
// 見出しの分からない列は並び順で決める。2列だけの表は、1番目と3番目(間のグループがない時期)とみなす
function scanHeads_(heads, groups) {
  var names = groups.map(function (g) { return g.name; }), usual = heads.length === 2 && names.length > 2 ? [0, 2] : heads.map(function (h, i) { return i; });
  var best = null;
  var walk = function (i, from, score, got) {
    if (i === heads.length) { if (!best || score > best.score) best = { score: score, got: got }; return; }
    walk(i + 1, from, score, got.concat(''));   // どのグループでもない列
    for (var k = from; k < names.length; k++) {
      var h = heads[i], s = 1 + (h.text ? (h.text === names[k] ? 20 : -20) : 0) + (h.tint ? (h.tint === names[k] ? 6 : -6) : 0) + (usual[i] === k ? 0.5 : 0) + (i === 0 && k === 0 ? 3 : 0);
      walk(i + 1, k + 1, score + s, got.concat(names[k]));
    }
  };
  walk(0, 0, 0, []);
  return best.got;
}

// 枠の地の色と、文字の色が表す学年(青=3、赤=2、緑=1)
function scanColor_(px, w, c) {
  var r = [], g = [], b = [], x, y, i, m = Math.max(2, Math.round(c.h * 0.12));
  for (y = c.y + m; y < c.y + c.h - m; y++) for (x = c.x + m; x < c.x + c.w - m; x++) { i = (y * w + x) * 4; r.push(px[i]); g.push(px[i + 1]); b.push(px[i + 2]); }
  var mid = function (a) { return a.slice().sort(function (p, q) { return p - q; })[a.length >> 1]; };
  var bg = [mid(r), mid(g), mid(b)], d = [0, 0, 0], ink = 0;
  for (i = 0; i < r.length; i++) {
    var e = [bg[0] - r[i], bg[1] - g[i], bg[2] - b[i]];
    if (Math.max(e[0], e[1], e[2]) < 45) continue;
    ink++; d[0] += e[0]; d[1] += e[1]; d[2] += e[2];
  }
  var max = Math.max(d[0], d[1], d[2]), min = Math.min(d[0], d[1], d[2]), grade = '';
  if (max && (max - min) / max > 0.15) grade = d[0] === min ? '2' : d[1] === min ? '1' : '3';
  return { bg: bg, grade: grade, ink: ink / (r.length || 1) };
}

function scanFlat_(s) {
  return String(s || '').normalize('NFKC').replace(/[^\p{L}\p{N}々]/gu, '').replace(/[髙]/g, '高').replace(/[﨑嵜]/g, '崎').replace(/[澤]/g, '沢').replace(/[濵濱]/g, '浜').replace(/[ァ-ヶ]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 96); });
}

// 2つの文字列の近さ(0から1)。順番を保って一致した文字の割合
function scanNear_(a, b) {
  a = Array.from(a); b = Array.from(b);
  if (!a.length || !b.length) return 0;
  var row = new Array(b.length + 1).fill(0);
  a.forEach(function (c) {
    var old = 0;
    b.forEach(function (d, j) { var keep = row[j + 1]; row[j + 1] = c === d ? old + 1 : Math.max(row[j + 1], row[j]); old = keep; });
  });
  return 2 * row[b.length] / (a.length + b.length);
}

// 表の見出し(「名前」「ポジション」など)や番号だけの枠か。選手ではないので読み飛ばす
function scanTitle_(text) {
  var t = scanFlat_(text);
  return /^(名前|なまえ|氏名|選手名?|学年|番号|背番号|位置|ぽじしょん|備考|no|gk|df|mf|fw|\d+)$/i.test(t) || /^(名.|.前)$/.test(t);
}

// 列の中で、ピンクに塗られた枠(限定参加)
function scanPink_(cells) {
  var rate = function (c) { return c.bg[1] / Math.max(1, (c.bg[0] + c.bg[2]) / 2); };
  var all = cells.map(rate).sort(function (a, b) { return a - b; }), mid = all[all.length >> 1];
  return cells.map(function (c) { return rate(c) < mid * 0.95; });
}

// 読んだ枠を名簿の選手に割り当てる。近い組から決め、同じ選手は2度使わない
function scanMatch_(cells, players) {
  var pairs = [];
  cells.forEach(function (c, i) {
    var texts = (c.texts || [c.text]).map(scanFlat_);   // 読み直した分があれば、一番近いものを使う
    players.forEach(function (p, j) {
      var near = 0;
      texts.forEach(function (text) { near = Math.max(near, scanNear_(text, scanFlat_(p.name)), scanNear_(text, scanFlat_(p.kana))); });
      var num = c.number && p.number === c.number;
      if (near < 0.2 && !num) return;
      var grade = gradeOf_(p.grade);
      pairs.push({ i: i, j: j, s: near + (num ? 0.5 : 0) + (c.grade && grade ? (String(grade) === c.grade ? 0.15 : -0.2) : 0) });
    });
  });
  pairs.sort(function (a, b) { return b.s - a.s; });
  var usedCell = {}, usedPlayer = {}, out = cells.map(function () { return { player: null, sure: false }; });
  pairs.forEach(function (p) {
    if (usedCell[p.i] || usedPlayer[p.j] || p.s < 0.3) return;
    usedCell[p.i] = usedPlayer[p.j] = true;
    var rival = pairs.filter(function (q) { return q.i === p.i && q.j !== p.j; })[0];
    out[p.i] = { player: players[p.j], sure: p.s >= 0.5 && (!rival || p.s - rival.s >= 0.15), score: p.s };
  });
  return out;
}
