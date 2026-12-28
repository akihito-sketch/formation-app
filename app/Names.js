// 中継の文面を、名簿の背番号だけの文面に読み替える。シートには触らない。
// 対象は、名前(漢字・ひらがな・カタカナ)と、公式戦で渡される別の番号。

var VARIANTS_ = { '髙': '高', '﨑': '崎', '濵': '浜', '濱': '浜', '邊': '辺', '邉': '辺', '齋': '斎', '齊': '斉', '澤': '沢', '廣': '広', '嶋': '島', '眞': '真', '惠': '恵', '櫻': '桜', '國': '国' };
var SKIP_ = '-';   // 「選手ではない」と選んだ言葉

function nameKey_(s) {
  return String(s || '').normalize('NFKC').replace(/\s/g, '').toLowerCase()
    .replace(/[ァ-ヶ]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0x60); })
    .replace(/./g, function (c) { return VARIANTS_[c] || c; });
}

// 名前から選手を探す。sure は、名字・名前・氏名のどれかと完全に一致したか。
function nameIndex_(players) {
  var list = players.map(function (p) {
    var forms = [p.name, p.kana].map(function (s) {
      return { full: nameKey_(s), parts: String(s || '').normalize('NFKC').trim().split(/\s+/).map(nameKey_) };
    }).filter(function (f) { return f.full; });
    return { number: p.number, grade: (String(p.grade).normalize('NFKC').match(/[1-3]/) || [''])[0], forms: forms };
  });
  return function (token) {
    var key = nameKey_(token).replace(/(さん|ちゃん|くん|選手)$/, '');
    var g = key.match(/^(\D+)([1-3])$/);   // 「山田③」のような学年つき
    if (g) key = g[1];
    var pick = function (test) {
      return unique_(list.filter(function (p) { return (!g || p.grade === g[2]) && p.forms.some(test); }).map(function (p) { return p.number; }));
    };
    if (!key || /^[\d\W_]+$/.test(key.replace(/[^\x00-\x7f]/g, 'x'))) return { hits: [], sure: false };
    var hits = pick(function (f) { return f.full === key || f.parts.indexOf(key) >= 0; });
    if (hits.length) return { hits: hits, sure: true };
    return { hits: key.length < 2 ? [] : pick(function (f) { return f.full.indexOf(key) === 0; }), sure: false };
  };
}

