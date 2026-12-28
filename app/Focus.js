// 注目選手の出場と活躍。編集者にだけ出す。閲覧者には、窓口がもとのシートを渡さない。

// 注目選手を名簿から探す。年度をまたぐと番号が別の人のものになるため、選手IDが決まっていればIDで探す。
function focusPerson_(people) {
  var id = setting_('FOCUS_ID');
  var number = num_(setting_('FOCUS_NUMBER'));
  return people.filter(function (p) { return id ? p.id === id : number && p.number === number; })[0] || null;
}

// 文面のうち、最初のメンバーより前。大会名だけ別の行に書かれていることがある
function headText_(text) {
  var lines = String(text || '').normalize('NFKC').split('\n');
  var i = lines.findIndex(function (l) { return (l.replace(/^\d{1,2}:\d{2}/, '').match(/\d+/g) || []).length >= 4; });
  return lines.slice(0, Math.max(0, i)).join('\n');
}

function minutesBetween_(a, b) {
  var m = function (t) { var x = String(t).split(':'); return Number(x[0]) * 60 + Number(x[1]); };
  return a && b ? Math.max(0, m(b) - m(a)) : null;
}

// slots は {first, second, after} の枠名。その区分がないときは undefined、出ていないときは ''。
function appearance_(parsed, slots, number, half) {
  if (parsed.games.length) return gamesPlayed_(parsed, slots, number, half);
  var events = [];
  parsed.subs.forEach(function (s) {
    if (s.out.indexOf(number) >= 0) events.push({ type: 'OUT', time: s.time, half: s.half });
    if (s.in.indexOf(number) >= 0) events.push({ type: 'IN', time: s.time, half: s.half });
  });
  var last = slots.after !== undefined ? slots.after : slots.second !== undefined ? slots.second : slots.first;
  var played = !!(slots.first || slots.second || slots.after || events.length);
  var status = '出場なし';
  if (slots.first) {
    var left = !last || slots.second === '' || events.some(function (e) { return e.type === 'OUT'; });
    status = left ? '先発・途中交代' : slots.second !== undefined || slots.after !== undefined ? 'フル出場' : '先発';
  } else if (played) status = '途中出場';

  var parts = played ? playedMinutes_(parsed, slots, events, half) : null;
  return { status: status, played: played, started: !!slots.first, events: events, minutes: parts && parts[0] + parts[1], parts: parts };
}

// 「○本目」の試合。出た本ごとに時間を足す。長さの分からない本は、同じ日のほかの本の平均とみる
function gamesPlayed_(parsed, slots, number, half) {
  var len = function (g) { var n = minutesBetween_(g.at, g.endAt); return n >= 10 && n <= 60 ? n : null; };
  var known = parsed.games.map(len).filter(Boolean);
  var usual = half || (known.length ? Math.round(known.reduce(function (a, b) { return a + b; }, 0) / known.length) : null);
  var events = [], parts = [], names = [], starts = 0;
  parsed.games.forEach(function (g) {
    var mine = [];
    parsed.subs.forEach(function (s) {
      if (s.half !== g.key) return;
      if (s.out.indexOf(number) >= 0) mine.push({ type: 'OUT', time: s.time, half: s.half });
      if (s.in.indexOf(number) >= 0) mine.push({ type: 'IN', time: s.time, half: s.half });
    });
    var on = !!slots[g.key];
    if (on) starts++;
    if (!on && !mine.length && !slots[g.key + 'a']) return;
    events = events.concat(mine);
    names.push(g.label);
    var all = half || len(g) || usual, total = 0, from = 0;
    if (all === null) { parts.push(null); return; }
    mine.forEach(function (e) {
      var at = Math.min(all, minutesBetween_(g.at, e.time) || 0);
      if (e.type === 'OUT' && on) { total += at - from; on = false; }
      if (e.type === 'IN' && !on) { from = at; on = true; }
    });
    parts.push(total + (on ? all - from : 0));
  });
  var played = names.length > 0, sure = played && parts.indexOf(null) < 0;
  var full = starts === parsed.games.length && !events.some(function (e) { return e.type === 'OUT'; });
  return {
    status: !played ? '出場なし' : full ? 'フル出場' : starts ? '出場' : '途中出場', played: played, started: !!slots[parsed.games[0].key], events: events,
    minutes: sure ? parts.reduce(function (a, b) { return a + b; }, 0) : null, parts: sure ? parts : null, partNames: names
  };
}

