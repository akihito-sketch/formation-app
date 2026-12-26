// LINEの「トーク履歴を送信」で出したファイルから、試合の連絡だけを取り出す。端末の中だけで読み、試合以外の発言は保存しない。

// [{date, time, who, body}] にする。時刻は「19:42」と「午後07:42」、改行のある発言は「"」で囲まれる形と、そのまま続く形がある
function talkMessages_(text) {
  var out = [], date = '', last = null;
  String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n').forEach(function (line) {
    var d = line.match(/^(\d{4})[\/.](\d{1,2})[\/.](\d{1,2})\s*(\(.\)|（.）|.曜日)\s*$/);
    if (d) { date = isoDate_(d[1], d[2], d[3]); last = null; return; }
    var m = line.match(/^(午前|午後)?(\d{1,2}):(\d{2})[\t ](.*)$/);
    if (m && date && Number(m[2]) < 24 && Number(m[3]) < 60) {
      var h = Number(m[2]);
      if (m[1]) h = h % 12 + (m[1] === '午後' ? 12 : 0);
      var tab = line.indexOf('\t') >= 0, p = m[4].split('\t');
      last = { date: date, time: ('0' + h).slice(-2) + ':' + m[3], who: tab ? (p.length > 1 ? p[0].replace(/\s+/g, '') : '') : m[4].split(/\s/)[0], tab: tab, body: tab && p.length > 1 ? p.slice(1).join(' ') : m[4] };
      out.push(last);
    } else if (last) last.body += '\n' + line;
  });
  out.forEach(function (m) {
    m.body = m.body.replace(/\n+$/, '');
    if (/^"[\s\S]*\n[\s\S]*"$/.test(m.body)) m.body = m.body.slice(1, -1).replace(/""/g, '"');
  });
  return out;
}

// 試合ごとに分けて [{date, time, text, title, opponent}] を新しい順に返す
function talkMatches_(messages) {
  var found = [], open = null;
  var min = function (t) { return Number(t.slice(0, 2)) * 60 + Number(t.slice(3)); };
  var close = function () { if (open && open.lineup) found.push(open); open = null; };
  messages.forEach(function (m) {
    if (/送信を取り消しました|^\[(写真|動画|スタンプ|アルバム|ノート|ボイスメッセージ|ファイル|位置情報)\]/.test(m.body)) return;
    var t = normalizeText_(m.body);
    var numbers = numbersIn_(t.replace(/\d{1,2}:\d{2}/g, '').replace(/\d+\s*[-‐−–ー]\s*\d+/g, '')).length;
    var vs = /(^|[^a-z])vs[^a-z]|(^|\s)対\s*\S/i.test(t + ' ');
    var lineup = numbers >= 7 || t.split(/[\s.]+/).length >= 9 && /スタメン|メンバー|前半|vs/i.test(t);
    if (open && (m.date !== open.date || min(m.time) - open.at > 90 || (!open.lineup && min(m.time) - open.at > 60))) close();
    if (vs && !/後半/.test(t) && (!open || !open.lineup || lineup || open.half)) close();   // 次の試合
    if (!open) {
      if (!vs && !lineup) return;
      open = { date: m.date, time: m.time, at: min(m.time), who: m.who, lines: [], lineup: false, half: false };
    }
    var event = /\d/.test(t) && /得点|ゴール|前半|後半|終了|交代|(^|[^a-z])(in|out)([^a-z]|$)/i.test(t);
    if (m.who !== open.who && !event && !lineup) return;   // 応援や返事は拾わない
    open.lines.push(m.time + ' ' + (m.tab && m.who ? m.who + ' ' : '') + m.body);
    open.at = min(m.time);
    if (lineup) open.lineup = true;
    if (/前半終了|ハーフタイム|後半開始/.test(t)) open.half = true;
    if (/試合終了|後半終了/.test(t) || (open.half && /(^|\s)終了/.test(t))) close();
  });
  close();
  return found.map(function (o) {
    var text = o.lines.join('\n'), p = parseMessage_(text);
    return { date: o.date, time: o.time, text: text, title: p.title, opponent: p.opponent };
  }).reverse();
}

