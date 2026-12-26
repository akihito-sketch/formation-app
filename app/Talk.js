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
    if (m.date !== t.date) return false;
    var q = parseMessage_(m.text);
    return (!q.firstAt || !p.firstAt || q.firstAt === p.firstAt) && q.first.join() === p.first.join() && nameKey_(q.opponent) === nameKey_(p.opponent);
  })[0];
  if (!had) return { state: 'new', id: '' };
  var old = key(had.text);
  var more = t.text.split('\n').some(function (l) { return old.indexOf(key(l.replace(/^\d{1,2}:\d{2}\s+\S+\s/, ''))) < 0; });
  return { state: more ? 'more' : 'same', id: had.id };
}

function apiTalk_(text) {
  var list = talkMatches_(talkMessages_(text));
  return list.slice(0, 200).map(function (t) { var s = talkState_(book_(), t); t.state = s.state; t.id = s.id; return t; });
}