// 前半と後半の長さ。half(手で入れた長さ)がなければ連絡の時刻から出す。分からなければ null
function halfLengths_(parsed, half) {
  if (half) return [half, half];
  var ok = function (n) { return n >= 10 && n <= 60 ? n : null; };
  var second = ok(minutesBetween_(parsed.secondAt, parsed.endAt));
  var first = ok(minutesBetween_(parsed.firstAt, parsed.halfAt));
  // メンバーの連絡が開始よりずっと前か後なら、同じ長さのはずの後半に合わせる
  if (first && second && !parsed.kickoff && Math.abs(first - second) > 10) first = second;
  return [first || second, second || first];
}

// おおよその出場時間を [前半, 後半] の分数で返す。分からないときは null。
function playedMinutes_(parsed, slots, events, half) {
  if (slots.second === undefined) return null;   // 後半の連絡がまだない
  var len = halfLengths_(parsed, half);
  var run = function (on, k) {
    var total = 0, from = 0;
    var list = events.filter(function (e) { return e.half === (k ? 'second' : 'first'); });
    for (var i = 0; i < list.length; i++) {
      var gap = k ? minutesBetween_(parsed.secondAt, list[i].time) : minutesBetween_(list[i].time, parsed.halfAt);
      if (gap === null || (!k && len[0] === null)) return null;
      var at = Math.max(0, k ? gap : len[0] - gap);
      if (len[k] !== null) at = Math.min(len[k], at);
      if (list[i].type === 'OUT' && on) { total += at - from; on = false; }
      if (list[i].type === 'IN' && !on) { from = at; on = true; }
    }
    if (on && len[k] === null) return null;
    return total + (on ? len[k] - from : 0);
  };
  var a = run(!!slots.first, 0), b = run(!!slots.second, 1);
  return a === null || b === null ? null : [a, b];
}

function readRecords_(book) {
  return book.getSheetByName(SHEETS_.records.name) ? rows_(book, 'records') : [];
}

