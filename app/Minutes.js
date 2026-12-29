// 出場時間の計算。順番は、人が入れた時間 → 連絡の時刻 → 標準の時間。
// TRMと御殿場Cupは長さが決まっているので、本や前後半の長さは連絡の時刻から測らない(途中の交代の時刻は使う)。

// 標準の長さ(分)。half は前半・後半それぞれ、game は「○本目」の1本。
// fixed は長さが決まっている。trm は途中出場を半分、時間の分からない途中交代も半分とみる。off は後半の途中交代を何分とみるか
function usualMinutes_(category) {
  var t = String(category || '').normalize('NFKC');
  if (/TRM/i.test(t)) return { half: 30, game: 30, fixed: true, trm: true };
  if (/御殿場/.test(t)) return { half: 30, game: 30, fixed: true, off: 20 };
  return { half: /ファイナル|選手権/.test(t) ? 40 : 35, game: 30 };
}

// 2つの連絡の間の分数。まとめて送られたときなど、試合の長さとしてありえなければ null
function lengthBetween_(a, b) {
  var n = minutesBetween_(a, b);
  return n >= 10 && n <= 60 ? n : null;
}

// 始まりと終わりの連絡がほとんど同時なら、試合のあとにまとめて送ったもの。途中の交代の時刻も当てにならない
function sentLater_(a, b) {
  var n = minutesBetween_(a, b);
  return n !== null && n < 10;
}

// 試合1つ分。half は人が入れた長さ。one は「○本目」の1本を1試合にした記録。{minutes, parts, usual: 標準の時間を使ったか}
function timePlayed_(parsed, slots, events, half, usual, one) {
  var single = !!one && !!usual.trm && !parsed.games.length && slots.first !== undefined && slots.second === undefined;
  var got = parsed.games.length ? gameTimes_(parsed, slots, events, half, usual) : single ? oneGame_(parsed, slots, events, half, usual) : halfTimes_(parsed, slots, events, half, usual);
  var sure = !!got && got.parts.length > 0 && got.parts.indexOf(null) < 0;
  return { minutes: sure ? got.parts.reduce(function (a, b) { return a + b; }, 0) : null, parts: sure && !single ? got.parts : null, usual: sure && got.usual };
}

// TRMで、途中で代わった時刻が分からない本は、半分とみる
function guess_(t, len, usual) {
  return t === null && usual.trm ? Math.round(len / 2) : t;
}

// TRMの途中出場は、連絡の時刻によらず半分とする
function late_(started, events, usual) {
  return !!usual.trm && !started && events.some(function (e) { return e.type === 'IN'; });
}

// 後半の連絡がない1本だけの記録
function oneGame_(parsed, slots, events, half, usual) {
  var len = half || usual.game;
  var t = usual.trm && !slots.first ? null : runTime_(!!slots.first, len, events, function (e) {
    var n = sentLater_(parsed.firstAt, parsed.halfAt) ? null : minutesBetween_(parsed.firstAt, e.time);
    return n > 0 && n < len ? n : null;   // メンバーと同じ時刻の交代は、あとからまとめて書いたもの
  });
  return { parts: [guess_(t, len, usual)], usual: !half };
}

// 出入りを順に見て、出ていた分数を足す。at は、始まりから何分かを返す(分からなければ null)
function runTime_(on, len, events, at) {
  var total = 0, from = 0;
  for (var i = 0; i < events.length; i++) {
    var n = at(events[i]);
    if (n === null) return null;
    n = Math.max(0, Math.min(len, n));
    if (events[i].type === 'OUT' && on) { total += n - from; on = false; }
    if (events[i].type === 'IN' && !on) { from = n; on = true; }
  }
  return total + (on ? len - from : 0);
}

