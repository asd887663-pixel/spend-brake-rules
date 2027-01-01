/*
 * 카드 이용내역 파일 읽기 (PDF, 엑셀 xlsx, 웹 표로 된 xls, CSV, 글).
 * 파일은 이 화면 안에서만 읽고 어디로도 보내지 않는다.
 * Statement.read(bytes, name) → { ym, rows:[{d,m,a,who?}], sum, total, ok, problem, file }
 */
var Statement = (function () {
  'use strict';

  /* ---------- 압축 풀기 ---------- */
  async function inflate(bytes, kind) {
    var ds = new DecompressionStream(kind), w = ds.writable.getWriter(), r = ds.readable.getReader(), out = [], n = 0;
    w.write(bytes).catch(function () { }); w.close().catch(function () { });
    try { for (; ;) { var x = await r.read(); if (x.done) break; out.push(x.value); n += x.value.length; } } catch (e) { if (!n) throw e; }
    var all = new Uint8Array(n), p = 0; out.forEach(function (c) { all.set(c, p); p += c.length; });
    return all;
  }
  function bin(b) { var s = ''; for (var i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); return s; }

  /* ---------- PDF ---------- */
  function Lex(s, p) { this.s = s; this.p = p || 0; }
  var WS = /[\x00\t\n\f\r ]/, DELIM = /[\x00\t\n\f\r ()<>\[\]{}\/%]/;
  Lex.prototype.skip = function () {
    for (; this.p < this.s.length;) { var c = this.s[this.p]; if (WS.test(c)) this.p++; else if (c === '%') { while (this.p < this.s.length && !/[\r\n]/.test(this.s[this.p])) this.p++; } else break; }
  };
  Lex.prototype.word = function () { var q = this.p; while (this.p < this.s.length && !DELIM.test(this.s[this.p])) this.p++; return this.s.slice(q, this.p); };
  // 값 하나. 연산자는 {op}, 끝은 undefined
  Lex.prototype.next = function () {
    this.skip(); var s = this.s, c = s[this.p], a, k, v; if (c === undefined) return undefined;
    if (c === '/') { this.p++; return '/' + this.word().replace(/#([0-9a-fA-F]{2})/g, function (_, h) { return String.fromCharCode(parseInt(h, 16)); }); }
    if (c === '<' && s[this.p + 1] === '<') {
      this.p += 2; a = {};
      for (; ;) { this.skip(); if (this.p >= s.length) return a; if (s[this.p] === '>') { this.p += 2; return a; } k = this.next(); v = this.next(); if (typeof k === 'string') a[k.slice(1)] = v; }
    }
    if (c === '<') { k = s.indexOf('>', this.p); if (k < 0) k = s.length; v = s.slice(this.p + 1, k).replace(/\s/g, ''); this.p = k + 1; if (v.length % 2) v += '0'; a = ''; for (k = 0; k < v.length; k += 2) a += String.fromCharCode(parseInt(v.substr(k, 2), 16)); return { str: a }; }
    if (c === '(') {
      var d = 1; a = ''; this.p++;
      for (; this.p < s.length; this.p++) {
        c = s[this.p];
        if (c === '\\') { c = s[++this.p]; var e = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' }[c]; if (e) a += e; else if (/[0-7]/.test(c)) { k = s.substr(this.p, 3).match(/^[0-7]{1,3}/)[0]; a += String.fromCharCode(parseInt(k, 8) & 255); this.p += k.length - 1; } else if (c === '\r') { if (s[this.p + 1] === '\n') this.p++; } else if (c !== '\n') a += c; }
        else if (c === '(') { d++; a += c; } else if (c === ')') { if (!--d) { this.p++; break; } a += c; } else a += c;
      }
      return { str: a };
    }
    if (c === '[') { this.p++; a = []; for (; ;) { this.skip(); if (this.p >= s.length) return a; if (s[this.p] === ']') { this.p++; return a; } v = this.next(); if (v && v.op === 'R' && a.length > 1) { a.pop(); v = { ref: a.pop() }; } a.push(v); } }
    if (/[>\]{})]/.test(c)) { this.p++; return { op: c }; }
    k = this.word();
    if (/^[+\-]?(\d+\.?\d*|\.\d+)$/.test(k)) {
      var m = /^\d+$/.test(k) && /^\s+\d+\s+R(?![A-Za-z])/.exec(s.substr(this.p, 24));
      if (m) { this.p += m[0].length; return { ref: +k }; }
      return +k;
    }
    return k === 'true' ? true : k === 'false' ? false : k === 'null' ? null : { op: k };
  };

  async function pdfLines(bytes) {
    var s = '', i; for (i = 0; i < bytes.length; i += 1 << 20) s += bin(bytes.subarray(i, i + (1 << 20)));
    if (/\/Encrypt\s+\d+\s+\d+\s+R/.test(s.slice(-4096)) || /trailer[\s\S]{0,400}\/Encrypt/.test(s.slice(-4096))) throw new Error('비밀번호가 걸린 PDF라 읽을 수 없어요');
    var obj = {}, re = /(\d+)\s+\d+\s+obj\b/g, m, lx, o;
    while ((m = re.exec(s))) {
      lx = new Lex(s, re.lastIndex); o = { v: lx.next(), at: -1, len: 0 }; lx.skip();
      if (s.substr(lx.p, 6) === 'stream') {
        o.at = lx.p + 6; if (s[o.at] === '\r') o.at++; if (s[o.at] === '\n') o.at++;
        var L = o.v && o.v.Length; o.len = typeof L === 'number' ? L : Math.max(0, s.indexOf('endstream', o.at) - o.at);
        re.lastIndex = o.at + o.len;
      } else re.lastIndex = Math.max(lx.p, re.lastIndex);
      obj[m[1]] = o;
    }
    function val(x) { var n = 0; while (x && x.ref !== undefined && n++ < 9) x = obj[x.ref] ? obj[x.ref].v : null; return x; }
    async function data(x) {
      var q = x && x.ref !== undefined ? obj[x.ref] : null; if (!q || q.at < 0) return '';
      var b = bytes.subarray(q.at, q.at + q.len), f = val(q.v.Filter); if (Array.isArray(f)) f = f.length === 1 ? f[0] : f.length ? '?' : null;
      if (!f) return bin(b); if (f !== '/FlateDecode') return '';
      try { return bin(await inflate(b, 'deflate')); } catch (e) { return ''; }
    }
    for (i in obj) if (obj[i].at >= 0 && obj[i].v && obj[i].v.Type === '/ObjStm') {  // 객체 묶음
      var t = await data({ ref: +i }), n = val(obj[i].v.N), first = val(obj[i].v.First), h = new Lex(t, 0), ids = [];
      for (var j = 0; j < n; j++) ids.push([h.next(), h.next()]);
      ids.forEach(function (q) { if (!obj[q[0]] || obj[q[0]].at < 0) obj[q[0]] = { v: new Lex(t, first + q[1]).next(), at: -1, len: 0 }; });
    }
    var pages = [], root = null;
    for (i in obj) if (obj[i].v && obj[i].v.Type === '/Catalog') root = obj[i].v;
    (function walk(x, res, depth) {
      var v = val(x); if (!v || depth > 20) return; var r = val(v.Resources) || res;
      if (v.Kids) val(v.Kids).forEach(function (k) { walk(k, r, depth + 1); }); else pages.push({ v: v, res: r });
    })(root && root.Pages, null, 0);

    var fonts = {};
    async function font(ref) {
      var key = ref && ref.ref !== undefined ? ref.ref : JSON.stringify(ref); if (fonts[key]) return fonts[key];
      var v = val(ref) || {}, f = { w: v.Subtype === '/Type0' ? 2 : 1, map: null }; fonts[key] = f;
      if (v.ToUnicode) {
        var c = await data(v.ToUnicode), x, y, k; f.map = {};
        var u = function (h) { var z = ''; for (var q = 0; q + 4 <= h.length; q += 4) z += String.fromCharCode(parseInt(h.substr(q, 4), 16)); return z; };
        var b1 = /beginbfchar([\s\S]*?)endbfchar/g; while ((x = b1.exec(c))) { var e1 = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F\s]+)>/g; while ((y = e1.exec(x[1]))) f.map[parseInt(y[1], 16)] = u(y[2].replace(/\s/g, '')); }
        var b2 = /beginbfrange([\s\S]*?)endbfrange/g; while ((x = b2.exec(c))) {
          var e2 = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(?:<([0-9a-fA-F]+)>|\[([^\]]*)\])/g;
          while ((y = e2.exec(x[1]))) {
            var lo = parseInt(y[1], 16), hi = Math.min(parseInt(y[2], 16), lo + 65535);
            if (y[4] !== undefined) (y[4].match(/[0-9a-fA-F]+/g) || []).forEach(function (g, gi) { f.map[lo + gi] = u(g); });
            else { var pre = y[3].slice(0, -4), base = parseInt(y[3].slice(-4), 16); for (k = lo; k <= hi; k++) f.map[k] = u(pre) + String.fromCharCode(base + k - lo); }
          }
        }
      }
      return f;
    }
    function mul(a, b) { return [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]]; }
    async function draw(code, res, ctm, runs, depth) {
      var fs = val(res && res.Font) || {}, xo = val(res && res.XObject) || {}, lx = new Lex(code, 0), st = [], stack = [], v, op;
      var tm = [1, 0, 0, 1, 0, 0], tl = tm, f = null, size = 10, lead = 0;
      function show(str) {
        var out = '', w = 0; if (!f) return;
        for (var i = 0; i + f.w <= str.length; i += f.w) { var c = f.w === 2 ? str.charCodeAt(i) * 256 + str.charCodeAt(i + 1) : str.charCodeAt(i), ch = f.map ? (f.map[c] || '') : f.w === 1 ? String.fromCharCode(c) : ''; out += ch; w += /[\u1100-\uffdc]/.test(ch) ? .95 : .55; }
        var M = mul(tm, ctm), z = Math.abs(size * M[3]) || Math.abs(size * M[1]) || 10;
        if (out) runs.push({ x: M[4], y: M[5], e: M[4] + w * size * Math.abs(M[0] || 1), z: z, t: out });
        tm = mul([1, 0, 0, 1, w * size, 0], tm);
      }
      function move(x, y) { tl = mul([1, 0, 0, 1, x, y], tl); tm = tl; }
      while ((v = lx.next()) !== undefined) {
        if (!v || !v.op) { st.push(v); continue; } op = v.op;
        if (op === 'q') stack.push([ctm, f, size, lead]); else if (op === 'Q') { if (stack.length) { v = stack.pop(); ctm = v[0]; f = v[1]; size = v[2]; lead = v[3]; } }
        else if (op === 'cm') ctm = mul(st.slice(-6), ctm);
        else if (op === 'BT') { tm = tl = [1, 0, 0, 1, 0, 0]; }
        else if (op === 'Tf') { size = st[st.length - 1]; f = await font(fs[String(st[st.length - 2]).slice(1)]); }
        else if (op === 'Tm') { tl = st.slice(-6); tm = tl; } else if (op === 'TL') lead = st[st.length - 1];
        else if (op === 'Td') move(st[st.length - 2], st[st.length - 1]); else if (op === 'TD') { lead = -st[st.length - 1]; move(st[st.length - 2], st[st.length - 1]); }
        else if (op === 'T*') move(0, -lead);
        else if (op === 'Tj') show(st[st.length - 1].str || ''); else if (op === "'" || op === '"') { move(0, -lead); show(st[st.length - 1].str || ''); }
        else if (op === 'TJ') (st[st.length - 1] || []).forEach(function (x) { if (x && x.str !== undefined) show(x.str); else if (typeof x === 'number') tm = mul([1, 0, 0, 1, -x / 1000 * size, 0], tm); });
        else if (op === 'Do' && depth < 4) { var X = xo[String(st[st.length - 1]).slice(1)], xv = val(X); if (xv && xv.Subtype === '/Form') await draw(await data(X), val(xv.Resources) || res, mul(xv.Matrix || [1, 0, 0, 1, 0, 0], ctm), runs, depth + 1); }
        else if (op === 'ID') { var z = code.indexOf('EI', lx.p); lx.p = z < 0 ? code.length : z + 2; }
        st = [];
      }
    }
    var lines = [];
    for (i = 0; i < pages.length; i++) {
      var c = pages[i].v.Contents, cv = val(c), code = '', runs = [];
      var list = Array.isArray(cv) ? cv : [c]; for (var q = 0; q < list.length; q++) code += (await data(list[q])) + '\n';
      await draw(code, pages[i].res, [1, 0, 0, 1, 0, 0], runs, 0);
      runs.sort(function (a, b) { return b.y - a.y || a.x - b.x; });
      var cur = null, rows = [];
      runs.forEach(function (r) { if (!cur || Math.abs(cur.y - r.y) > 3) rows.push(cur = { y: r.y, r: [] }); cur.r.push(r); });
      rows.forEach(function (w) {
        w.r.sort(function (a, b) { return a.x - b.x; }); var cells = [], last = null;
        w.r.forEach(function (r) { var gap = last ? r.x - last.e : 99; if (last && gap < r.z * .6) { last.t += (gap > r.z * .25 ? ' ' : '') + r.t; last.e = r.e; } else cells.push(last = { x: r.x, e: r.e, t: r.t }); });
        lines.push(cells.map(function (k) { return { x: k.x, t: k.t.replace(/\s+/g, ' ').trim() }; }).filter(function (k) { return k.t; }));
      });
    }
    if (!lines.length) throw new Error('그림으로 된 PDF라 글자를 읽을 수 없어요. 피클에게 표나 글로 달라고 해 주세요');
    return lines;
  }

  /* ---------- 엑셀·웹 표·글 ---------- */
  function grid(rows) { return rows.map(function (r) { return r.map(function (t, i) { return { x: i * 1000, t: String(t == null ? '' : t).replace(/\s+/g, ' ').trim() }; }).filter(function (c) { return c.t; }); }); }
  async function xlsxSheets(b) {
    var dv = new DataView(b.buffer, b.byteOffset, b.length), e = b.length - 22, files = {}, td = new TextDecoder();
    while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw new Error('엑셀 파일이 깨졌어요');
    var n = dv.getUint16(e + 10, true), p = dv.getUint32(e + 16, true);
    for (var i = 0; i < n; i++) { var nl = dv.getUint16(p + 28, true), name = td.decode(b.subarray(p + 46, p + 46 + nl)); files[name] = { m: dv.getUint16(p + 10, true), c: dv.getUint32(p + 20, true), o: dv.getUint32(p + 42, true) }; p += 46 + nl + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true); }
    async function xml(name) { var f = files[name]; if (!f) return null; var st = f.o + 30 + dv.getUint16(f.o + 26, true) + dv.getUint16(f.o + 28, true), d = b.subarray(st, st + f.c); return new DOMParser().parseFromString(td.decode(f.m === 8 ? await inflate(d, 'deflate-raw') : d), 'application/xml'); }
    function tx(el) { return Array.prototype.filter.call(el.getElementsByTagName('t'), function (x) { return x.parentNode.nodeName !== 'rPh'; }).map(function (x) { return x.textContent; }).join(''); }
    var ss = [], sx = await xml('xl/sharedStrings.xml'); if (sx) ss = Array.prototype.map.call(sx.getElementsByTagName('si'), tx);
    var out = [], names = Object.keys(files).filter(function (k) { return /^xl\/worksheets\/[^\/]+\.xml$/.test(k); }).sort();
    for (i = 0; i < names.length; i++) {
      var d = await xml(names[i]);
      out.push(grid(Array.prototype.map.call(d.getElementsByTagName('row'), function (r) {
        var a = []; Array.prototype.forEach.call(r.getElementsByTagName('c'), function (c) {
          var col = 0, L = (c.getAttribute('r') || '').replace(/\d/g, ''); for (var q = 0; q < L.length; q++) col = col * 26 + L.charCodeAt(q) - 64; col = L ? col - 1 : a.length;
          var v = c.getElementsByTagName('v')[0], t = c.getAttribute('t'); a[col] = t === 'inlineStr' ? tx(c) : v ? (t === 's' ? ss[+v.textContent] : v.textContent) : '';
        }); for (var k = 0; k < a.length; k++) if (a[k] === undefined) a[k] = ''; return a;
      })));
    }
    return out;
  }
  function decode(b) { try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (e) { return new TextDecoder('euc-kr').decode(b); } }
  function csvLine(l) { var a = [], c = '', q = false; for (var i = 0; i < l.length; i++) { var h = l[i]; if (q) { if (h === '"') { if (l[i + 1] === '"') { c += h; i++; } else q = false; } else c += h; } else if (h === '"') q = true; else if (h === ',') { a.push(c); c = ''; } else c += h; } a.push(c); return a; }
  function textLines(t) {
    return grid(t.replace(/\r/g, '').split('\n').map(function (l) {
      l = l.replace(/^\s*(?:[-*•]|\d{1,3}[.)])\s+(?=\d)/, '').replace(/\*\*/g, '');
      if (/\|/.test(l)) return l.replace(/^\s*\||\|\s*$/g, '').split('|');
      if (/\t/.test(l)) return l.split('\t');
      // "1,500" 같은 쉼표는 칸 나누기가 아님: 쉼표 뒤가 숫자 3자리가 아닌 것이 둘 이상이거나 따옴표가 있으면 CSV
      if (/"/.test(l) || (l.match(/,(?!\d{3}(?:\D|$))/g) || []).length >= 2) return csvLine(l);
      if (/\s{2,}\S/.test(l.trim())) return l.trim().split(/\s{2,}/);
      return [l];
    }));
  }

  /* ---------- 표에서 결제 줄 찾기 ---------- */
  var H = { date: /^(이용|승인|거래|결제|매출)?\s*(일자|날짜|일시|이용일|승인일|거래일|일)$|이용일|승인일/, shop: /가맹점|가게|이용처|사용처|내용|적요|상호/, amt: /금액|원금/, who: /^(누구|쓴\s*사람|사용자)$/, cat: /^(분야|분류|카테고리)$/, card: /^(이용)?\s*카드(명|종류)?$/, st: /취소|상태|구분|승인/ };
  function dateOf(t, serial) {
    var m;
    if ((m = t.match(/(?:^|\D)((?:20)?\d{2})\s*[.\-\/년]\s*(\d{1,2})\s*[.\-\/월]\s*(\d{1,2})/)) && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31) return { y: +m[1] < 100 ? 2000 + +m[1] : +m[1], m: +m[2], d: +m[3], s: m[0] };
    if ((m = t.match(/(?:^|[^\d.,\/])(\d{1,2})\s*[\/.\-월]\s*(\d{1,2})(?:일|(?![\d,.]))/)) && +m[1] >= 1 && +m[1] <= 12 && +m[2] >= 1 && +m[2] <= 31) return { y: 0, m: +m[1], d: +m[2], s: m[0] };
    if (serial && /^4\d{4}(\.\d+)?$/.test(t)) { var d = new Date(Date.UTC(1899, 11, 30) + Math.floor(+t) * 86400000); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), s: t }; }
    return null;
  }
  function money(t) { var m = String(t).replace(/\s/g, '').match(/^[(]?([\-\u2010-\u2015\u2212△]?)(?:₩|KRW)?([\-\u2010-\u2015\u2212]?)([\d,]+)(?:\.0+)?원?[)]?$/); if (!m) return null; var n = parseInt(m[3].replace(/,/g, ''), 10); return isNaN(n) ? null : (m[1] || m[2]) ? -n : n; }

  var CAT = {}; Logic.CATS.forEach(function (c) { CAT[c.name] = CAT[c.short] = c.id; });
  function extract(lines, whoId) {
    var hdr = null, any = lines.some(function (l) { return isHdr(l); }), rows = [], rest = [], prev = null;
    function isHdr(l) { return l.length >= 3 && l.some(function (c) { return H.date.test(c.t); }) && l.some(function (c) { return H.shop.test(c.t); }) && l.some(function (c) { return H.amt.test(c.t); }); }
    function col(c) { var b = null; hdr.forEach(function (h) { if (h.x <= c.x + 4 && (!b || h.x > b.x)) b = h; }); return b; }
    lines.forEach(function (l) {
      if (isHdr(l)) { var seen = {}; hdr = l.map(function (c) { var k = ['date', 'shop', 'amt', 'who', 'cat', 'card', 'st'].filter(function (n) { return H[n].test(c.t); })[0] || ''; if (k !== 'amt' && k !== 'st' && seen[k]) k = ''; seen[k] = 1; return { x: c.x, k: k }; }); return; }
      var r = null, d, a;
      if (hdr) {
        r = { m: '', am: [], who: '', card: '', cancel: false };
        l.forEach(function (c) {
          var h = col(c), k = h && h.k;
          if (k === 'date') d = dateOf(c.t, true) || d; else if (k === 'shop') r.m += (r.m ? ' ' : '') + c.t;
          else if (k === 'amt') { a = money(c.t); if (a !== null) r.am.push(a); } else if (k === 'who') r.who = whoId[c.t] || ''; else if (k === 'cat') r.c = CAT[c.t.replace(/\s/g, '')] || ''; else if (k === 'card') r.card = c.t;
          if (k !== 'shop' && /취소/.test(c.t) && !/취소\s*(안|없|아님|X|x|-)/.test(c.t)) r.cancel = true;
        });
        if (!d || !r.m || !r.am.length) r = null;
      } else if (!any) {
        var full = l.map(function (c) { return c.t; }).join('  ');
        d = dateOf(full);
        if (d) {
          var left = full.replace(d.s.trim(), ' ').replace(/\d{1,2}:\d{2}(:\d{2})?/, ' '), mm = left.match(/([\-\u2010-\u2015\u2212]?\s*\d{1,3}(?:,\d{3})+|[\-\u2010-\u2015\u2212]?\s*\d+)\s*원/g) || left.match(/[\-\u2010-\u2015\u2212]?\d{1,3}(?:,\d{3})+/g);
          if (mm) {
            a = money(mm[mm.length - 1]); var nm = left.replace(mm[mm.length - 1], ' ').replace(/취소\s*(여부)?\s*:?\s*(아님|아니오|없음|X|N)?|정상|승인|일시불|할부\s*\d*\s*개월/gi, ' ').replace(/(^|\s)[\-–:·|]+(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
            if (nm && a !== null && !/합계|총액|소계|기간/.test(full)) r = { m: nm, am: [a], who: '', card: '', cancel: /취소/.test(full) && !/취소\s*(여부)?\s*:?\s*(아님|아니오|없음|X|N)/i.test(full) };
          }
        }
      }
      if (r) { r.y = d.y; r.mo = d.m; r.d = d.d; rows.push(r); } else rest.push(l);
    });
    return { rows: rows, rest: rest };
  }

  function totalsIn(rest) {
    var tot = [], cnt = [], T = /합계|총\s*액|총\s*(이용|결제|사용)?\s*금액|이용\s*원금|원금/, A = /[\-\u2010-\u2015\u2212]?\d{1,3}(?:,\d{3})+|\d{4,}/g;
    function add(t) { (t.match(A) || []).forEach(function (x) { var n = money(x); if (n !== null) tot.push(n); }); }
    rest.forEach(function (l, i) {
      l.forEach(function (c, j) {
        var m = c.t.match(/(\d[\d,]*)\s*건/); if (m) cnt.push(+m[1].replace(/,/g, ''));
        if (!T.test(c.t)) { if (/총\s*[\d,]+\s*원/.test(c.t)) add(c.t); return; }
        add(c.t); for (var k = j + 1; k < l.length; k++) add(l[k].t);
        (rest[i + 1] || []).forEach(function (q) { if (Math.abs(q.x - c.x) < 6) add(q.t); });
      });
    });
    return { tot: tot, cnt: cnt };
  }

  function build(lines, name, whoId) {
    var x = extract(lines, whoId), rows = x.rows; if (!rows.length) return null;
    var all = lines.map(function (l) { return l.map(function (c) { return c.t; }).join(' '); }).join('\n') + '\n' + name, T = totalsIn(x.rest);
    var cols = Math.max.apply(null, rows.map(function (r) { return r.am.length; })), best = null;
    // 취소 줄을 어떻게 셌는지는 파일마다 다르다: 적힌 합계와 맞는 방법을 고른다
    for (var c = 0; c < cols && !(best && best.ok); c++) ['drop', 'minus', 'asis'].forEach(function (mode) {
      if (best && best.ok) return;
      var l = [], s = 0; rows.forEach(function (r) { var a = r.am[Math.min(c, r.am.length - 1)]; if (r.cancel && a > 0) { if (mode === 'drop') return; if (mode === 'minus') a = -a; } if (!a) return; s += a; l.push({ r: r, a: a }); });
      var v = { l: l, s: s, ok: T.tot.indexOf(s) >= 0 }; if (!best || v.ok) best = v;
    });
    var y0 = (all.match(/(20\d{2})\s*[.\-년]/) || [])[1], now = new Date(), by = {}, ym, out = [], other = 0;
    best.l.forEach(function (v) { var r = v.r; r.y = r.y || +y0 || (r.mo > now.getMonth() + 2 ? now.getFullYear() - 1 : now.getFullYear()); v.ym = r.y + '-' + (r.mo < 10 ? '0' : '') + r.mo; by[v.ym] = (by[v.ym] || 0) + 1; });
    ym = Object.keys(by).sort(function (a, b) { return by[b] - by[a]; })[0];
    var cards = {}; best.l.forEach(function (v) { if (v.r.card) cards[v.r.card] = 1; }); var mixed = Object.keys(cards).length > 1;
    best.l.forEach(function (v) { if (v.ym !== ym || (mixed && !/대한항공/.test(v.r.card))) { other++; return; } var o = { d: v.r.d, m: v.r.m.slice(0, 80), a: v.a }; if (v.r.who) o.who = v.r.who; if (v.r.c) o.c = v.r.c; out.push(o); });
    var st = { file: name, ym: ym, rows: out, n: best.l.length, sum: best.s, total: best.ok ? best.s : (T.tot.length ? Math.max.apply(null, T.tot) : 0), ok: best.ok, other: other, problem: '' };
    var F = Logic.fmt;
    if (!/현대\s*카드|hyundai/i.test(all)) { st.ok = false; st.problem = '현대카드 내역인지 알 수 없어요'; }
    else if (!T.tot.length) st.problem = '파일에 총액이 없어서 빠진 줄이 있는지 확인할 수 없어요. 피클에게 총 건수와 총액도 적어 달라고 해 주세요';
    else if (!st.ok) st.problem = '읽은 ' + st.n + '건을 더하면 ' + F(st.sum) + '원인데 파일에는 ' + F(st.total) + '원이라고 적혀 있어요';
    else if (T.cnt.length && T.cnt.indexOf(st.n) < 0 && T.cnt.indexOf(rows.length) < 0) { st.ok = false; st.problem = '읽은 건수(' + st.n + '건)가 파일에 적힌 건수와 달라요'; }
    return st;
  }

  async function read(bytes, name) {
    var whoId = {}; for (var k in Logic.WHO) if (k !== 'pending') whoId[Logic.WHO[k]] = k;
    var head = bin(bytes.subarray(0, 8)), sets, st = null;
    if (head.indexOf('%PDF') === 0) sets = [await pdfLines(bytes)];
    else if (head.indexOf('PK') === 0) sets = await xlsxSheets(bytes);
    else if (head.indexOf('\xd0\xcf\x11\xe0') === 0) throw new Error('옛날 엑셀(xls) 파일이라 읽을 수 없어요. 피클에게 xlsx나 PDF로 달라고 해 주세요');
    else {
      var t = decode(bytes);
      if (/<table|<html/i.test(t.slice(0, 4000))) sets = [grid(Array.prototype.map.call(new DOMParser().parseFromString(t, 'text/html').querySelectorAll('tr'), function (r) { return Array.prototype.map.call(r.cells, function (c) { return c.textContent; }); }))];
      else sets = [textLines(t)];
    }
    for (var i = 0; i < sets.length && !st; i++) st = build(sets[i], name, whoId);
    if (!st) throw new Error('결제 내역을 찾지 못했어요');
    return st;
  }
  return { read: read, _lines: pdfLines };
})();