// もう登録してある試合か。state は new / same(続きなし)/ more(続きあり)
function talkState_(book, t) {
  var key = function (s) { return normalizeText_(s).replace(/[\s.]/g, ''); };
  var p = parseMessage_(t.text);
  var had = readMatches_(book).filter(function (m) {
    if (t.id) return m.id === t.id;
    if (m.date !== t.date) return false;
    var q = parseMessage_(m.text);
    return (!q.firstAt || !p.firstAt || q.firstAt === p.firstAt) && q.first.join() === p.first.join() && nameKey_(q.opponent) === nameKey_(p.opponent);
  })[0];
  if (!had) return { state: 'new', id: '' };
  var old = key(had.text);
  var more = t.text.split('\n').some(function (l) { return old.indexOf(key(l.replace(/^\d{1,2}:\d{2}\s+\S+\s/, ''))) < 0; });
  return { state: more ? 'more' : 'same', id: had.id };
}

// 自動で登録してよいかを、書き込む前に確かめる。{hold: 理由} か {old: 結びつける過去の記録} を返す
function talkCheck_(book, t, list, focus) {
  var players = playersFor_(book, t.date);
  if (t.state !== 'more') {
    if (!t.opponent && !t.title) return { hold: '相手が書かれていません' };
    var r = translate_(t.text, players, { memory: readMemory_(book, readMatches_(book), t.date) });
    if (r.need.length) return { hold: '名簿だけでは決められない名前があります' };
    var p = parseMessage_(r.text);
    if (!p.first.length) return { hold: 'メンバーを読み取れません' };
    buildStages_(p, players, readSlots_(book));
    if (unknownNumbers_(p, players).length) return { hold: '名簿にない番号があります' };
    var bad = p.warnings.filter(function (w) { return !/飛ばしました|引き継ぎました/.test(w); })[0];
    if (bad) return { hold: bad };
    // 公式戦の番号は若い番号だけになる。別の選手で登録しないよう、人に確かめてもらう
    if (p.first.concat(p.second).every(function (n) { return Number(n) <= 30; })) return { hold: '公式戦の番号かもしれません' };
  }
  // 同じ日の過去の記録と二重に数えない。注目選手が出ていない試合は、過去の記録とは別のもの
  var year = focus.years[yearOf_(t.date)], mine = year ? year.number : focus.number;
  var all = parseMessage_(t.text);
  var inside = all.first.concat(all.second); all.subs.forEach(function (s) { inside = inside.concat(s.in); });
  if (!mine || inside.indexOf(String(mine)) < 0) return {};
  if (t.state !== 'new' || !book.getSheetByName(SHEETS_.old.name)) return {};
  var ref = function (r) { return { old: { id: '履歴' + r._row, date: r['日付'], title: r['相手'] } }; };
  var like = function (x, y) { var a = nameKey_(x), b = nameKey_(y); return !!a && !!b && (b.indexOf(a) >= 0 || a.indexOf(b) >= 0); };
  // 同じ日のほかの試合の分だと分かる記録は除く
  var others = readMatches_(book).concat(list.filter(function (x) { return x !== t; })).filter(function (x) { return x.date === t.date && !like(x.opponent, t.opponent); });
  var day = rows_(book, 'old').filter(function (r) {
    return r['日付'] === t.date && !r['試合ID'] && !others.some(function (x) { return like(x.opponent, r['相手']); });
  });
  if (!day.length) return {};
  var hit = day.filter(function (r) { return like(t.opponent, r['相手']); });
  if (hit.length === 1) return ref(hit[0]);
  var alone = list.filter(function (x) { return x.date === t.date; }).length === 1 && !readMatches_(book).some(function (m) { return m.date === t.date; });
  if (day.length === 1 && alone && /^(TRM|トレマ|練習試合)?$/i.test(String(day[0]['相手'] || '').normalize('NFKC').trim())) return ref(day[0]);
  return { hold: '過去の記録のどの試合か決められません(' + day.map(function (r) { return r['相手'] || '相手なし'; }).join('、') + ')' };
}

