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

// 背番号が並ぶ行だけの番号。金額や口座番号、日時の入った案内を、メンバーの連絡とまちがえないようにする
function squad_(t) {
  var out = [];
  t.split('\n').forEach(function (line) {
    var parts = line.replace(/\d{1,2}:\d{2}/g, ' ').replace(/\d+\s*[-‐−–ー]\s*\d+/g, ' ').replace(/^.*?(vs|[^\d\s.]{2,})[^\d.]*(?=(\d{1,2}[\s.]+){6})/i, '').split(/[\s.]+/).filter(Boolean);
    var nums = parts.filter(function (x) { return /^\d{1,2}\D{0,3}$/.test(x); });
    if (nums.length * 2 > parts.length) out = out.concat(nums.map(function (x) { return String(parseInt(x, 10)); }));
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
    var numbers = squad_(t).length;
    var vs = /(^|[^a-z])vs[^a-z]|(^|\s)対\s*\S/i.test(t + ' ');
    var lineup = numbers >= 7 || t.length < 200 && !/https?:/.test(t) && t.split(/[\s.]+/).length >= 9 && /スタメン|メンバー|前半|vs/i.test(t);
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

// 注目選手が出ている試合か
function hasMine_(book, t, focus) {
  var year = focus.years[yearOf_(t.date)], mine = year ? year.number : focus.number;
  var cup = mine && cupFor_(book, t.date, t.text), map = cup && cup.map;
  return !!mine && numbers_(parseMessage_(t.text), true).some(function (n) { return (map ? map[n] : n) === String(mine); });
}

// 履歴のうち、注目選手が出ていてまだの試合を limit 試合まで登録する。残りがあれば true
function talkMine_(book, limit) {
  return talkRows_(book).length ? apiTalk_('', limit, null, true).rest > 0 : false;
}

// 自動で登録してよいかを、書き込む前に確かめる。{hold: 理由} か {old: 結びつける過去の記録} を返す
function talkCheck_(book, t, list, focus) {
  if (t.text.indexOf(CUT_) >= 0) return { hold: 'LINEの通知が途中で切れています。「中身を見る・直す」で文を貼ってください' };
  var players = playersFor_(book, t.date);
  if (t.state !== 'more') {
    if (!t.opponent && !t.title) return { hold: '相手が書かれていません' };
    var cup = cupFor_(book, t.date, t.text);
    if (cup && cup.many) return { hold: cupMany_(cup.many) };
    var r = translate_(t.text, players, { official: !!cup, map: cup ? cupKeys_(cup.map) : {}, memory: readMemory_(book, readMatches_(book), t.date) });
    if (r.need.length) return { hold: cup ? '大会の番号にない番号や、決められない名前があります' : '名簿だけでは決められない名前があります' };
    var p = parseMessage_(r.text);
    if (!p.first.length) return { hold: 'メンバーを読み取れません' };
    buildStages_(p, players, readSlots_(book));
    // 2けたまでは、練習参加生などがいるとみて取り込む。3けたは、番号の間の点が抜けてつながったもの
    var joined = unknownNumbers_(p, players).filter(function (n) { return n.length > 2 && !isGuest_(n); });
    if (joined.length) return { hold: '番号がつながっています: ' + joined.join(', ') + '。「中身を見る・直す」で区切ってください' };
    // 注目選手の試合は、書きまちがいで1、2人ずれていても作り、気になる所は試合情報の画面に出す
    var lists = p.games.length ? p.games.map(function (g) { return g.list; }) : [p.first].concat(p.second.length ? [p.second] : []);
    var near = hasMine_(book, t, focus) && lists.every(function (l) { return l.length >= 9 && l.length <= 12; });
    var bad = near ? '' : p.warnings.filter(function (w) { return !/飛ばしました|引き継ぎました/.test(w); })[0];
    if (bad) return { hold: bad };
    // 公式戦の番号は若い番号だけになる。別の選手で登録しないよう、人に確かめてもらう
    if (!cup && numbers_(p).every(function (n) { return Number(n) <= 30; })) return { hold: '公式戦の番号かもしれません' };
  }
  // 同じ日の過去の記録と二重に数えない。注目選手が出ていない試合は、過去の記録とは別のもの
  if (!hasMine_(book, t, focus)) {
    // 「○本目」の練習試合は数が多く、すべて入れると起動が遅くなるため、選んだものだけにする
    return t.state === 'new' && parseMessage_(t.text).games.length ? { hold: '注目する選手が出ていない練習試合です。「試合情報作成」で入れられます' } : {};
  }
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
  return talkPut_(book, talkName_(text, file), found, false).id;
}

var CUT_ = '(通知はここまで)';   // 通知が途中で切れていた印。人が貼り直すまで登録しない

// 1つの履歴に入れる。note は、通知から組み立てたもの。{id, dates: 変わった日付} を返す
function talkPut_(book, name, found, note) {
  var sheet = sheet_(book, 'talks'), same = function (x) { return String(x).replace(/\s/g, ''); };
  var had = talkRows_(book).filter(function (r) { return same(r['名前']) === same(name); });
  var id = had.length ? had[0]['履歴ID'] : 'T' + newId_(), now = nowText_(), add = [], dates = [];
  var min = function (t) { return Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)); };
  found.forEach(function (t) {
    var lines = t.text.split('\n'), key = t.time + lines[0].replace(/\s/g, '').slice(0, 40);
    var day = had.filter(function (x) { return x['日付'] === t.date; });
    var r = day.filter(function (x) { return x['鍵'] === key; })[0] ||
      day.filter(function (x) { return (note || x['出所']) && Math.abs(min(x['時刻']) - min(t.time)) <= 3; })[0];   // 通知の時刻は少しずれる
    if (!r) {
      add.push([id, had.length ? had[0]['名前'] : name, now, t.date, t.time, t.text, String(lines.length), key, talkState_(book, t).id, '', note ? '通知' : '']);
      dates.push(t.date);
      return;
    }
    var next = r['文面'];
    if (r['出所'] === '通知') next = t.text;                              // 通知だけで作った文は、新しいほうに入れ替える
    else if (note || r['出所']) next = talkJoin_(r['文面'], t.text);      // 直した文や履歴の文には、無い連絡だけを足す
    else if (lines.length > (Number(r['行数']) || lines.length)) next = r['文面'] + '\n' + lines.slice(Number(r['行数'])).join('\n');
    if (r['出所'] === '通知' && !note) setCell_(sheet, r, '出所', '');
    if (next === r['文面']) return;
    setCell_(sheet, r, '文面', next);
    setCell_(sheet, r, '行数', String(lines.length));
    dates.push(t.date);
  });
  append_(sheet, add);
  if (had.length && (dates.length || !note)) setCell_(sheet, had[0], '受信日時', now);
  return { id: id, dates: dates };
}

// text にあって old に無い連絡(前の最後より後のもの)を、後ろに足す
function talkJoin_(old, text) {
  var split = function (s) { return s.split(/\n(?=\d{2}:\d{2} )/).map(function (x) { return { at: Number(x.slice(0, 2)) * 60 + Number(x.slice(3, 5)), text: x, body: x.replace(/^\d{2}:\d{2} (\S+ )?/, '').replace(/\s/g, '') }; }); };
  var had = split(old), last = Math.max.apply(null, had.map(function (x) { return x.at || 0; }));
  return [old].concat(split(text).filter(function (x) {
    var cut = x.body.indexOf(CUT_) >= 0, body = cut ? x.body.replace(CUT_, '').replace(/(…|\.{3,})$/, '') : x.body;
    // 切れた連絡は、人が貼り直した文に始まりが同じものがあれば、もう直っている
    return x.at >= last && !had.some(function (h) { return (cut ? h.body.indexOf(body) === 0 : h.body === body) && Math.abs(h.at - x.at) <= 2; });
  }).map(function (x) { return x.text; })).join('\n');
}

// 届いた通知を試合ごとにまとめて LINE履歴 に入れる。{talks: [{id, dates}], bad: 人が貼り直す試合の数} を返す
function apiTalkNotes_() {
  var book = book_(), by = {}, out = [];
  if (!book.getSheetByName(SHEETS_.notes.name)) return { talks: [] };
  var rows = rows_(book, 'notes');
  rows.forEach(function (r) {
    var body = r['文面'], who = '', m = body.match(/^([^\n::]{1,30}?)\s*[::]\s+([\s\S]+)$/);
    if (m && !/得点|失点|ゴール|前半|後半|本目|vs|🆚|メンバー|スタメン|交代|^\s*(in|out|イン|アウト)/i.test(m[1])) { who = m[1].replace(/\s+/g, ''); body = m[2]; }
    if (r['状態'] === '途中') body += '\n' + CUT_;
    var g = r['グループ'] || 'LINEの通知';
    (by[g] = by[g] || []).push({ date: r['受信日時'].slice(0, 10), time: r['受信日時'].slice(11, 16), who: who, tab: true, body: body });
  });
  Object.keys(by).forEach(function (g) {
    var found = talkMatches_(by[g]).reverse();
    if (!found.length) return;
    var p = talkPut_(book, g, found, true);
    if (p.dates.length) out.push(p);
  });
  // 試合の途中で消さないよう、2日たったものから片づける
  var limit = new Date(Date.now() + 9 * 3600000 - 2 * 86400000).toISOString().slice(0, 10);
  rows.filter(function (r) { return r['受信日時'].slice(0, 10) < limit; }).reverse().forEach(function (r) { sheet_(book, 'notes').deleteRow(r._row); });
  return { talks: out };
}

function talkList_(book, id, dates) {
  return talkRows_(book, id).filter(function (r) { return !dates || dates.indexOf(r['日付']) >= 0; }).map(function (r) {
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
    if (r['文面'].indexOf(CUT_) >= 0) return;   // 貼り直しが要る
    if (r['試合ID']) t.done++; else if (r['状態'] === '除外') t.skip++;
  });
  return out.sort(function (a, b) { return a.at < b.at ? 1 : -1; });
}

// いつもの背番号(大会の番号で書かれていれば、その番号)だとだれになるか。登録してよいかを人が見て決めるため
function talkNames_(book, t) {
  var by = {}, p = parseMessage_(t.text), cup = cupFor_(book, t.date, t.text);
  playersFor_(book, t.date).forEach(function (x) { by[x.number] = x.name; });
  if (cup && cup.map) {
    var usual = by; by = {};
    Object.keys(cup.map).forEach(function (no) { by[no] = usual[cup.map[no]]; });
    t.cup = cup.cup.name;
  }
  return (p.games.length ? p.games.map(function (g) { return [g.label, g.list]; }) : [['前半', p.first], ['後半', p.second]]).filter(function (x) { return x[1].length; }).map(function (x) {
    return { label: x[0], list: x[1].map(function (n) { return { number: n, name: by[n] || '' }; }) };
  });
}

// 古い順に limit 試合ずつ登録する。確かでない試合は登録せず、理由を hold に入れて返す
function apiTalk_(id, limit, dates, mine) {
  var book = book_(), made = [], added = 0, rest = 0;
  var focus = focus_(book, readPast_(book));
  var list = talkList_(book, id, dates);
  list.slice().reverse().forEach(function (t) {
    if (t.id && t.row['試合ID'] !== t.id && limit) setCell_(sheet_(book, 'talks'), t.row, '試合ID', t.id);
    if (t.skip) { t.hold = t.state === 'new' ? '取り込まない' : ''; if (t.state !== 'same') return; }
    if (t.state === 'same' || (mine && !hasMine_(book, t, focus))) return;
    var c = talkCheck_(book, t, list, focus);
    if (c.hold) { t.hold = c.hold; return; }
    if (made.length + added >= (limit || 0)) { rest++; return; }
    var v = apiCreate_(t.text, t.date, t.state === 'more' ? { replace: t.id } : { old: c.old });
    if (v.need) { t.hold = '続きに、決められない番号や名前があります'; return; }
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
  if (text.indexOf(CUT_) >= 0) throw new Error('「' + CUT_ + '」の所に、LINEの文の続きを貼ってから押してください');
  var c = t.id ? {} : talkCheck_(book, t, list, focus_(book, readPast_(book)));
  var v = apiCreate_(text, date, { official: opts.official, cup: opts.cup, map: opts.map, replace: t.id, old: c.old });
  if (v.need) return v;
  var r = talkRow_(book, id, date, key), sheet = sheet_(book, 'talks');
  if (r['文面'] !== text) { setCell_(sheet, r, '文面', text); if (r['出所'] === '通知') setCell_(sheet, r, '出所', '直し'); }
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
