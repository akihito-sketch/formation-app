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
  return {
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
  return rest.filter(function (n) {
    if (!free.length) return true;
    map[free.shift()] = { number: n, guessed: true };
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
  var n = cur && isGk(cur.number) ? cur.number : gks[0];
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
  fill_(added, free, map, placer_(players, slots));
  keeper_(map, numbers, players);
  return toList_(map, slots);
}

function onField_(list) {
  return list.filter(function (a) { return a.number; }).map(function (a) { return a.number; });
}

function buildStages_(parsed, players, slots) {
  var stages = { first: placeFirst_(parsed.first, players, slots) };
  var run = function (from, half) {
    return parsed.subs.filter(function (s) { return s.half === half; }).reduce(function (cur, s) {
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
