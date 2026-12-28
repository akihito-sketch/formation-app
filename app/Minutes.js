// 出場時間の計算。順番は、人が入れた時間 → 連絡の時刻 → 標準の時間。

// 標準の長さ(分)。half は前半・後半それぞれ、game は「○本目」の1本
function usualMinutes_(category) {
  var t = String(category || '').normalize('NFKC');
  if (/TRM/i.test(t)) return { half: 30, game: 30 };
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

// 試合1つ分。half は人が入れた長さ。{minutes, parts, usual: 標準の時間を使ったか}
function timePlayed_(parsed, slots, events, half, usual) {
  var got = parsed.games.length ? gameTimes_(parsed, slots, events, half, usual.game) : halfTimes_(parsed, slots, events, half, usual.half);
  var sure = !!got && got.parts.length > 0 && got.parts.indexOf(null) < 0;
  return { minutes: sure ? got.parts.reduce(function (a, b) { return a + b; }, 0) : null, parts: sure ? got.parts : null, usual: sure && got.usual };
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
  var line = [first || second, second || first], used = false;
  var late = [sentLater_(parsed.firstAt, parsed.halfAt), sentLater_(parsed.secondAt, parsed.endAt)];
  var parts = [slots.first, slots.second].map(function (slot, k) {
    var mine = events.filter(function (e) { return e.half === (k ? 'second' : 'first'); });
    var len = half || line[k] || usual, t = runTime_(!!slot, len, mine, function (e) {
      if (late[k]) return null;
      var gap = k ? minutesBetween_(parsed.secondAt, e.time) : minutesBetween_(e.time, parsed.halfAt);
      return gap === null ? null : k ? gap : len - gap;
    });
    if (!half && !line[k] && t) used = true;
    return t;
  });
  return { parts: parts, usual: used };
}

// 「○本目」の試合。長さの分からない本は、同じ日のほかの本の平均、それもなければ標準とみる
function gameTimes_(parsed, slots, events, half, usual) {
  var known = parsed.games.map(function (g) { return lengthBetween_(g.at, g.endAt); }).filter(Boolean), used = false;
  var mean = known.length ? Math.round(known.reduce(function (a, b) { return a + b; }, 0) / known.length) : null;
  var parts = [];
  parsed.games.forEach(function (g) {
    var mine = events.filter(function (e) { return e.half === g.key; });
    if (!slots[g.key] && !mine.length && !slots[g.key + 'a']) return;
    var len = half || lengthBetween_(g.at, g.endAt) || mean || usual;
    if (!half && !mean) used = true;
    parts.push(runTime_(!!slots[g.key], len, mine, function (e) { return sentLater_(g.at, g.endAt) ? null : minutesBetween_(g.at, e.time); }));
  });
  return { parts: parts, usual: used };
}

// 昔の記録の「フル出場」「3本目、4本目」など。いつ代わったか分からない書き方が1つでもあれば null
function minutesOf_(text, category) {
  var u = usualMinutes_(category), t = String(text || '').normalize('NFKC').trim();
  if (!t || /[~〜～]/.test(t)) return null;
  var parts = t.replace(/(本目|本半|出場|前半|後半)(?=\d+本|前半|後半)/g, '$1 ').split(/[、,\s]+/).filter(Boolean).map(function (x) {
    var m;
    if (/^フル(出場)?$/.test(x)) return u.half * 2;
    if (/^(前半|後半)$/.test(x)) return u.half;
    if (/^\d本目$/.test(x)) return u.game;
    if ((m = x.match(/^(\d)本半$/))) return u.game * m[1] + u.game / 2;
    if ((m = x.match(/^\d本目(?:残り)?(\d{1,2})分(?:くらい|のみ|だけ)$/))) return Number(m[1]);
    if ((m = x.match(/^\d本目残り(\d{1,2})分$/))) return Number(m[1]);
    if ((m = x.match(/^\d本目(\d{1,2})分から$/))) return Math.max(0, u.game - m[1]);
    return null;
  });
  return parts.indexOf(null) < 0 ? parts.reduce(function (a, b) { return a + b; }, 0) : null;
}