function halfTimes_(parsed, slots, events, half, usual) {
  if (slots.second === undefined) return null;   // 後半の連絡がまだない
  var first = lengthBetween_(parsed.firstAt, parsed.halfAt), second = lengthBetween_(parsed.secondAt, parsed.endAt);
  // メンバーの連絡が開始よりずっと前か後なら、同じ長さのはずの後半に合わせる
  if (first && second && !parsed.kickoff && Math.abs(first - second) > 10) first = second;
  var line = usual.fixed ? [null, null] : [first || second, second || first], used = false;
  var late = [sentLater_(parsed.firstAt, parsed.halfAt), sentLater_(parsed.secondAt, parsed.endAt)];
  var parts = [slots.first, slots.second].map(function (slot, k) {
    var mine = events.filter(function (e) { return e.half === (k ? 'second' : 'first'); });
    var len = half || line[k] || usual.half, t = late_(slot, mine, usual) ? null : runTime_(!!slot, len, mine, function (e) {
      if (k && usual.off && e.type === 'OUT') return usual.off;
      if (late[k]) return null;
      var gap = k ? minutesBetween_(parsed.secondAt, e.time) : minutesBetween_(e.time, parsed.halfAt);
      return gap === null ? null : k ? gap : len - gap;
    });
    t = guess_(t, len, usual);
    if (!half && !line[k] && t) used = true;
    return t;
  });
  return { parts: parts, usual: used };
}

// 「○本目」の試合。長さが決まっていない本で分からないものは、同じ日のほかの本の平均、それもなければ標準とみる
function gameTimes_(parsed, slots, events, half, usual) {
  var known = parsed.games.map(function (g) { return lengthBetween_(g.at, g.endAt); }).filter(Boolean), used = false;
  var mean = known.length ? Math.round(known.reduce(function (a, b) { return a + b; }, 0) / known.length) : null;
  var parts = [];
  parsed.games.forEach(function (g) {
    var mine = events.filter(function (e) { return e.half === g.key; });
    if (!slots[g.key] && !mine.length && !slots[g.key + 'a']) return;
    var len = half || (usual.fixed ? usual.game : lengthBetween_(g.at, g.endAt) || mean || usual.game);
    if (!half && (usual.fixed || !mean)) used = true;
    var t = usual.trm && !slots[g.key] ? null : runTime_(!!slots[g.key], len, mine, function (e) { return sentLater_(g.at, g.endAt) ? null : minutesBetween_(g.at, e.time); });
    parts.push(guess_(t, len, usual));
  });
  return { parts: parts, usual: used };
}

// 昔の記録の「フル出場」「3本目、4本目」など。いつ代わったか分からない書き方が1つでもあれば null。
// TRMは途中の本を半分、時間の書いていない記録は1本とみる。御殿場Cupの「後半途中交代」は、後半を off 分とみる
function minutesOf_(text, category) {
  var u = usualMinutes_(category), t = String(text || '').normalize('NFKC').trim();
  if (u.trm && (!t || t === '不明')) return u.game;
  if (!t || /[~〜～]/.test(t)) return null;
  if (u.off && /^後半の?途中で?交代$/.test(t)) return u.half + u.off;
  var parts = t.replace(/(本目|本半|出場|前半|後半)(?=\d+本|前半|後半)/g, '$1 ').split(/[、,\s]+/).filter(Boolean).map(function (x) {
    var m;
    if (/^フル(出場)?$/.test(x)) return u.half * 2;
    if (/^(前半|後半)$/.test(x)) return u.half;
    if (/^\d本目$/.test(x)) return u.game;
    if ((m = x.match(/^(\d)本半$/))) return u.game * m[1] + u.game / 2;
    if ((m = x.match(/^\d本目(?:残り)?(\d{1,2})分(?:くらい|のみ|だけ)$/))) return Number(m[1]);
    if ((m = x.match(/^\d本目残り(\d{1,2})分$/))) return Number(m[1]);
    if ((m = x.match(/^\d本目(\d{1,2})分から$/))) return Math.max(0, u.game - m[1]);
    if (u.trm && /^(\d本目途中(まで|から|で.*)?|途中出場)$/.test(x)) return u.game / 2;
    if (u.trm && (m = x.match(/^(\d)回出場$/))) return u.game * m[1];
    return null;
  });
  return parts.indexOf(null) < 0 ? parts.reduce(function (a, b) { return a + b; }, 0) : null;
}
