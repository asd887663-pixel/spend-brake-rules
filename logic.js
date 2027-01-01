/*
 * 지출 브레이크의 판단 규칙. 앱(백그라운드)과 화면이 같은 파일을 쓴다.
 *  - 인터넷에서 새로 받아 바꿀 수 있는 파일이라 개인 정보(이름, 동네, 기록)를 적지 않는다. 그런 값은 PERSONAL로 받는다.
 *  - 네트워크·파일에 손대지 않는다. 기록(state)을 받아 바뀐 기록과 결과만 돌려준다.
 *  - 앱 안의 작은 엔진(Rhino)에서도 돌아야 해서 옛 문법(var, function)만 쓴다.
 */
var Logic = (function () {
  'use strict';
  var VERSION = 7;
  var P = (typeof PERSONAL !== 'undefined' && PERSONAL) ? PERSONAL : {};
  var NAMES = P.names || { me: '나', mg: '친구', mom: '엄마', imo: '이모' };
  var WHO = { me: NAMES.me, mg: NAMES.mg, mom: NAMES.mom, imo: NAMES.imo, pending: '확인 필요' };
  var CARD = P.card || '같이 쓰는 카드';
  var CARDNO = P.cardNo || CARD, PAYDAY = +P.payDay || 0;
  var BASE = 1500000;
  var WINDOW = 180000;        // 같은 결제로 볼 시간: 3분
  var SEEN_WINDOW = 600000;   // 같은 알림 반복 무시: 10분
  var BLOCK_MAX = 80;

  function rx(s, f) { return s ? new RegExp(s, f || '') : null; }
  var MG_AREA = rx(P.mgArea), SUG_MG = rx(P.sugMg), SUG_ME = rx(P.sugMe), PAYCO_ME = rx(P.paycoExcept);

  var CATS = [
    { id: 'food', name: '식비', short: '식비', limit: 400000 }, { id: 'cafe', name: '카페·간식', short: '카페', limit: 80000 },
    { id: 'trans', name: '교통', short: '교통', limit: 120000 }, { id: 'shop', name: '쇼핑', short: '쇼핑', limit: 300000 },
    { id: 'life', name: '생활·마트', short: '생활', limit: 250000 }, { id: 'sub', name: '구독·통신', short: '구독', limit: 60000 },
    { id: 'fun', name: '문화·여가', short: '문화', limit: 150000 }, { id: 'etc', name: '기타', short: '기타', limit: 140000 }
  ];
  var KW = {
    food: '배달의민족|배민|쿠팡이츠|요기요|김밥|식당|국밥|고깃집|치킨|피자|버거|맘스터치|맥도날드|분식|떡볶이|이자카야|한식|중식|일식|반점|갈비|야키토리|삼합|오봉집|써브웨이|푸드|위대한상상|보드람|쌀국수|칼국수|스시|KFC|샤브|앞다리|밥상|키친|토속촌|옥미|차백도|한식부페|아웃백|나그네|신성|서플라이스|꽃삼',
    cafe: '스타벅스|메가커피|투썸|이디야|빽다방|커피|카페|파리바게뜨|뚜레쥬르|베이커리|배스킨라빈스|설빙|컴포즈|매머드|메머드|테라커피|제과|바나프레소|카공족|꽈배기|더벤티|메가엠지씨',
    trans: '티머니|택시|카카오T|주유|GS칼텍스|SK에너지|S-OIL|코레일|SRT|버스|주차|하이패스|지바이크|우버|따릉이|티머니모빌리티|철도|한국철도|도로공사|민자도로|고속버스',
    shop: 'ALIEXPRESS|알리익스프레스|TEMU|테무|AMAZON|아마존|쿠팡|무신사|11번가|G마켓|옥션|올리브영|다이소|29CM|지그재그|네이버페이|문구|문방구|면세점|나이키|크림|캐릭터|백화점|아이파크몰|삼성전자|기프트카드|이랜드|알라딘',
    life: '이마트|홈플러스|롯데마트|마트|GS25|CU|세븐일레븐|이마트24|약국|세탁|관리비|우체국|지에스더프레시|지에스|GS|마켓999|엠코중앙|리홈|쿠첸|씨유|의원|병원|사우나|비지에프|치과|도시가스|목욕탕|대중탕|한증막',
    sub: '리브엠|넷플릭스|유튜브|쿠팡와우|멜론|티빙|디즈니|통신|LiivM|구글플레이|와우멤버십',
    fun: 'CGV|메가박스|롯데시네마|볼링|헬스|골프|노래|PC방|보드게임|BOARDGAMES|힐앤레스트|ALOFT|RITZ|TTTM|캐치테이블'
  };
  var KWLIST = [];
  for (var kc in KW) KW[kc].split('|').forEach(function (k) { KWLIST.push([k.toUpperCase(), kc]); });
  KWLIST.sort(function (a, b) { return b[0].length - a[0].length; });
  var CHAINS = ['배달의민족', '쿠팡이츠', '쿠팡와우', '스타벅스', '메가커피', '쿠팡', '이마트', '홈플러스', '무신사', '올리브영', 'GS25', 'CGV', '카카오T', '티머니'];
  var QUOTES = [
    ['작은 지출을 조심하라. 작은 구멍이 큰 배를 가라앉힌다.', '벤저민 프랭클린'],
    ['쓰고 남은 돈을 저축하지 말고, 저축하고 남은 돈을 써라.', '워런 버핏'],
    ['가격은 당신이 내는 것이고, 가치는 당신이 얻는 것이다.', '워런 버핏'],
    ['필요 없는 물건을 사면, 머지않아 필요한 물건을 팔게 된다.', '워런 버핏'],
    ['부자가 되는 길은 더 버는 것만이 아니라 덜 원하는 것이다.', '격언'],
    ['오늘 참은 한 잔이 월말의 여유가 된다.', '지출 브레이크']
  ];
  var SRCN = { sms: '문자', kakao: '카카오톡', app: '카드앱', cash: '현금', card: '카드 내역', hand: '직접 입력' };

  /* ---------- 어느 앱이 보낸 알림인가 ---------- */
  var SMS_PKGS = { 'com.samsung.android.messaging': 1, 'com.google.android.apps.messaging': 1, 'com.android.mms': 1, 'com.android.messaging': 1 };
  var KAKAO = 'com.kakao.talk';
  // 카드사 앱: 여기서 온 승인·취소만 지출로 센다
  var PAY_PKG = /hyundaicard|shcard|shinhancard|kbcard/i;
  var PAY_LABEL = /^\s*(현대카드|신한카드|신한\s*SOL\s*페이|KB\s*Pay|KB국민카드|국민카드|[가-힣A-Za-z]{1,6}카드)\s*$/i;
  // 짝 맞추기용 앱: 카드 결제와 같이 뜨는 알림. 지출로 세지 않는다
  var SIGNAL_PKG = /samsung\.android\.(spay|samsungpay)|samsungpay|com\.coupang|com\.nhn\.android|kakaopay|com\.kakao\.taxi|starbucks|composecoffee|megacoffee|mega_?mgc|paybooc/i;
  var SIGNAL_LABEL = /삼성\s*(월렛|페이)|Samsung\s*(Wallet|Pay)|쿠팡|네이버|카카오\s*페이|카카오\s*T|스타벅스|컴포즈|메가\s*(MGC|엠지씨|커피)|이디야|투썸|빽다방|매머드|메머드|바나프레소|더벤티|할리스|파스쿠찌|커피|배달의민족|배민|요기요|무신사|올리브영|11번가|G마켓|SSG|컬리|페이북|캐치테이블|우리동네\s*GS|포켓\s*CU|티머니|코레일/i;
  var WALLET = /samsung\.android\.(spay|samsungpay)|samsungpay/i;
  var WALLET_TEXT = /삼성\s*월렛|Samsung\s*Wallet|삼성\s*페이/i;
  // 처음부터 막는 앱
  var IGNORE_PKG = /pickle|com\.anthropic|openai|nhnent\.payapp|payco/i;
  var IGNORE_LABEL = /피클|pickle|claude|chatgpt|페이코|payco/i;
  var ISSUER = /(현대|신한|KB국민|국민|KB|삼성|롯데|하나|우리|BC|비씨|NH농협|농협|씨티)\s*(체크)?\s*(카드|\(\d{3,4}\))/;
  var ISSUER_SENDER = /^\s*(현대|신한|KB국민|국민|KB|삼성|롯데|하나|우리|BC|비씨|NH농협|농협|씨티)\s*(체크)?카드/;
  var SIGNAL_SENDER = /^\s*(카카오페이|네이버페이|네이버|쿠팡|카카오\s*T|스타벅스|컴포즈|메가|이디야|투썸|무신사|올리브영|캐치테이블)/;

  /* ---------- 진짜 결제인가 ---------- */
  var OTP = /인증\s*(번호|코드)|본인\s*(확인|인증)|OTP|비밀번호/i;
  var REJECT = /거절|승인\s*불가|승인\s*실패|결제\s*(가\s*)?실패|결제되지|한도\s*초과|잔액\s*부족|정지된\s*카드/;
  var NOTYET = /결제\s*예정|출금\s*예정|청구\s*예정|결제\s*금액\s*안내|청구서|명세서|이용\s*대금|결제일|납부|연회비\s*안내|입금/;
  var NOTICE = /배송|출고|발송|송장|공지|안내\s*문자|설문|이벤트\s*기간/;
  var ADS = /광고|이벤트|쿠폰|혜택|증정|최대|당첨|프로모션/;
  var STRONG = /승인|결제\s*(가\s*)?(완료|되었|됐|했)|사용\s*완료|취소/;
  var APPROVED = /승인|취소/;
  var SIGWORD = /승인|결제|사용\s*완료|주문\s*(이\s*|하신\s*)?(접수|완료)|주문하신/;

  /* ---------- 금액과 가게 이름 읽기 ---------- */
  // 누적·잔액·한도·원승인·적립 금액은 결제 금액이 아니므로 먼저 지운다
  var NOT_PAY = /(누적|누계|잔액|잔여|사용\s*가능|가능\s*금액|한도|원\s*승인|적립|할인|포인트)\s*(이용)?\s*(금액|한도)?\s*:?\s*[\d,]+\s*(원|P|점)?/gi;
  var CURS = 'USD|EUR|JPY|CNY|GBP|HKD|SGD|AUD|CAD|VND|THB|IDR|PHP|TWD|MYR';
  var FX = new RegExp('(' + CURS + ')\\s*([\\d,]+(?:\\.\\d+)?)|([\\d,]+(?:\\.\\d+)?)\\s*(' + CURS + ')', 'i');
  var TIME = /(\d{1,2})[\/.\-](\d{1,2})\s+(\d{1,2}):(\d{2})/;
  var STOP = /누적|누계|잔액|사용\s*가능|한도/;
  var SKIP = /Web발신|승인|카드|원|\d{1,2}:\d{2}|님|\*|결제|완료|알림|취소/;
  var PAYCO = /PAYCO|페이코/i;
  var GIFT = /기프트카드|상품권|기프티/;

  function num(x) { var n = parseInt(String(x).replace(/,/g, ''), 10); return n > 0 ? n : 0; }
  function amountOf(raw) {
    var t = raw.replace(NOT_PAY, ' '), m, n;
    m = t.match(/(?:승인|결제|이용|취소)\s*금액\s*:?\s*([\d,]{1,12})\s*원/); if (m && (n = num(m[1]))) return { a: n, fx: '' };
    var re = /([\d,]{1,12})\s*원/g;
    while ((m = re.exec(t))) { if ((n = num(m[1]))) return { a: n, fx: '' }; }
    m = t.match(/KRW\s*([\d,]{1,12})|([\d,]{1,12})\s*KRW/i); if (m && (n = num(m[1] || m[2]))) return { a: n, fx: '' };
    m = t.match(FX); if (m) return { a: 0, fx: (m[1] || m[4]).toUpperCase() + ' ' + (m[2] || m[3]) };
    return null;
  }
  function norm(x) { return String(x || '').replace(/[\s_()·\-‑.,\u200e\u200f]/g, '').toUpperCase(); }
  function tidyShop(m) {
    return String(m || '').replace(/[\u200e\u200f]/g, '').replace(/\(?일시불\)?|할부\s*\d*\s*개월|[·|]/g, ' ')
      .replace(/^[\s\-:]+|[\s\-:]+$/g, '').replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '').slice(0, 60);
  }
  function classify(m) {
    var u = String(m).toUpperCase();
    for (var i = 0; i < KWLIST.length; i++) if (u.indexOf(KWLIST[i][0]) >= 0) return KWLIST[i][1];
    return 'etc';
  }
  // 명세서 파일에서 배운 분야가 있으면 그것을 쓴다
  function catOf(s, m, c) { return (s.cats && s.cats[norm(m)]) || c; }
  function learnCat(s, m, c) { if (/쿠팡|네이버페이|알 수 없는/.test(m) || catOf(s, m, classify(m)) === c) return; s.cats = s.cats || {}; s.cats[norm(m)] = c; }
  /** 보낼 정리에 쓰는 가게 이름: 회사 표시를 떼고 지점 이름을 띄운다 */
  function showName(t) {
    if (t.gift || (t.who === 'mg' && isGift(t.m, t.a, t.m))) return '쿠팡 기프트카드';
    var m = String(t.m).replace(/\((주|유|재|사)\)|㈜|주식회사|유한회사/g, '').replace(/다이소아성산업|아성다이소/, '다이소').replace(/^신세계프라퍼티/, '').trim();
    return m.replace(/^(GS25|CU|세븐일레븐|이마트24|이마트|롯데마트|홈플러스|파리바게뜨|뚜레쥬르|배스킨라빈스|스타벅스|컴포즈커피|이디야커피|투썸플레이스|빽다방|맥도날드|버거킹|써브웨이|올리브영|지에스더프레시)(?=[가-힣A-Z0-9]{2,}점$)/, '$1 ') || t.m;
  }
  function chainKey(m) { for (var i = 0; i < CHAINS.length; i++) if (m.indexOf(CHAINS[i]) >= 0) return CHAINS[i]; return m; }
  function cardOf(raw, pkg, label) {
    var h = raw.split(/[\d,]+\s*원/)[0] + ' ' + (label || '') + ' ' + (pkg || '');
    if (/ZERO|제로/i.test(h) && !/대한항공/.test(h)) return '현대카드 ZERO';
    if (/현대카드|hyundaicard/i.test(raw + ' ' + h)) return '현대카드';
    var m = (raw + ' ' + h).match(ISSUER);
    if (m) return m[1].replace('KB국민', '국민').replace(/^KB$/, '국민').replace('비씨', 'BC').replace('NH', '') + '카드';
    if (/shcard|shinhancard|신한\s*SOL/i.test(h)) return '신한카드';
    if (/kbcard|KB\s*Pay/i.test(h)) return '국민카드';
    return '';
  }
  function parse(raw, pkg, label) {
    var t = String(raw).replace(/\r/g, '').replace(/^\s+|\s+$/g, '');
    if (!t) return null;
    var am = amountOf(t); if (!am) return null;
    var cancel = /취소/.test(t), m = '', k, tm = t.match(TIME);
    if ((k = t.match(/(?:가맹점명?|사용처|이용처)\s*:\s*([^\n]+?)(?=\s+-\s|\s+-?$|\s*\[|\n|$)/))) m = k[1];
    if (!m && tm) m = t.slice(tm.index + tm[0].length).split(STOP)[0].replace(/\s+/g, ' ');
    m = tidyShop(m);
    if (!m) {
      var ls = t.split('\n').map(function (x) { return tidyShop(x); }).filter(function (x) { return x && !SKIP.test(x); });
      m = ls.length ? ls[ls.length - 1] : '알 수 없는 가맹점';
    }
    var card = cardOf(t, pkg, label), acc = t.match(/누적\s*(?:이용)?\s*(?:금액)?\s*:?\s*([\d,]+)/);
    return {
      a: cancel ? -am.a : am.a, m: m, c: classify(m), cancel: cancel, card: card, shared: card === '현대카드',
      payco: PAYCO.test(t), fx: am.fx, at: tm ? (+tm[1]) + '/' + (+tm[2]) + ' ' + (+tm[3]) + ':' + tm[4] : '', acc: acc ? num(acc[1]) : 0
    };
  }

  /* ---------- 날짜 ---------- */
  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function ymOf(ts) { var d = new Date(ts); return d.getFullYear() + '-' + p2(d.getMonth() + 1); }
  // 알림에 적힌 승인 날짜가 있으면 그 날짜로 적는다 (밤 12시 전후, 12/31과 1/1)
  function dayOf(at, ts) {
    var d = new Date(ts), m = at && at.match(/^(\d+)\/(\d+)/);
    if (m && +m[1] >= 1 && +m[1] <= 12 && +m[2] >= 1 && +m[2] <= 31) {
      var best = null;
      for (var y = d.getFullYear() - 1; y <= d.getFullYear() + 1; y++) {
        var c = new Date(y, +m[1] - 1, +m[2], 12); var gap = Math.abs(c.getTime() - ts);
        if (!best || gap < best.gap) best = { gap: gap, d: c };
      }
      if (best.gap < 8 * 86400000) d = best.d;
    }
    return { ym: d.getFullYear() + '-' + p2(d.getMonth() + 1), d: d.getDate() };
  }

  /* ---------- 기록 ---------- */
  function norm0(s) {
    s = s && typeof s === 'object' ? s : {};
    if (!s.budget) s.budget = BASE;
    if (!s.tx) s.tx = [];
    if (!s.rules) s.rules = P.rules ? JSON.parse(JSON.stringify(P.rules)) : {};
    if (!s.signals) s.signals = [];
    if (!s.seen) s.seen = {};
    if (!s.apps) s.apps = {};
    if (!s.blocked) s.blocked = [];
    return s;
  }
  function newId(s, pre, ts) {
    var id = pre + ts, n = 0, has = {};
    s.tx.forEach(function (t) { has[t.id] = 1; }); s.blocked.forEach(function (t) { has[t.id] = 1; });
    while (has[id]) id = pre + ts + '_' + (++n);
    return id;
  }
  function mask(x) { return String(x).replace(/\d[\d\- ]{9,}\d/g, function (v) { var d = v.replace(/\D/g, ''); return d.length >= 11 ? '****' + d.slice(-4) : v; }).slice(0, 220); }
  function hash(x) { var h = 0; for (var i = 0; i < x.length; i++) h = (h * 31 + x.charCodeAt(i)) | 0; return String(h); }
  function fmt(n) { var g = n < 0 ? '-' : '', x = String(Math.abs(Math.round(n))); return g + x.replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function catName(id) { for (var i = 0; i < CATS.length; i++) if (CATS[i].id === id) return CATS[i].name; return '기타'; }
  function whoName(v) { return WHO[v] || v; }

  function block(s, x) {
    x.id = newId(s, 'b', x.ts);
    s.blocked.push(x);
    if (s.blocked.length > BLOCK_MAX) s.blocked = s.blocked.slice(-BLOCK_MAX);
    return x;
  }

  function sameShop(x, y) {
    var a = norm(x), b = norm(y); if (!a || !b) return false;
    return a === b || (a.length >= 4 && b.indexOf(a) === 0) || (b.length >= 4 && a.indexOf(b) === 0);
  }
  // 앱 알림에서는 긴 이름이 잘려 온다. 명세서와 맞출 때는 조금 더 너그럽게 본다
  function nearShop(x, y) {
    if (sameShop(x, y)) return true;
    var a = norm(x), b = norm(y); if (a.length < 3 || b.length < 3) return false;
    return a.indexOf(b) >= 0 || b.indexOf(a) >= 0 || (a.length >= 5 && b.length >= 5 && a.slice(0, 5) === b.slice(0, 5));
  }

  function isDup(t, p, src, pkg, ts, day) {
    if (t.src === 'cash' || t.src === 'hand' || t.src === 'card') return false;
    if (t.a !== p.a || (t.fx || '') !== (p.fx || '')) return false;
    if (t.card && p.card && t.card !== p.card) return false;                 // 다른 카드면 다른 결제
    if (t.acc && p.acc) return t.acc === p.acc && t.ym === day.ym;           // 누적 금액이 다르면 다른 결제
    var gap = Math.abs(ts - (t.ts || 0)), path = t.src !== src || (!!t.pkg && !!pkg && t.pkg !== pkg);
    if (t.at && p.at && t.at !== p.at) {                                     // 승인 시각이 다르면 다른 결제
      if (!path || gap >= WINDOW) return false;
      var x = t.at.match(/(\d+):(\d+)$/), y = p.at.match(/(\d+):(\d+)$/);
      return Math.abs((+x[1] * 60 + +x[2]) - (+y[1] * 60 + +y[2])) <= 1 && nearShop(t.m, p.m);
    }
    if (path && gap < WINDOW) return true;
    return t.ym === day.ym && t.d === day.d && sameShop(t.m, p.m);
  }

  /* ---------- 누가 쓴 결제인가 ---------- */
  function ruleFor(s, m) {
    var n = norm(m), exact = null, cut = null, part = null, k, nk;
    if (n.length < 2) return null;
    for (k in s.rules) {
      nk = norm(k); if (nk.length < 2) continue;
      if (nk === n) exact = k;
      else if (nk === '쿠팡' && n.indexOf('쿠팡') === 0) { if (!cut) cut = k; }
      else if (Math.min(nk.length, n.length) >= 6 && (nk.indexOf(n) === 0 || n.indexOf(nk) === 0)) { if (!cut || nk.length > norm(cut).length) cut = k; }
      else if (Math.min(nk.length, n.length) >= 3 && (nk.indexOf(n) >= 0 || n.indexOf(nk) >= 0)) { if (!part || nk.length > norm(part).length) part = k; }
    }
    if (exact || cut) { k = exact || cut; return { who: s.rules[k], why: '저장된 규칙: ' + k + ' → ' + whoName(s.rules[k]) }; }
    return part ? { sug: s.rules[part], why: '비슷한 가게 규칙: ' + part } : null;
  }
  function takeSignal(s, a, ts) {
    var hit = -1, i;
    for (i = 0; i < s.signals.length; i++) if (ts - s.signals[i].ts < WINDOW && s.signals[i].a === a) { hit = i; break; }
    if (hit < 0) for (i = 0; i < s.signals.length; i++) if (ts - s.signals[i].ts < WINDOW && s.signals[i].a === -1) { hit = i; break; }
    return hit < 0 ? null : s.signals.splice(hit, 1)[0];
  }
  function isGift(m, a, raw) { return /쿠팡/.test(m) && (GIFT.test(raw || m) || Math.abs(a) === 100000 || Math.abs(a) === 200000); }
  function decideWho(s, p, raw, ts, live) {
    if (!p.shared) return { who: 'me', why: '' };
    if (p.cancel) {  // 취소는 원래 결제한 사람을 따라간다
      for (var i = s.tx.length - 1; i >= 0; i--) {
        var o = s.tx[i];
        if (o.shared && o.a === -p.a && nearShop(o.m, p.m)) return { who: o.who, why: '원래 결제와 같은 사람', by: o.by };
      }
    }
    if (isGift(p.m, p.a, raw)) return { who: 'mg', why: '쿠팡 상품권은 ' + WHO.mg, gift: 1 };
    if (live) {
      if (/삼성페이/.test(raw)) return { who: 'me', why: '삼성페이 결제 표시', sig: 1 };
      var g = takeSignal(s, Math.abs(p.a), ts);
      if (g) return { who: 'me', why: g.kind + ' 알림 같이 옴', sig: 1 };
    }
    if (PAYCO_ME && PAYCO_ME.test(p.m)) return { who: 'pending', why: '추천 ' + WHO.me + ' · 예외로 정한 가게', sug: 'me' };
    if (p.payco) return { who: 'mg', why: '페이코 결제' };
    var r = ruleFor(s, p.m);
    if (r && r.who) return r;
    if (MG_AREA && MG_AREA.test(p.m)) return { who: 'mg', why: '지역 규칙' };
    var sug = r ? r.sug : SUG_MG && SUG_MG.test(p.m) ? 'mg' : SUG_ME && SUG_ME.test(p.m) ? 'me' : '';
    return { who: 'pending', why: sug ? '추천 ' + whoName(sug) + (r ? ' · ' + r.why : ' · 지역') : '단서 없음', sug: sug };
  }

  /* ---------- 알림 처리 ---------- */
  // pay: 지출로 셈 / signal: 짝 맞추기만 / ignore: 무시 / ask: 처음 보는 앱 / none: 결제와 상관없는 대화
  function kindOf(s, pkg, label, title, raw) {
    var set = s.apps[pkg] && s.apps[pkg].mode;
    if (set === 'pay' || set === 'signal' || set === 'ignore') return set;
    if (SMS_PKGS[pkg]) return ISSUER.test(raw) && APPROVED.test(raw) && (/Web발신/.test(raw) || TIME.test(raw)) ? 'pay' : 'none';
    if (pkg === KAKAO) return ISSUER_SENDER.test(title) ? 'pay' : SIGNAL_SENDER.test(title) ? 'signal' : 'none';
    return defaultMode(pkg, label);
  }
  function defaultMode(pkg, label) {
    if (IGNORE_PKG.test(pkg) || IGNORE_LABEL.test(label || '')) return 'ignore';
    if (PAY_PKG.test(pkg) || PAY_LABEL.test(label || '')) return 'pay';
    if (SIGNAL_PKG.test(pkg) || SIGNAL_LABEL.test(label || '')) return 'signal';
    return 'ask';
  }
  function whyNot(raw) {
    if (REJECT.test(raw)) return '승인되지 않은 결제';
    if (NOTYET.test(raw)) return '결제 예정·청구 안내';
    if (ADS.test(raw) && !(APPROVED.test(raw) && TIME.test(raw))) return '광고·이벤트';
    if (NOTICE.test(raw) && !(APPROVED.test(raw) && TIME.test(raw))) return '배송·공지 안내';
    if (!STRONG.test(raw)) return '승인·결제 완료 문구 없음';
    return '';
  }

  function notice(s, a) {
    var pkg = a.pkg || '', label = a.label || '', title = a.title || '', ts = a.ts;
    var raw = (title + '\n' + (a.text || '')).replace(/[\u200e\u200f]/g, '').replace(/^\s+|\s+$/g, '');
    var kind = kindOf(s, pkg, label, title, raw);
    if (kind === 'none' || OTP.test(raw)) return { ok: false, added: false, msg: '결제와 상관없는 알림', quiet: true };
    var am = amountOf(raw);
    if (am && kind !== 'ask' && !SMS_PKGS[pkg] && pkg !== KAKAO) {  // 앱별 설정 화면에 보여 줄 앱 목록
      var seenApp = s.apps[pkg] || (s.apps[pkg] = { n: 0 }); seenApp.label = label || pkg; seenApp.def = defaultMode(pkg, label); seenApp.n = (seenApp.n || 0) + 1;
    }
    if (kind === 'ignore') return { ok: false, added: false, msg: '무시하는 앱', quiet: true };
    if (!am && !(kind === 'signal' && WALLET.test(pkg))) return { ok: false, added: false, msg: '금액 없음', quiet: true };

    // 같은 알림이 갱신되며 여러 번 오는 경우 한 번만 처리
    var key = hash(pkg + '|' + raw + (kind === 'pay' ? '' : '|' + (a.when || 0))), k, ns = {};
    for (k in s.seen) if (ts - s.seen[k] < SEEN_WINDOW) ns[k] = s.seen[k];
    s.seen = ns;
    if (ns[key]) return { ok: false, added: false, msg: '이미 처리한 알림', quiet: true };
    ns[key] = ts;

    if (kind === 'signal') {
      if (!SIGWORD.test(raw) || REJECT.test(raw) || NOTYET.test(raw) || (ADS.test(raw) && !STRONG.test(raw)) || /취소/.test(raw)) return { ok: false, added: false, msg: '짝 맞추기에 쓸 수 없는 알림', quiet: true };
      return addSignal(s, am && am.a ? am.a : -1, ts, WALLET.test(pkg) ? '삼성페이' : (label || tidyShop(title) || '앱'));
    }
    if (kind === 'ask') {
      if (whyNot(raw)) return { ok: false, added: false, msg: '결제 아님', quiet: true };
      var ap = s.apps[pkg] || (s.apps[pkg] = { mode: 'ask', n: 0 });
      ap.label = label || pkg; ap.n = (ap.n || 0) + 1; ap.ts = ts;
      block(s, { ts: ts, pkg: pkg, label: label || pkg, a: am.a, m: (parse(raw, pkg, label) || {}).m || '', why: '처음 보는 앱', text: mask(raw), ask: true });
      return { ok: true, added: false, msg: '처음 보는 앱이라 지출로 세지 않았어요' };
    }
    var no = whyNot(raw);
    if (no) {
      block(s, { ts: ts, pkg: pkg, label: label, a: am.a, m: (parse(raw, pkg, label) || {}).m || '', why: no, text: mask(raw) });
      return { ok: true, added: false, msg: no };
    }
    return addPay(s, raw, SMS_PKGS[pkg] ? 'sms' : pkg === KAKAO ? 'kakao' : 'app', pkg, label, ts);
  }

  function addSignal(s, a, ts, kind) {
    s.signals = s.signals.filter(function (g) { return ts - g.ts < WINDOW; });
    for (var i = s.tx.length - 1; i >= 0; i--) {
      var t = s.tx[i];
      if (t.src === 'cash' || t.src === 'hand' || t.src === 'card' || t.sig || t.a <= 0) continue;
      if (Math.abs(ts - (t.ts || 0)) >= WINDOW) continue;
      if (a === -1 ? !(t.shared && t.who === 'pending') : t.a !== a) continue;
      t.sig = 1;
      if (t.shared && t.by !== 'user' && !t.gift && t.who !== 'me') { t.who = 'me'; t.why = kind + ' 알림 같이 옴'; delete t.sug; }
      return { ok: true, added: false, msg: kind + ' 알림 확인 → ' + t.m + ' ' + fmt(t.a) + '원을 ' + WHO.me + ' 결제로 정리했어요' };
    }
    s.signals.push({ a: a, ts: ts, kind: kind });
    return { ok: true, added: false, msg: kind + ' 알림은 지출로 세지 않고, 3분 안에 오는 카드 결제와 짝만 맞춰요' };
  }

  function addPay(s, raw, src, pkg, label, ts) {
    var p = parse(raw, pkg, label);
    if (!p) return { ok: false, added: false, msg: '금액(○○원)을 찾지 못했어요. 알림 내용 전체를 넣어 주세요.' };
    var day = dayOf(p.at, ts), dup = null, i;
    for (i = s.tx.length - 1; i >= 0; i--) if (isDup(s.tx[i], p, src, pkg, ts, day)) { dup = s.tx[i]; break; }
    if (dup) {
      if (/알 수 없는/.test(dup.m) && !/알 수 없는/.test(p.m)) { dup.m = p.m; dup.c = p.c; }
      if (!dup.acc && p.acc) dup.acc = p.acc;
      if (!dup.at && p.at) dup.at = p.at;
      dup.dupN = (dup.dupN || 0) + 1;
      return { ok: true, added: false, msg: '같은 결제가 이미 ' + SRCN[dup.src] + '로 들어와서 한 번만 셌어요' };
    }
    var w = decideWho(s, p, raw, ts, true);
    var t = { id: newId(s, 'u', ts), ym: day.ym, d: day.d, m: p.m, a: p.a, c: catOf(s, p.m, p.c), src: src, ts: ts, shared: p.shared, who: w.who, why: w.why };
    if (p.card) t.card = p.card;
    if (pkg) { t.pkg = pkg; t.app = label || ''; }
    if (p.at) t.at = p.at;
    if (p.acc) t.acc = p.acc;
    if (w.sug) t.sug = w.sug;
    if (w.sig) t.sig = 1;
    if (w.gift) t.gift = 1;
    if (w.by) t.by = w.by;
    t.raw = mask(raw);
    if (!p.a && p.fx) { t.a = 0; t.fx = p.fx; t.needKrw = true; }
    s.tx.push(t);
    return finish(s, t, src);
  }
  function finish(s, t, src) {
    var q = QUOTES[Math.floor(Math.random() * QUOTES.length)];
    s.last = { m: t.m, a: t.a, c: t.c, q: q, src: t.src, who: t.who, why: t.why };
    var msg = (SRCN[src] || '') + ' · ' + t.m + ' · ' + (t.needKrw ? t.fx : fmt(t.a) + '원') + ' → ' + catName(t.c) + (t.a < 0 ? ' (취소 반영)' : '') +
      (t.shared ? ' · ' + whoName(t.who) + (t.why ? ' (' + t.why + ')' : '') : '') + (t.needKrw ? ' · 맨 위에서 원화 금액을 넣어 주세요' : '');
    return { ok: true, added: true, msg: msg, notify: payNote(s, t, q) };
  }

  /* ---------- 합계와 휴대폰 알림 글 ---------- */
  function totals(s, ym) {
    var by = {}, spent = 0;
    CATS.forEach(function (c) { by[c.id] = 0; });
    s.tx.forEach(function (t) { if (t.ym === ym && (t.who || 'me') === 'me' && !t.hold) { by[t.c] = (by[t.c] || 0) + t.a; spent += t.a; } });
    return { by: by, spent: spent, remain: s.budget - spent };
  }
  function sumWho(s, ym, v) { return s.tx.reduce(function (x, t) { return x + (t.ym === ym && t.who === v ? t.a : 0); }, 0); }
  function payNote(s, t, q) {
    var won = fmt(Math.abs(t.a)) + '원' + (t.a < 0 ? ' 취소' : ''), T = totals(s, t.ym), nid = (t.ts || 0) % 1000000;
    if (t.needKrw) return { ch: 'pay', id: nid, title: t.m + ' ' + t.fx + ' · 해외 결제', body: '눌러서 원화 금액을 넣어 주세요\n카드앱에 찍힌 원화 금액을 앱 맨 위에 넣으면 돼요' };
    if (t.who === 'mg') return { ch: 'pay', id: nid, title: t.m + ' ' + won + ' · ' + WHO.mg + ' 사용분', body: WHO.me + ' 예산에선 빠져요 · 이번 달 ' + WHO.mg + ' ' + fmt(sumWho(s, t.ym, 'mg')) + '원' };
    if (t.who === 'pending') return { ch: 'pay', id: nid, title: t.m + ' ' + won + ' · ' + (t.card || '카드'), body: '누가 쓴 결제인지 앱에서 ' + WHO.me + '/' + WHO.mg + '를 골라 주세요' };
    var lim = 0, sp = T.by[t.c] || 0, warn = '';
    CATS.forEach(function (c) { if (c.id === t.c) lim = c.limit * s.budget / BASE; });
    if (lim && sp > lim) warn = '\n' + catName(t.c) + ' 한도 ' + fmt(sp - lim) + '원 초과!';
    else if (lim && sp >= lim * .9) warn = '\n' + catName(t.c) + ' 한도 ' + Math.floor(sp / lim * 100) + '% 찼어요';
    return { ch: 'pay', id: nid, title: t.m + ' ' + won + ' · ' + catName(t.c), body: '이번 달 남은 돈 ' + fmt(T.remain) + '원' + warn + '\n“' + q[0] + '” — ' + q[1] };
  }
  function settleNote(s, ts) {
    var ym = ymOf(ts), l = s.tx.filter(function (t) { return t.ym === ym; });
    var mg = l.filter(function (t) { return t.who === 'mg'; }), pd = l.filter(function (t) { return t.who === 'pending'; }).length;
    var fv = l.filter(function (t) { return t.who === 'mom' || t.who === 'imo'; }), add = function (a) { return a.reduce(function (x, t) { return x + t.a; }, 0); };
    if (!mg.length && !pd && !fv.length) return null;
    return { ch: 'settle', id: 424242, settle: true, title: WHO.mg + ' 정산 보낼 시간이에요', body: WHO.mg + ' 사용 ' + mg.length + '건 ' + fmt(add(mg)) + '원' +
      (fv.length ? ' · ' + WHO.mom + '·' + WHO.imo + ' 부탁 ' + fmt(add(fv)) + '원' : '') + (pd ? ' · 확인 필요 ' + pd + '건' : '') + '\n눌러서 정산 메시지를 카톡으로 보내세요' };
  }

  /* ---------- 잘못 들어간 옛 기록 찾기 ---------- */
  function suspects(s) {
    var out = [], used = {}, by = {};
    s.tx.forEach(function (t) { if (t.shared) (by[t.a] = by[t.a] || []).push(t); });
    var auto = function (t) { return t.src === 'app' || t.src === 'kakao' || t.src === 'sms'; };
    s.tx.forEach(function (t) {
      if (!auto(t) || t.shared || t.keep || !t.a || t.by === 'user' || (t.pkg && t.card)) return;
      var why = '';
      if (/거절금액|승인\s*거절/.test(t.m)) why = '승인 거절된 결제';
      else if (t.m.length > 40 && NOTICE.test(t.m)) why = '배송·공지 글';
      else for (var i = 0, l = by[t.a] || []; i < l.length; i++) {
        var o = l[i];
        if (used[o.id]) continue;
        // 명세서로 채운 결제는 시각을 모르니 날짜로 본다. 이때는 카드사 글이 아닌 것만
        if (auto(o) ? Math.abs((o.ts || 0) - (t.ts || 0)) >= WINDOW : !(o.src === 'card' && o.ym === t.ym && Math.abs(o.d - t.d) <= 1 && !/가맹점명/.test(t.m))) continue;
        used[o.id] = 1; why = '현대카드 결제와 겹침: ' + o.m; break;
      }
      // 명세서와 맞춘 달에, 카드 이름 없이 남은 예전 앱 알림. 가게 이름이 있으면 진짜일 수 있어 체크를 풀어 둔다(ask)
      var ask = false;
      if (!why && t.src === 'app' && !t.card && !t.pkg && s.stmtDone && s.stmtDone[t.ym]) {
        ask = !/알 수 없는|…$/.test(t.m);
        why = ask ? '현대카드 내역에 없어요. 다른 방법으로 낸 게 아니면 빼 주세요' : '현대카드 내역에 없는 앱 알림';
      }
      if (why) out.push({ id: t.id, ym: t.ym, d: t.d, m: t.m, a: t.a, why: why, ask: ask });
    });
    return out;
  }

  /* ---------- 명세서 비교 ---------- */
  function pgShop(m) { return tidyShop(String(m).replace(/^(한국정보통신|카카오|나이스|PAYCO_NICE|PAYCO|토스페이먼츠|씨제이시스템즈(\(주\))?|NICE|KCP|이니시스)\s*[\u2010-\u2015-]\s*(?=\S)/i, '')); }
  function diff(s, st) {
    var rows = st.rows.map(function (r, i) { return { i: i, d: r.d, a: r.a, m: pgShop(r.m), full: r.m, who: r.who || '', c: r.c || '' }; });
    var app = s.tx.filter(function (t) { return t.ym === st.ym && t.shared; });
    var ru = {}, au = {}, pairs = [];
    function pass(ok) {
      rows.forEach(function (r) {
        if (ru[r.i]) return;
        for (var j = 0; j < app.length; j++) if (!au[app[j].id] && ok(r, app[j])) { ru[r.i] = 1; au[app[j].id] = 1; pairs.push({ r: r, t: app[j] }); return; }
      });
    }
    pass(function (r, t) { return r.a === t.a && r.d === t.d && nearShop(r.m, t.m); });
    pass(function (r, t) { return r.a === t.a && Math.abs(r.d - t.d) <= 1 && nearShop(r.m, t.m); });
    pass(function (r, t) { return r.a === t.a && r.d === t.d; });
    // 결제했다가 취소한 쌍은 명세서에 안 나오는 것이 정상
    app.forEach(function (c) {
      if (c.a >= 0 || au[c.id]) return;
      for (var j = 0; j < app.length; j++) { var o = app[j]; if (!au[o.id] && o.a === -c.a && (nearShop(o.m, c.m) || /알 수 없는/.test(o.m + c.m))) { au[o.id] = 1; au[c.id] = 1; return; } }
    });
    // 관리비·상품권처럼 알림과 명세서 날짜가 며칠 다른 결제
    pass(function (r, t) { return r.a === t.a && Math.abs(r.d - t.d) <= 10 && (nearShop(r.m, t.m) || /알 수 없는/.test(t.m)); });
    pass(function (r, t) { return (t.needKrw || t.fx) && Math.abs(r.d - t.d) <= 1 && nearShop(r.m, t.m); });
    pass(function (r, t) { return Math.abs(r.d - t.d) <= 1 && nearShop(r.m, t.m) && t.a > 0 && r.a > 0 && Math.abs(r.a - t.a) <= Math.max(r.a, t.a) * .2; });
    var out = { ym: st.ym, n: rows.length, same: 0, miss: [], extra: [], amt: [], who: [], cat: [], sum: { stmt: 0, me: 0, mg: 0, etc: 0, pending: 0 } };
    pairs.forEach(function (x) {
      if (x.r.a !== x.t.a) out.amt.push({ id: x.t.id, i: x.r.i, d: x.r.d, m: x.t.m, a: x.t.a, b: x.r.a, fx: x.t.needKrw ? x.t.fx : '' });
      else out.same++;
      if (x.r.who && x.r.who !== x.t.who) out.who.push({ id: x.t.id, d: x.r.d, m: x.r.m, a: x.r.a, from: x.t.who, to: x.r.who });
      if (x.r.c && x.r.c !== x.t.c && x.t.cBy !== 'user') out.cat.push({ id: x.t.id, d: x.r.d, m: x.t.m, a: x.r.a, from: x.t.c, to: x.r.c });
    });
    rows.forEach(function (r) { out.sum.stmt += r.a; if (!ru[r.i]) { var w = stmtWho(s, r); out.miss.push({ i: r.i, d: r.d, m: r.m, a: r.a, who: w.who, why: w.why, sug: w.sug || '', c: r.c || catOf(s, r.m, classify(r.m)) }); } });
    // 월말 결제는 카드사 확정이 늦을 수 있어 바로 빼라고 하지 않는다
    var end = new Date(+st.ym.slice(0, 4), +st.ym.slice(5), 0).getDate();
    app.forEach(function (t) { if (!au[t.id]) out.extra.push({ id: t.id, d: t.d, m: t.m, a: t.a, who: t.who, late: t.d > end - 3 }); });
    pairs.forEach(function (x) { var v = x.r.who || x.t.who; out.sum[v === 'me' || v === 'mg' || v === 'pending' ? v : 'etc'] += x.r.a; });
    out.miss.forEach(function (x) { out.sum[x.who === 'me' || x.who === 'mg' || x.who === 'pending' ? x.who : 'etc'] += x.a; });
    out.clean = !out.miss.length && !out.extra.length && !out.amt.length && !out.who.length && !out.cat.length;
    out.pairs = pairs.map(function (x) { return [x.t.id, x.r.i]; });
    return out;
  }
  function stmtWho(s, r) {
    if (r.who) return { who: r.who, why: '명세서 파일에 적힌 대로' };
    return decideWho(s, { a: r.a, m: r.m, shared: true, payco: PAYCO.test(r.full), cancel: r.a < 0 }, r.full, 0, false);
  }
  function stmtLine(d) {
    var n = +d.ym.slice(5);
    if (d.clean) return { title: n + '월 비교 끝 · 모두 맞아요', body: '명세서 ' + d.n + '건 ' + fmt(d.sum.stmt) + '원이 앱 기록과 같아요' };
    var b = [];
    if (d.miss.length) b.push('빠진 결제 ' + d.miss.length + '건');
    if (d.extra.length) b.push('명세서에 없는 기록 ' + d.extra.length + '건');
    if (d.amt.length) b.push('금액이 다른 결제 ' + d.amt.length + '건');
    if (d.who.length) b.push('쓴 사람이 다른 결제 ' + d.who.length + '건');
    if (d.cat.length) b.push('분야가 다른 결제 ' + d.cat.length + '건');
    return { title: n + '월 비교 끝 · 확인할 것이 있어요', body: b.join(' · ') + '\n눌러서 확인하고 한 번에 맞추세요' };
  }

  /* ---------- 명령 ---------- */
  function find(s, id) { for (var i = 0; i < s.tx.length; i++) if (s.tx[i].id === id) return s.tx[i]; return null; }
  function learn(s, t, v) { if (t.shared && (v === 'me' || v === 'mg') && !/쿠팡|알 수 없는/.test(t.m)) s.rules[t.m] = v; }
  function without(a, id) { return a.filter(function (x) { return x.id !== id; }); }

  var CMD = {
    notice: notice,
    ingest: function (s, a) {  // 화면에서 직접 붙여 넣은 알림
      var raw = a.text || '', am = amountOf(raw);
      if (OTP.test(raw)) return { ok: false, msg: '인증번호 알림은 저장하지 않아요' };
      if (!am) return { ok: false, msg: '금액(○○원)을 찾지 못했어요. 알림 내용 전체를 넣어 주세요.' };
      if (WALLET_TEXT.test(raw) && !/승인/.test(raw) || (/주문\s*(이\s*)?완료/.test(raw) && !/승인/.test(raw))) return addSignal(s, am.a || -1, a.ts, WALLET_TEXT.test(raw) ? '삼성페이' : '쇼핑앱 주문');
      var no = whyNot(raw); if (no) return { ok: false, msg: '지출로 넣지 않았어요: ' + no };
      return addPay(s, raw, a.src || 'sms', '', '', a.ts);
    },
    manual: function (s, a) {
      var v = Math.round(+a.a) || 0; if (v <= 0) return { ok: false, msg: '금액을 숫자로 넣어 주세요.' };
      // 날짜를 고르면 그날 결제로 넣는다 (알림을 놓친 지난 결제)
      var now = dayOf('', a.ts), ts = a.ts, dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(a.date || ''), old = false;
      if (dm && a.date !== now.ym + '-' + p2(now.d)) {
        ts = new Date(+dm[1], +dm[2] - 1, +dm[3], 12).getTime(); old = true;
        if (ts > a.ts) return { ok: false, msg: '아직 오지 않은 날짜예요.' };
      }
      var card = a.pay === 'shinhan' ? '신한카드' : a.pay === 'hyundai' ? '현대카드' : '', sh = a.pay === 'hyundai';
      var m = tidyShop(a.m) || (card ? card + ' 결제' : '현금 지출'), c = CATS.some(function (x) { return x.id === a.c; }) ? a.c : catOf(s, m, classify(m));
      var w = decideWho(s, { a: v, m: m, shared: sh, payco: PAYCO.test(m) }, m, ts, !old), day = dayOf('', ts);
      var t = { id: newId(s, 'u', ts), ym: day.ym, d: day.d, m: m, a: v, c: c, src: card ? 'hand' : 'cash', ts: ts, shared: sh, who: w.who, why: w.why };
      if (card) t.card = card; if (w.sug) t.sug = w.sug;
      s.tx.push(t);
      var out = finish(s, t, t.src); out.ym = day.ym;
      if (day.ym !== now.ym) delete out.notify;
      return out;
    },
    setWho: function (s, a) {
      var t = find(s, a.id); if (!t || !WHO[a.v]) return { ok: false };
      t.who = a.v; t.by = 'user'; t.why = whoName(a.v) + '로 직접 선택'; delete t.sug;
      if (a.learn) learn(s, t, a.v);
      return { ok: true };
    },
    setCat: function (s, a) {  // 분야 고치기. 같은 가게는 다음부터 그렇게 나눈다
      var t = find(s, a.id); if (!t || !CATS.some(function (x) { return x.id === a.c; })) return { ok: false };
      t.c = a.c; t.cBy = 'user'; learnCat(s, t.m, a.c);
      return { ok: true, learned: catOf(s, t.m, classify(t.m)) === a.c && !/쿠팡|네이버페이|알 수 없는/.test(t.m) ? t.m : '' };
    },
    applySug: function (s) {
      var n = 0;
      s.tx.forEach(function (t) { if (t.who === 'pending' && t.sug) { t.who = t.sug; t.why = '추천대로 ' + whoName(t.sug); learn(s, t, t.sug); delete t.sug; n++; } });
      return { ok: true, n: n };
    },
    setAmount: function (s, a) { var t = find(s, a.id), v = Math.round(+a.a) || 0; if (!t || v <= 0) return { ok: false }; t.a = v; t.needKrw = false; return { ok: true }; },
    setBudget: function (s, a) { var v = Math.round(+a.v) || 0; if (v > 0) s.budget = v; return { ok: v > 0 }; },
    del: function (s, a) { s.tx = without(s.tx, a.id); return { ok: true }; },
    // "결제 아님": 지출에서 빼고 걸러낸 알림 목록으로 옮긴다 (되돌릴 수 있게)
    notPay: function (s, a) {
      var t = find(s, a.id); if (!t) return { ok: false };
      s.tx = without(s.tx, a.id);
      block(s, { ts: t.ts || a.ts, pkg: t.pkg || '', label: t.app || '', a: t.a, m: t.m, why: '결제 아님으로 뺌', text: t.raw || '', tx: t });
      var can = !!t.pkg && !SMS_PKGS[t.pkg] && t.pkg !== KAKAO && !PAY_PKG.test(t.pkg);
      return { ok: true, pkg: can ? t.pkg : '', label: t.app || '', msg: '지출에서 뺐어요' };
    },
    blockedAdd: function (s, a) {
      var b = null; s.blocked.forEach(function (x) { if (x.id === a.id) b = x; }); if (!b) return { ok: false };
      s.blocked = without(s.blocked, a.id);
      if (b.tx) { b.tx.keep = true; s.tx.push(b.tx); return { ok: true, msg: '다시 지출에 넣었어요' }; }
      var p = parse(b.text, b.pkg, b.label) || { a: b.a, m: b.m, c: classify(b.m) }, day = dayOf(p.at, b.ts);
      var w = decideWho(s, p, b.text, b.ts, false);
      var t = { id: newId(s, 'u', b.ts), ym: day.ym, d: day.d, m: p.m || '알 수 없는 가맹점', a: p.a || b.a, c: p.c, src: 'app', ts: b.ts, shared: !!p.shared, who: w.who, why: w.why, pkg: b.pkg, app: b.label, keep: true };
      if (p.card) t.card = p.card; if (w.sug) t.sug = w.sug; if (!t.a && p.fx) { t.fx = p.fx; t.needKrw = true; }
      s.tx.push(t);
      return { ok: true, msg: t.m + ' ' + fmt(t.a) + '원을 지출에 넣었어요' };
    },
    blockedClear: function (s) { s.blocked = []; return { ok: true }; },
    appMode: function (s, a) {
      if (['pay', 'signal', 'ignore'].indexOf(a.mode) < 0) return { ok: false };
      var x = s.apps[a.pkg] || (s.apps[a.pkg] = { n: 0 }); x.mode = a.mode; if (a.label) x.label = a.label;
      if (a.mode === 'ignore') s.blocked = s.blocked.filter(function (b) { return !(b.pkg === a.pkg && b.ask); });
      else s.blocked.forEach(function (b) { if (b.pkg === a.pkg) b.ask = false; });
      return { ok: true };
    },
    clean: function (s, a) {  // 사용자가 확인한 옛 기록 정리
      var ids = {}, n = 0; (a.ids || []).forEach(function (i) { ids[i] = 1; });
      suspects(s).forEach(function (x) { if (!ids[x.id]) return; var t = find(s, x.id); s.tx = without(s.tx, x.id); block(s, { ts: t.ts, pkg: '', label: '', a: t.a, m: t.m, why: x.why, text: '', tx: t }); n++; });
      return { ok: true, n: n };
    },
    keepAll: function (s, a) { (a.ids || []).forEach(function (i) { var t = find(s, i); if (t) t.keep = true; }); return { ok: true }; },
    stmtSave: function (s, a) {
      var st = a.stmt; if (!st || !st.rows || !st.rows.length) return { ok: false, msg: '내역을 찾지 못했어요' };
      st.ts = a.ts; s.stmt = st;
      var d = diff(s, st), l = st.ok ? stmtLine(d) : { title: '내역 파일의 합계가 안 맞아요', body: (st.problem || '') + '\n눌러서 확인해 주세요' };
      if (st.ok && d.clean) { s.stmtDone = s.stmtDone || {}; s.stmtDone[st.ym] = a.ts; d.pairs.forEach(function (q) { var t = find(s, q[0]); if (t) t.imp = true; }); }
      return { ok: true, clean: d.clean, note: { ch: 'settle', id: 434343, stmt: true, title: l.title, body: l.body } };
    },
    stmtApply: function (s, a) {
      var st = s.stmt; if (!st) return { ok: false, msg: '비교할 명세서가 없어요' };
      if (!st.ok) return { ok: false, msg: '합계가 맞지 않는 파일이라 기록을 바꾸지 않았어요' };
      var skip = {}, d = diff(s, st), n = 0; (a.skip || []).forEach(function (x) { skip[x] = 1; });
      d.amt.forEach(function (x) { if (skip['a' + x.i]) return; var t = find(s, x.id); t.a = x.b; t.needKrw = false; t.imp = true; n++; });
      d.who.forEach(function (x) { if (skip['w' + x.id]) return; var t = find(s, x.id); t.who = x.to; t.by = 'user'; t.why = '명세서 파일에 적힌 대로'; delete t.sug; n++; });
      d.extra.forEach(function (x) { if (skip['x' + x.id]) return; var t = find(s, x.id); s.tx = without(s.tx, x.id); block(s, { ts: t.ts, pkg: t.pkg || '', label: t.app || '', a: t.a, m: t.m, why: '명세서에 없어서 뺌', text: '', tx: t }); n++; });
      var y = +st.ym.slice(0, 4), mo = +st.ym.slice(5);
      d.miss.forEach(function (x) {
        if (skip['m' + x.i]) return;
        var ts = new Date(y, mo - 1, x.d, 12).getTime() + x.i;
        var t = { id: newId(s, 'c', ts), ym: st.ym, d: x.d, m: x.m, a: x.a, c: x.c, src: 'card', ts: ts, imp: true, card: '현대카드', shared: true, who: x.who, why: x.why };
        if (x.sug) t.sug = x.sug; s.tx.push(t); n++;
      });
      d.pairs.forEach(function (q) { var t = find(s, q[0]), r = st.rows[q[1]]; if (!t) return; t.imp = true; t.d = r.d; if (/알 수 없는/.test(t.m)) { t.m = pgShop(r.m); t.c = catOf(s, t.m, classify(t.m)); } });
      if (!skip.c) { d.cat.forEach(function (x) { var t = find(s, x.id); t.c = x.to; learnCat(s, t.m, x.to); n++; }); d.miss.forEach(function (x) { learnCat(s, x.m, x.c); }); }
      s.stmtDone = s.stmtDone || {}; s.stmtDone[st.ym] = a.ts;
      return { ok: true, n: n, msg: n + '건을 명세서에 맞췄어요' };
    },
    // 내보낸 기록 되살리기: 이미 있는 것은 두고 없는 것만 더한다
    restore: function (s, a) {
      var x = a.data; if (!x || x.app !== '지출 브레이크' || !Array.isArray(x.tx)) return { ok: false, msg: '지출 브레이크 기록 파일이 아니에요' };
      var has = {}, add = [], empty = !s.tx.length, k;
      s.tx.forEach(function (t) { has[t.id] = 1; });
      x.tx.forEach(function (t) {
        if (!t || typeof t.a !== 'number' || !/^\d{4}-\d{2}$/.test(t.ym) || !/^[\w.\-]+$/.test(t.id) || has[t.id]) return;
        has[t.id] = 1; add.push(t);
      });
      s.tx = add.concat(s.tx);
      if (empty && x.budget > 0) s.budget = Math.round(x.budget);
      for (k in x.rules || {}) if (empty || !s.rules[k]) s.rules[k] = x.rules[k];
      for (k in x.apps || {}) if (!s.apps[k] || !s.apps[k].mode) s.apps[k] = x.apps[k];
      for (k in x.cats || {}) { s.cats = s.cats || {}; if (!s.cats[k]) s.cats[k] = x.cats[k]; }
      if (x.stmtDone) { s.stmtDone = s.stmtDone || {}; for (k in x.stmtDone) if (!s.stmtDone[k]) s.stmtDone[k] = x.stmtDone[k]; }
      return { ok: true, n: add.length, msg: add.length ? '기록 ' + add.length + '건을 가져왔어요' : '이미 모두 들어 있어요' };
    },
    stmtClose: function (s) { delete s.stmt; return { ok: true }; },
    settle: function (s, a) { var n = settleNote(s, a.ts); return { ok: true, notify: n }; },
    // 명세서 받을 때가 됐는지: 매달 5일부터, 지난달을 아직 비교하지 않았으면 한 번 알림
    remind: function (s, a) {
      var d = new Date(a.ts); if (d.getDate() < 5) return { ok: true };
      var pv = new Date(d.getFullYear(), d.getMonth() - 1, 1, 12), ym = ymOf(pv.getTime());
      if ((s.stmtDone && s.stmtDone[ym]) || s.reminded === ym || (s.stmt && s.stmt.ym === ym)) return { ok: true };
      s.reminded = ym;
      return { ok: true, notify: { ch: 'settle', id: 444444, title: (pv.getMonth() + 1) + '월 명세서 비교할 시간이에요', body: '피클에게 ' + (pv.getMonth() + 1) + '월 현대카드 내역을 받아 다운로드 폴더에 저장하세요\n파일 이름에 현대카드가 들어 있으면 앱이 알아서 비교해요' } };
    }
  };
  var READ = { suspects: 1, ui: 1 };
  READ.ui = function (s, a) {
    var cur = ymOf(a.ts), sel = /^\d{4}-\d{2}$/.test(a.ym || '') ? a.ym : cur, ms = {}; ms[cur] = 1;
    s.tx.forEach(function (t) { if (t.ym) ms[t.ym] = 1; });
    return {
      budget: s.budget, total: s.tx.length, done: isDone(s, sel, cur), ym: sel, months: Object.keys(ms).sort(), tx: s.tx.filter(function (t) { return t.ym === sel; }), rules: s.rules, last: s.last || null,
      apps: s.apps, blocked: s.blocked.slice().reverse(), suspects: suspects(s), stmt: s.stmt ? { ym: s.stmt.ym, file: s.stmt.file, ok: s.stmt.ok, problem: s.stmt.problem, done: !!(s.stmtDone && s.stmtDone[s.stmt.ym]), diff: diff(s, s.stmt) } : null
    };
  };
  // 명세서와 맞춘 달인지 (예전에 명세서로 채운 달도)
  function isDone(s, ym, cur) {
    if (s.stmtDone && s.stmtDone[ym]) return true;
    var sh = s.tx.filter(function (t) { return t.ym === ym && t.shared; });
    return ym < cur && sh.length > 0 && sh.every(function (t) { return t.imp; });
  }
  READ.suspects = function (s) { return suspects(s); };

  /** 앱과 화면이 부르는 유일한 입구. 글자(JSON)를 받고 글자(JSON)를 돌려준다. */
  function run(cmd, stateText, argText) {
    var s = norm0(stateText ? JSON.parse(stateText) : null), a = argText ? JSON.parse(argText) : {};
    if (!a.ts) a.ts = new Date().getTime();
    if (READ[cmd]) return JSON.stringify({ out: READ[cmd](s, a) });
    if (!CMD[cmd]) return JSON.stringify({ out: { ok: false, msg: '모르는 기능이에요' } });
    var out = CMD[cmd](s, a), note = out.notify || null; delete out.notify;
    return JSON.stringify({ state: s, out: out, notify: note });
  }

  /** 새로 받은 규칙을 쓰기 전에 앱이 스스로 해 보는 시험. 하나라도 틀리면 새 규칙을 버린다. */
  function selfTest() {
    var ts = new Date(2026, 9, 29, 7, 38).getTime(), s = null, r, bad = [];
    function go(pkg, label, text, dt) { r = JSON.parse(run('notice', s, JSON.stringify({ pkg: pkg, label: label, title: '', text: text, ts: ts + (dt || 0) }))); s = JSON.stringify(r.state); return r.state.tx; }
    var t = go('com.samsung.android.messaging', '메시지', '[Web발신]\n신한(1234)해외승인 홍*동 KRW\n12,500       (SE)10/29 07:37\nALIEXPRESS 누적442,914원');
    if (t.length !== 1 || t[0].a !== 12500 || t[0].m !== 'ALIEXPRESS') bad.push('sms');
    if (go('com.pickle.app', '피클', '현대카드 9,900원 결제 완료', 1000).length !== 1) bad.push('pickle');
    if (go('com.hyundaicard.appcard', '현대카드', '현대카드 승인 거절\n5,000원 10/29 07:39 가게', 2000).length !== 1) bad.push('reject');
    t = go('com.hyundaicard.appcard', '현대카드', '현대카드 승인\n홍*동\n3,000원 일시불\n10/29 07:40\n시험가게\n누적 10,000원', 3000);
    if (t.length !== 2 || t[1].a !== 3000 || t[1].m !== '시험가게' || !t[1].shared) bad.push('app');
    return bad.length ? 'fail:' + bad.join(',') : 'ok';
  }

  return {
    VERSION: VERSION, run: run, selfTest: selfTest, CATS: CATS, WHO: WHO, CARD: CARD, CARDNO: CARDNO, PAYDAY: PAYDAY, showName: showName, SRCN: SRCN, QUOTES: QUOTES,
    classify: classify, chainKey: chainKey, fmt: fmt, parse: parse, amountOf: amountOf, diff: diff, suspects: suspects, norm: norm, defaultMode: defaultMode, tidyShop: tidyShop
  };
})();