// opts: official=番号は公式戦の番号, map={'番号:5': '58'}(人が選んだ答え), memory=前の試合の答え
function translate_(text, players, opts) {
  opts = opts || {};
  var map = opts.map || {};
  var memory = opts.memory || {};
  var find = nameIndex_(players);
  var has = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
  var need = {};
  var used = {};
  var listed = false;

  var info = function (token) {
    var digits = /^\d{1,3}$/.test(token);
    var key = digits ? '番号:' + Number(token) : '名前:' + nameKey_(token);
    var f = digits ? { hits: [], sure: false } : find(token);
    return { token: token, digits: digits, key: key, hits: f.hits, sure: f.sure, known: digits || f.hits.length > 0 || has(map, key) || has(memory, key) };
  };
  var resolve = function (t) {
    if (t.digits && !opts.official) return String(Number(t.token));
    if (has(map, t.key)) { used[t.key] = map[t.key]; return map[t.key] === SKIP_ ? '' : map[t.key]; }
    if (t.sure && t.hits.length === 1) return t.hits[0];
    if (!need[t.key]) {
      var before = memory[t.key];
      var ok = before === SKIP_ || players.some(function (p) { return p.number === before; });
      need[t.key] = { key: t.key, token: t.token, official: t.digits, hits: t.hits, pick: ok ? before : t.hits.length === 1 ? t.hits[0] : '' };
    }
    return '';
  };
  // 「.」で区切り、氏名として読めなければ空白でも区切る
  var tokens = function (s) {
    var out = [];
    s.split(/[.\/:→()\[\]!?]+/).forEach(function (part) {
      part = part.trim();
      if (!part) return;
      var whole = info(part);
      if (whole.known) out.push(whole);
      else part.split(/\s+/).forEach(function (w) { out.push(info(w.replace(/^(\d{1,3})番?$/, '$1'))); });
    });
    return out;
  };
  var join = function (ts) { return ts.map(resolve).filter(Boolean).join('.'); };
  var knownCount = function (ts) { return ts.filter(function (t) { return t.known; }).length; };
  var needsWork = function (ts) { return ts.some(function (t) { return !t.digits || opts.official; }); };

  var lines = normalizeText_(text).split('\n').map(function (raw) {
    var line = raw.trim();
    if (!line || /^\d{4}[\/.\-年]\d{1,2}[\/.\-月]\d{1,2}/.test(line) || /送信を取り消しました/.test(line)) return raw;

    // 時刻と連絡者は読み替えない。連絡者の名字が選手と同じことがあるため
    var body = line;
    var m = line.match(/^\d{1,2}:\d{2}\s+/);
    if (m) {
      body = line.slice(m[0].length);
      var tab = raw.split('\t');
      if (tab.length > 2) body = tab.slice(2).join(' ').trim();
      else if (!/^(in|out|得点|ゴール|前半|後半|試合|ハーフ|\d)/i.test(body) && !/^\S*\./.test(body)) {
        if (!/\s/.test(body)) return raw;
        body = body.replace(/^\S+\s+/, '');
      }
    }
    var head = line.slice(0, line.length - body.length);

    if (/(^|[^a-z])(in|out)([^a-z]|$)/i.test(body)) {
      var parts = body.split(/(?:^|[^a-z])(in|out)(?=[^a-z]|$)/i);
      var text = '';
      var changed = false;
      for (var i = 1; i < parts.length; i += 2) {
        var ts = tokens(parts[i + 1]);
        if (needsWork(ts)) changed = true;
        text += (text ? ' ' : '') + parts[i] + ' ' + join(ts);
      }
      return changed ? head + text : raw;
    }

    var goal = body.match(/^(.*?)(?:得点|ゴール)(?:者)?(.*)$/);
    if (goal) {
      // 「得点28 CKからヘッド」は番号だけを使う。オウンゴールや、だれか分からない得点は選手に付けない
      if (/オウンゴール|得点じゃない/.test(body) || /^[\s:]*(不明|練習|体験|\(?\?)/.test(goal[2]) || (!opts.official && /^[\s:.]*\d{1,2}(?![\d.]|\s*\.)/.test(goal[2]))) return raw;
      var clean = function (s) { return s.split(/アシスト/)[0].replace(/\d{1,2}\s*[-‐−–ー]\s*\d{1,2}/g, ' '); };
      var after = tokens(clean(goal[2]));
      var ga = after.filter(function (t) { return t.known; });
      if (!ga.length) ga = tokens(clean(goal[1])).filter(function (t) { return t.known; }).slice(-1);
      if (!ga.length) ga = after.filter(function (t) { return /[ぁ-ヿ一-鿿]/.test(t.token); }).slice(0, 1);
      if (!ga.length || !needsWork(ga)) return raw;
      var scorers = join(ga);
      return scorers ? head + '得点 ' + scorers : '';
    }

    if (/前半終了|ハーフタイム|試合終了|後半終了/.test(body)) return raw;

    // 見出しのあとに続くメンバー。「vs」の相手の名前は読み替えない
    var lead = body.match(/^(.*?(?:前半|後半|[1-9]本目)(?:開始|スタメン|メンバー)?)\s*(.*)$/) || body.match(/^(.*?(?:vs\.?|対)\s*\S+)\s*(.*)$/i);
    var rest = lead ? lead[2] : body;
    var list = tokens(rest);
    if (!list.length) return raw;
    var known = knownCount(list);
    var looksList = known > list.length / 2 || (!listed && !lead && /\./.test(rest) && list.length >= 3);
    if (!looksList || (lead && list.length < 2)) return raw;
    listed = true;
    if (!needsWork(list)) return raw;
    return head + (lead ? lead[1] + '\n' : '') + join(list);
  });
  return { text: lines.join('\n'), used: used, need: Object.keys(need).map(function (k) { return need[k]; }) };
}
