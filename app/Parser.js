// 文面の解析。スプレッドシートには触らない。

function normalizeText_(text) {
  return String(text || '').normalize('NFKC').replace(/\r\n?/g, '\n').replace(/[。、,・]/g, '.')
    .replace(/🆚/g, ' vs ').replace(/(^|[\s\d.])アウト(?=[\s\d.]|$)/gm, '$1out').replace(/(^|[\s\d.])イン(?=[\s\d.]|$)/gm, '$1in').replace(/\bI\.N\b|(\d)I\.N\b/g, '$1in')
    // 「59アウト」「79.67 OUT」のように後ろに付く形を、前に付ける
    .replace(/^((?:\d{1,2}:\d{2}[^\S\n]+(?:[^\s\d]+[^\S\n]+)+)?)(\d{1,3}(?:[^\S\n]*\.[^\S\n]*\d{1,3}|[^\S\n]+\d{1,3})*)[^\S\n]*\.?[^\S\n]*(in|out)[^\S\n]*$/gim, '$1$3 $2');
}

function numbersIn_(s) {
  return (s.match(/\d{1,3}/g) || []).map(function (n) { return String(Number(n)); });
}

// 送り主の名前には空白が入ることがある。同じ人の行の先頭で共通する語を名前とみなす。
// 返り値は、最初の語 → 名前全体の語の並び
function senders_(text) {
  var found = {};
  normalizeText_(text).split('\n').forEach(function (raw) {
    var t = raw.trim().match(/^\d{1,2}:\d{2}\s+(.*)$/);
    if (!t || /送信を取り消しました/.test(t[1])) return;
    var words = t[1].split(/\s+/);
    var end = words.findIndex(function (w, i) { return i > 0 && (i > 2 || /\d|前半|後半|試合|得点|ゴール|交代|開始|終了|スタメン|メンバー|^(in|out|vs|対|TRM)/i.test(w)); });
    if (end > 0) words = words.slice(0, end);
    var had = Object.prototype.hasOwnProperty.call(found, words[0]) ? found[words[0]] : null;
    if (!had) { found[words[0]] = { words: words, lines: 1 }; return; }
    had.lines++;
    var n = 0;
    while (n < had.words.length && had.words[n] === words[n]) n++;
    had.words = had.words.slice(0, n);
  });
  var out = {};
  // 1行しかなければ、名前の続きか試合名かは分からないので、最初の語だけにする
  Object.keys(found).forEach(function (k) { out[k] = found[k].lines > 1 ? found[k].words : [k]; });
  return out;
}

// 前の版で保存した試合名に残っている、送り主の下の名前を外す
function cleanTitle_(title, text) {
  var all = senders_(text);
  Object.keys(all).forEach(function (k) {
    var rest = all[k].slice(1).join(' ');
    if (rest && (title + ' ').indexOf(rest + ' ') === 0) title = title.slice(rest.length).trim();
  });
  return title;
}

