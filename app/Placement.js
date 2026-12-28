// 自動配置。配置は [{slotId, number, guessed}] で、番号が空なら空き枠。

// ポジション名に合う枠。「左CB」は1枠、「CB」なら左右どちらも候補になる。
function slotsFor_(position, slots) {
  var p = String(position || '').normalize('NFKC').trim().toUpperCase();
  if (!p) return [];
  var norm = function (s) { return String(s).normalize('NFKC').trim().toUpperCase(); };
  var exact = slots.filter(function (s) { return norm(s.id) === p || norm(s.name) === p; });
  var hit = exact.length ? exact : slots.filter(function (s) { return norm(s.name).indexOf(p) >= 0; });
  return hit.map(function (s) { return s.id; });
}

function placer_(players, slots) {
  var byNumber = {};
  players.forEach(function (p) { byNumber[p.number] = p; });
  var at = {};
  slots.forEach(function (s) { at[s.id] = s; });
  return {
    // 空いている枠のうち、本来の位置にいちばん近い枠
    near: function (n, free) {
      var home = at[this.saved(n)[0] || this.basic(n)[0]];
      if (!home || home.id === 'GK') return free[0];
      var far = function (id) { var dx = at[id].x - home.x, dy = at[id].y - home.y; return dx * dx + dy * dy; };
      return free.filter(function (id) { return id !== 'GK'; }).sort(function (a, b) { return far(a) - far(b); })[0] || free[0];
    },
    saved: function (n) { return byNumber[n] ? slotsFor_(byNumber[n].saved, slots) : []; },
    basic: function (n) { return byNumber[n] ? slotsFor_(byNumber[n].basic, slots) : []; }
  };
}

// numbers を free の枠に置き、map(slotId → {number, guessed}) に書き込む
function fill_(numbers, free, map, pos) {
  var rest = numbers.slice();
  free = free.slice();
  [pos.saved, pos.basic].forEach(function (want) {
    rest = rest.filter(function (n) {
      var id = want(n).filter(function (s) { return free.indexOf(s) >= 0; })[0];
      if (!id) return true;
      free.splice(free.indexOf(id), 1);
      map[id] = { number: n, guessed: false };
      return false;
    });
  });
  // GKの枠には、位置の分からない人を先に当てる。いなければ最後に回し、フィールドの選手がGKに見えないようにする
  var known = function (n) { return pos.saved(n).length || pos.basic(n).length; };
  var gk = free.indexOf('GK'), who = rest.filter(function (n) { return !known(n); })[0];
  if (gk >= 0) {
    free.splice(gk, 1);
    if (who) { map.GK = { number: who, guessed: true }; rest.splice(rest.indexOf(who), 1); }
    else free.push('GK');
  }
  return rest.filter(function (n) {
    if (!free.length) return true;
    var id = pos.near(n, free);
    free.splice(free.indexOf(id), 1);
    map[id] = { number: n, guessed: true };
    return false;
  });
}

// 名簿の区分がGKの選手(位置を手で登録した人はその登録)がいれば、GKの枠に入れる。枠にいた人とは入れ替える。2人以上いるときは、いまGKの人、いなければ先に書かれた人を仮に置く
function keeper_(map, numbers, players) {
  var isGk = function (n) {
    return players.some(function (p) { return p.number === n && String(p.saved || p.line || '').toUpperCase() === 'GK'; });
  };
  var gks = numbers.filter(isGk), cur = map.GK;
  if (!gks.length) {   // 名簿のGKがいない。名簿にない番号の人がいれば、その人を仮に置く。画面では「選手名不明」になる
    var out = function (n) { return !players.some(function (p) { return p.number === n; }); };
    isGk = out; gks = numbers.filter(out);
    if (!gks.length) { if (cur) map.GK = { number: cur.number, guessed: true }; return; }
  }
  var n = gks.indexOf(String(GUEST_)) >= 0 ? String(GUEST_) : cur && isGk(cur.number) ? cur.number : gks[0];
  var from = Object.keys(map).filter(function (id) { return map[id].number === n; })[0];
  if (!from) return;
  if (from !== 'GK') {
    if (cur) map[from] = { number: cur.number, guessed: true }; else delete map[from];
  }
  map.GK = { number: n, guessed: gks.length > 1 || isGk === out };
}