// 届いた履歴の名前(トークの名前)。同じトークは1つの履歴にまとめる
function talkName_(text, file) {
  var pick = function (x) { var m = String(x || '').replace(/^\uFEFF/, '').trim().match(/^\[LINE\]\s*(.+?)(とのトーク履歴|のトーク履歴|とのトーク|のトーク)?(\s*\(\d+\))?(\.txt)?$/); return m ? m[1].trim().slice(0, 80) : ''; };
  return pick(String(text || '').split('\n')[0]) || pick(file) || 'LINEの履歴';
}

function talkRows_(book, id) {
  return book.getSheetByName(SHEETS_.talks.name) ? rows_(book, 'talks').filter(function (r) { return !id || r['履歴ID'] === id; }) : [];
}

// 履歴に、試合の連絡だけを足す。前からある試合は、増えた行だけを足す(直した文は残る)
function apiTalkAdd_(text, file) {
  var book = book_();
  ensureSheets_(book);
  var found = talkMatches_(talkMessages_(text)).slice(0, 300).reverse();
  if (!found.length) throw new Error('メンバーの番号が書かれた試合の連絡が見つかりませんでした');
  var name = talkName_(text, file), sheet = sheet_(book, 'talks');
  var had = talkRows_(book).filter(function (r) { return r['名前'] === name; });
  var id = had.length ? had[0]['履歴ID'] : 'T' + newId_(), now = nowText_(), add = [];
  found.forEach(function (t) {
    var lines = t.text.split('\n'), key = t.time + lines[0].replace(/\s/g, '').slice(0, 40);
    var r = had.filter(function (x) { return x['日付'] === t.date && x['鍵'] === key; })[0];
    if (!r) { add.push([id, name, now, t.date, t.time, t.text, String(lines.length), key, talkState_(book, t).id, '']); return; }
    var n = Number(r['行数']) || lines.length;
    if (lines.length <= n) return;
    setCell_(sheet, r, '文面', r['文面'] + '\n' + lines.slice(n).join('\n'));
    setCell_(sheet, r, '行数', String(lines.length));
  });
  append_(sheet, add);
  if (had.length) setCell_(sheet, had[0], '受信日時', now);
  return id;
}

function talkList_(book, id) {
  return talkRows_(book, id).map(function (r) {
    var p = parseMessage_(r['文面']);
    var t = { row: r, key: r['鍵'], date: r['日付'], time: r['時刻'], text: r['文面'], title: p.title, opponent: p.opponent, id: r['試合ID'], skip: r['状態'] === '除外' };
    if (t.id && !readMatches_(book).some(function (m) { return m.id === t.id; })) t.id = '';
    var s = talkState_(book, t);
    t.state = s.state; t.id = s.id;
    return t;
  }).sort(function (a, b) { return a.date + a.time < b.date + b.time ? 1 : -1; });
}

// 画面に並べる履歴。中身を読まずに数だけ出す
function readTalks_(book) {
  var by = {}, out = [];
  talkRows_(book).forEach(function (r) {
    var t = by[r['履歴ID']];
    if (!t) out.push(t = by[r['履歴ID']] = { id: r['履歴ID'], name: r['名前'], at: '', total: 0, done: 0, skip: 0 });
    if (r['受信日時'] > t.at) t.at = r['受信日時'];
    t.total++;
    if (r['試合ID']) t.done++; else if (r['状態'] === '除外') t.skip++;
  });
  return out.sort(function (a, b) { return a.at < b.at ? 1 : -1; });
}