function parseMessage_(text) {
  var senders = senders_(text);
  var r = {
    date: '', title: '', opponent: '', halfScore: '',
    first: [], second: [], hasSecond: false, firstAt: '', kickoff: false, halfAt: '', secondAt: '', endAt: '', subs: [], goals: [], warnings: []
  };
  var LIST = '\\d{1,3}(?:\\s*\\.\\s*\\d{1,3})*\\s*\\.?';
  var SWAP = '\\d{1,3}(?:[\\s.]+\\d{1,3}(?!\\d*\\s*分))*\\s*\\.?';   // 交代は「10 46」と空けて書くこともある
  var state = 'start';   // start / first / half / second / end
  var target = null;     // 番号だけの行を足す先
  var sub = null;
  var time = '';

  normalizeText_(text).split('\n').forEach(function (raw) {
    var line = raw.trim();
    if (!line) return;

    var d = line.match(/^(\d{4})[\/.\-年](\d{1,2})[\/.\-月](\d{1,2})/);
    if (d) {
      r.date = d[1] + '-' + ('0' + d[2]).slice(-2) + '-' + ('0' + d[3]).slice(-2);
      return;
    }

    var t = line.match(/^(\d{1,2}:\d{2})\s+(.*)$/);
    var body = line;
    if (t) {
      time = t[1];
      target = null;
      sub = null;
      body = t[2];
    }
    if (/送信を取り消しました/.test(body)) return;
    if (state === 'start' || state === 'first') {
      // 「前半開始」の時刻があればそれを、なければ最初のメンバーの連絡の時刻を、前半の始まりとみなす
      if (/前半開始|試合開始|キックオフ/.test(body)) { r.firstAt = time; r.kickoff = true; }
      else if (!r.firstAt) r.firstAt = time;
    }

    // 番号だけの行
    if (new RegExp('^' + LIST + '$').test(body)) {
      if (target) push_(target, body);
      else if (state === 'start' || state === 'first') { state = 'first'; target = r.first; push_(target, body); }
      else if (state === 'second' && !r.second.length) { target = r.second; push_(target, body); }
      else r.warnings.push('どこの番号か分からない行を飛ばしました: ' + body);
      return;
    }

    // 交代
    var inM = body.match(new RegExp('(?:^|[^a-z])in[\\s:.]*(' + SWAP + ')', 'i'));
    var outM = body.match(new RegExp('(?:^|[^a-z])out[\\s:.]*(' + SWAP + ')', 'i'));
    if (inM || outM) {
      if (!sub || (inM && sub.in.length) || (outM && sub.out.length)) {
        sub = { time: time, half: state === 'second' || state === 'end' ? 'second' : 'first', in: [], out: [] };
        r.subs.push(sub);
      }
      if (inM) { push_(sub.in, inM[1]); target = sub.in; }
      if (outM) { push_(sub.out, outM[1]); target = sub.out; }
      if (inM && outM && body.search(/out/i) < body.search(/(^|[^a-z])in/i)) target = sub.in;
      return;
    }

    // 得点
    var g = body.match(new RegExp('(?:得点|ゴール)\\s*(?:者|PK)?[\\s:]*(' + LIST + ')')) ||
            body.match(/(\d{1,3})\s*番?\s*(?:得点|ゴール)/);
    if (g) {
      numbersIn_(g[1]).forEach(function (n) { r.goals.push({ time: time, number: n }); });
      target = null;
      return;
    }

    var score = body.match(/(\d{1,2})\s*[-‐−–ー]\s*(\d{1,2})/);
    if (/前半終了|ハーフタイム/.test(body)) {
      state = 'half';
      r.halfAt = time;
      target = null;
      if (score) r.halfScore = score[1] + '-' + score[2];
      return;
    }
    if (/試合終了|後半終了/.test(body) || (state === 'second' && /(^|\s)終了/.test(body))) { r.endAt = time; state = 'end'; target = null; return; }

    // 行末に番号の並びが続く場合もある
    var tail = body.match(/(?:^|\s)(\d{1,3}(?:\s*\.\s*\d{1,3})+\s*\.?)$/);
    if (/後半開始|後半スタメン|後半メンバー/.test(body)) {
      state = 'second';
      r.hasSecond = true;
      r.secondAt = time;
      target = r.second;
      if (tail) push_(target, tail[1]);
      return;
    }

    if (state === 'start') {
      var head = tail ? body.slice(0, tail.index).trim() : body;
      if (t) {   // 連絡者の名前を外す
        var words = head.split(/\s+/);
        head = words.slice((senders[words[0]] || [0]).length).join(' ');
      }
      head = head.replace(/前半(開始|スタメン|メンバー)?/, '').trim();
      var vs = head.match(/^(.*?)\s*(?:vs\.?|対)\s*(.+)$/i);
      if (vs) { r.title = vs[1].trim() || r.title; r.opponent = vs[2].trim(); }
      else if (head && !r.title) r.title = head;
      if (vs || tail || /前半/.test(body)) { state = 'first'; target = r.first; }
      if (tail) push_(r.first, tail[1]);
    }
  });

  checkLineup_('前半', r.first, r.warnings);
  if (r.second.length) checkLineup_('後半', r.second, r.warnings);
  else if (r.hasSecond) r.warnings.push('後半の番号がないため、前半の配置を引き継ぎました');
  r.first = unique_(r.first);
  r.second = unique_(r.second);
  checkSubs_(r);
  return r;
}

function push_(list, s) {
  numbersIn_(s).forEach(function (n) { list.push(n); });
}

function unique_(list) {
  return list.filter(function (n, i) { return list.indexOf(n) === i; });
}

function checkLineup_(label, list, warnings) {
  var u = unique_(list);
  var dup = unique_(list.filter(function (n, i) { return list.indexOf(n) !== i; }));
  if (dup.length) warnings.push(label + 'に同じ番号があります: ' + dup.join(', '));
  if (u.length !== 11) warnings.push(label + 'が11人ではありません(' + u.length + '人)');
}

function applySub_(field, sub) {
  return unique_(field.filter(function (n) { return sub.out.indexOf(n) < 0; }).concat(sub.in));
}

function checkSubs_(r) {
  var field = r.first;
  var inSecond = false;
  r.subs.forEach(function (s) {
    if (s.half === 'second' && !inSecond) {
      inSecond = true;
      if (r.second.length) field = r.second;
    }
    var label = '交代(' + (s.time || '時刻なし') + ')';
    if (s.in.length !== s.out.length) {
      r.warnings.push(label + 'の人数が合いません(in ' + s.in.length + '人 / out ' + s.out.length + '人)');
    }
    var absent = s.out.filter(function (n) { return field.indexOf(n) < 0; });
    var already = s.in.filter(function (n) { return field.indexOf(n) >= 0; });
    if (absent.length) r.warnings.push(label + 'のoutに出場していない番号があります: ' + absent.join(', '));
    if (already.length) r.warnings.push(label + 'のinにすでに出場中の番号があります: ' + already.join(', '));
    field = applySub_(field, s);
  });
}

function unknownNumbers_(r, players) {
  var known = {};
  players.forEach(function (p) { known[p.number] = true; });
  var all = r.first.concat(r.second, r.goals.map(function (g) { return g.number; }));
  r.subs.forEach(function (s) { all = all.concat(s.in, s.out); });
  return unique_(all).filter(function (n) { return !known[n]; });
}