function toList_(map, slots) {
  return slots.map(function (s) {
    var m = map[s.id];
    return { slotId: s.id, number: m ? m.number : '', guessed: !!(m && m.guessed) };
  });
}

function placeFirst_(numbers, players, slots) {
  var map = {};
  fill_(numbers, slots.map(function (s) { return s.id; }), map, placer_(players, slots));
  keeper_(map, numbers, players);
  return toList_(map, slots);
}

// 直前の配置を引き継ぐ。outOrder は出た選手の書かれた順。
function carryOver_(prev, numbers, outOrder, players, slots) {
  var map = {};
  var slotOf = {};
  prev.forEach(function (a) {
    if (!a.number) return;
    slotOf[a.number] = a.slotId;
    if (numbers.indexOf(a.number) >= 0) map[a.slotId] = { number: a.number, guessed: a.guessed };
  });
  var free = unique_((outOrder || []).map(function (n) { return slotOf[n]; })
    .concat(slots.map(function (s) { return s.id; })))
    .filter(function (id) { return id && !map[id]; });
  var added = numbers.filter(function (n) { return !slotOf[n]; });
  var pos = placer_(players, slots);
  // 下がった人が書かれていないと枠が足りない。入った人を、本来の位置にいた人と仮に替える
  fill_(added, free, map, pos).forEach(function (n) {
    var ids = Object.keys(map).filter(function (id) { return added.indexOf(map[id].number) < 0; });
    if (ids.length) map[pos.near(n, ids)] = { number: n, guessed: true };
  });
  keeper_(map, numbers, players);
  return toList_(map, slots);
}

function onField_(list) {
  return list.filter(function (a) { return a.number; }).map(function (a) { return a.number; });
}

// inとoutが別の連絡で届いた交代を、人数が合うところまで1つにまとめる
function pairSubs_(subs) {
  var out = [], cur = null;
  subs.forEach(function (s) {
    cur = !cur ? { in: s.in, out: s.out } : {
      in: cur.in.filter(function (n) { return s.out.indexOf(n) < 0; }).concat(s.in),
      out: cur.out.filter(function (n) { return s.in.indexOf(n) < 0; }).concat(s.out)
    };
    if (cur.in.length === cur.out.length) { out.push(cur); cur = null; }
  });
  return cur ? out.concat(cur) : out;
}

function buildStages_(parsed, players, slots) {
  if (parsed.games && parsed.games.length) {   // 本ごとの図と、その本の中で交代があったときの図
    var out = {}, last = null;
    parsed.games.forEach(function (g) {
      var subs = parsed.subs.filter(function (s) { return s.half === g.key; });
      last = out[g.key] = last && g.same ? carryOver_(last, g.list, [], players, slots) : placeFirst_(g.list, players, slots);
      if (subs.length) last = out[g.key + 'a'] = pairSubs_(subs).reduce(function (cur, s) { return carryOver_(cur, applySub_(onField_(cur), s), s.out, players, slots); }, last);
    });
    return out;
  }
  var stages = { first: placeFirst_(parsed.first, players, slots) };
  var run = function (from, half) {
    return pairSubs_(parsed.subs.filter(function (s) { return s.half === half; })).reduce(function (cur, s) {
      return carryOver_(cur, applySub_(onField_(cur), s), s.out, players, slots);
    }, from);
  };
  var has = function (half) { return parsed.subs.some(function (s) { return s.half === half; }); };

  var last = run(stages.first, 'first');
  if (parsed.hasSecond) {
    stages.second = parsed.second.length ? carryOver_(last, parsed.second, [], players, slots) : last;
    if (has('second')) stages.after = run(stages.second, 'second');
  } else if (parsed.subs.length) {
    stages.after = run(last, 'second');
  }
  return stages;
}