// いつもの背番号だとだれになるか。登録してよいかを人が見て決めるため
function talkNames_(book, t) {
  var by = {}, p = parseMessage_(t.text);
  playersFor_(book, t.date).forEach(function (x) { by[x.number] = x.name; });
  return [['前半', p.first], ['後半', p.second]].filter(function (x) { return x[1].length; }).map(function (x) {
    return { label: x[0], list: x[1].map(function (n) { return { number: n, name: by[n] || '' }; }) };
  });
}

// 古い順に limit 試合ずつ登録する。確かでない試合は登録せず、理由を hold に入れて返す
function apiTalk_(id, limit) {
  var book = book_(), made = [], added = 0, rest = 0;
  var focus = focus_(book, readPast_(book));
  var list = talkList_(book, id);
  list.slice().reverse().forEach(function (t) {
    if (t.id && t.row['試合ID'] !== t.id && limit) setCell_(sheet_(book, 'talks'), t.row, '試合ID', t.id);
    if (t.skip) { t.hold = t.state === 'new' ? '取り込まない' : ''; if (t.state !== 'same') return; }
    if (t.state === 'same') return;
    var c = talkCheck_(book, t, list, focus);
    if (c.hold) { t.hold = c.hold; return; }
    if (made.length + added >= (limit || 0)) { rest++; return; }
    var v = apiCreate_(t.text, t.date, t.state === 'more' ? { replace: t.id } : { old: c.old });
    if (t.state === 'more') added++; else made.push(v.match.id);
    t.state = 'same'; t.id = v.match.id;
    setCell_(sheet_(book, 'talks'), t.row, '試合ID', t.id);
  });
  list.forEach(function (t) { t.names = talkNames_(book, t); delete t.row; });
  return { list: list, made: made, added: added, rest: rest };
}

function talkRow_(book, id, date, key) {
  var r = talkRows_(book, id).filter(function (x) { return x['日付'] === date && x['鍵'] === key; })[0];
  if (!r) throw new Error('履歴が変わっています。開き直してください');
  return r;
}

// 1試合を、直した文で登録するか、登録し直す
function apiTalkMake_(id, date, key, text, opts) {
  opts = opts || {};
  var book = book_(), list = talkList_(book, id);
  var t = list.filter(function (x) { return x.date === date && x.key === key; })[0];
  if (!t) throw new Error('履歴が変わっています。開き直してください');
  text = String(text || '').trim();
  var c = t.id ? {} : talkCheck_(book, t, list, focus_(book, readPast_(book)));
  var v = apiCreate_(text, date, { official: opts.official, map: opts.map, replace: t.id, old: c.old });
  if (v.need) return v;
  var r = talkRow_(book, id, date, key), sheet = sheet_(book, 'talks');
  if (r['文面'] !== text) setCell_(sheet, r, '文面', text);
  setCell_(sheet, r, '試合ID', v.match.id);
  setCell_(sheet, r, '状態', '');
  return v;
}

function apiTalkSkip_(id, date, key, on) {
  var book = book_();
  setCell_(sheet_(book, 'talks'), talkRow_(book, id, date, key), '状態', on ? '除外' : '');
}

// 履歴だけを消す。登録した試合は残る
function apiTalkDrop_(id) {
  var book = book_();
  talkRows_(book, id).reverse().forEach(function (r) { sheet_(book, 'talks').deleteRow(r._row); });
}

// 履歴から登録した試合を取り消す。過去の記録は残る。もう自動では入れない
function apiTalkUndo_(ids) {
  var book = book_();
  (ids || []).forEach(function (id) {
    ['lineups', 'goals', 'readings', 'records', 'matches'].forEach(function (k) { dropRows_(book, k, id); });
    if (book.getSheetByName(SHEETS_.old.name)) rows_(book, 'old').filter(function (r) { return r['試合ID'] === id; }).forEach(function (r) { setCell_(sheet_(book, 'old'), r, '試合ID', ''); });
    talkRows_(book).filter(function (r) { return r['試合ID'] === id; }).forEach(function (r) {
      setCell_(sheet_(book, 'talks'), r, '試合ID', '');
      setCell_(sheet_(book, 'talks'), r, '状態', '除外');
    });
  });
}