// 卒業した選手なら number は空で、名前と過去の試合だけが残る
function focus_(book, past) {
  var now = focusPerson_(readRoster_(book));
  var byYear = {};
  var last = null;
  Object.keys(past).sort().forEach(function (y) {
    byYear[y] = now && !now.id ? null : focusPerson_(past[y]);   // IDのない選手は切り替え後に入った人
    last = byYear[y] || last;
  });
  var who = now || last;
  if (!who) return { number: '', name: '', matches: [], years: {} };
  var personIn = function (m) {
    var y = yearOf_(m.date);
    return Object.prototype.hasOwnProperty.call(byYear, y) ? byYear[y] : now;
  };
  var numberIn = function (m) { var p = personIn(m); return p ? p.number : ''; };
  var names = {};
  readSlots_(book).forEach(function (s) { names[s.id] = s.name; });
  var lineups = {}, keyOf = {};
  Object.keys(STAGE_NAMES_).forEach(function (k) { keyOf[STAGE_NAMES_[k]] = k; });
  rows_(book, 'lineups').forEach(function (r) {
    var m = lineups[r['試合ID']] = lineups[r['試合ID']] || {};
    var key = keyOf[r['区分']];
    if (!key) return;
    if (m[key] === undefined) m[key] = {};
    if (num_(r['背番号'])) (m[key] = m[key] || {})[num_(r['背番号'])] = names[r['枠ID']] || r['枠ID'];
  });
  var goals = rows_(book, 'goals');
  var records = readRecords_(book);

  var matches = readMatches_(book).filter(numberIn).map(function (m) {
      var number = numberIn(m);
      var mine = function (x) { return x['試合ID'] === m.id && num_(x['背番号']) === number; };
      var slots = {};
      Object.keys(lineups[m.id] || {}).forEach(function (k) { slots[k] = lineups[m.id][k][number] || ''; });
      var r = records.filter(mine)[0] || {};
      var a = appearance_(parseMessage_(m.readable), slots, number, Number(r['ハーフの長さ']) || 0);
      var out = r['出場時間'] !== '' && r['出場時間'] !== undefined && Number(r['出場時間']) === 0;   // 0分と書いた試合は、番号があっても本人は出ていない
      if (out) { slots = {}; a = { status: '出場なし', played: false, started: false, events: [], minutes: null, parts: null }; }
      return {
        id: m.id, number: number, grade: String(gradeOf_(personIn(m).grade) || ''), date: m.date, title: m.title, opponent: m.opponent, category: category_(m.title + ' ' + m.opponent, true) || category_(headText_(m.readable), true),
        slots: slots, status: a.status, played: a.played, started: a.started, full: a.status === 'フル出場', events: a.events,
        minutes: r['出場時間'] ? Number(r['出場時間']) : a.minutes, estimated: !r['出場時間'], parts: r['出場時間'] ? null : a.parts, partNames: a.partNames,
        goals: out ? 0 : goals.filter(mine).length,
        half: r['ハーフの長さ'] || '', fixedMinutes: r['出場時間'] || '', assists: r['アシスト'] || '',
        rating: r['評価'] || '', good: r['良かったところ'] || '', next: r['次の課題'] || ''
      };
  });

  // 年度ごとの本人。名簿の画面で、その年に何年生かを出す
  var years = {};
  var mark = function (y, p) { if (p) years[y] = { number: p.number, name: p.name, grade: String(gradeOf_(p.grade) || '') }; };
  Object.keys(byYear).forEach(function (y) { mark(y, byYear[y]); });
  mark(rosterYear_(past), now);

  return {
    years: years,
    number: now ? now.number : '',
    name: who.name,
    grade: String(gradeOf_(who.grade) || ''),
    matches: matches.concat(readOld_(book, who, matches)).sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; })
  };
}

function apiSetFocus_(number) {
  var n = num_(number);
  if (!n) throw new Error('選手を選んでください');
  return withBook_(function (book) {
    var p = readPlayers_(book).filter(function (x) { return x.number === n; })[0];
    if (!p) throw new Error('選んだ選手が名簿にありません');
    saveSetting_('FOCUS_NUMBER', n);
    saveSetting_('FOCUS_ID', p.id);
    return load_(book, 'edit');
  });
}

function apiSaveRecord_(matchId, number, input) {
  var n = num_(number);
  input = input || {};
  var limit = function (h, max) {
    var v = String(input[h] || '').normalize('NFKC').trim();
    if (v && (!/^\d{1,3}$/.test(v) || Number(v) > max)) throw new Error(h + 'は0から' + max + 'の数字で入れてください');
    return v;
  };
  var v = { 'ハーフの長さ': limit('ハーフの長さ', 60), '出場時間': limit('出場時間', 150), 'アシスト': limit('アシスト', 30), '評価': limit('評価', 5) };
  ['良かったところ', '次の課題'].forEach(function (h) { v[h] = String(input[h] || '').trim().slice(0, 500); });

  return withBook_(function (book) {
    if (!n || !readMatches_(book).some(function (m) { return m.id === matchId; })) throw new Error('試合が見つかりません');
    if (!book.getSheetByName(SHEETS_.records.name)) ensureSheets_(book);
    var sheet = sheet_(book, 'records');
    var row = readRecords_(book).filter(function (r) { return r['試合ID'] === matchId && num_(r['背番号']) === n; })[0];
    if (row) Object.keys(v).forEach(function (h) { if (row[h] !== v[h]) setCell_(sheet, row, h, v[h]); });
    else {
      v['試合ID'] = matchId;
      v['背番号'] = n;
      append_(sheet, [header_(sheet).map(function (h) { return v[h] || ''; })]);
    }
    return load_(book, 'edit');
  });
}
