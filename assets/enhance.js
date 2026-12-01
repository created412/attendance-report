/* 증빙서류 자동 보정: 휴대폰으로 찍은 서류 사진을 스캔본처럼 (배경 흰색, 글씨 진하게, 직인 색 유지)
   원본(Firebase)은 그대로 두고, 교사 화면에서 보기·인쇄할 때만 보정본을 씀
   check(): 학생 업로드 때 종이가 울거나 구겨졌거나 비뚤게 찍힌 사진을 걸러냄 */
(function () {
  var cache = {};
  function loadImg(src) {
    return new Promise(function (res, rej) { var i = new Image(); i.onload = function () { res(i); }; i.onerror = rej; i.src = src; });
  }
  // 1채널 배열 최대값 필터(가로·세로 분리)
  function maxFilter(a, w, h, r) {
    var t = new Float32Array(a.length), o = new Float32Array(a.length), x, y, k, m;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) { m = 0; for (k = -r; k <= r; k++) { var xx = x + k; if (xx >= 0 && xx < w && a[y * w + xx] > m) m = a[y * w + xx]; } t[y * w + x] = m; }
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) { m = 0; for (k = -r; k <= r; k++) { var yy = y + k; if (yy >= 0 && yy < h && t[yy * w + x] > m) m = t[yy * w + x]; } o[y * w + x] = m; }
    return o;
  }
  function boxBlur(a, w, h, r) {
    var t = new Float32Array(a.length), o = new Float32Array(a.length), x, y, k, s, n;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) { s = 0; n = 0; for (k = -r; k <= r; k++) { var xx = x + k; if (xx >= 0 && xx < w) { s += a[y * w + xx]; n++; } } t[y * w + x] = s / n; }
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) { s = 0; n = 0; for (k = -r; k <= r; k++) { var yy = y + k; if (yy >= 0 && yy < h) { s += t[yy * w + x]; n++; } } o[y * w + x] = s / n; }
    return o;
  }
  function enhance(src, opt) {
    opt = opt || {};
    if (!src || src.indexOf('data:image') !== 0) return Promise.resolve(src);
    if (cache[src]) return cache[src];
    var p = loadImg(src).then(function (img) {
      var W = img.naturalWidth, H = img.naturalHeight;
      var MAX = 1800, sc0 = Math.min(1, MAX / Math.max(W, H));
      W = Math.round(W * sc0); H = Math.round(H * sc0);
      var c = document.createElement('canvas'); c.width = W; c.height = H;
      var ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0, W, H);
      var id = ctx.getImageData(0, 0, W, H), d = id.data;
      // 배경(종이) 밝기 추정: 1/4 축소 → 글씨 지우기(최대값 필터) → 부드럽게
      var w = Math.max(1, Math.round(W / 4)), h = Math.max(1, Math.round(H / 4));
      var sc = document.createElement('canvas'); sc.width = w; sc.height = h;
      var sctx = sc.getContext('2d'); sctx.imageSmoothingQuality = 'high'; sctx.drawImage(c, 0, 0, w, h);
      var sd = sctx.getImageData(0, 0, w, h);
      var ch = [0, 1, 2].map(function (k) { var a = new Float32Array(w * h); for (var i = 0; i < w * h; i++) a[i] = sd.data[i * 4 + k]; return a; });
      ch = ch.map(function (a) { a = maxFilter(a, w, h, 5); a = boxBlur(a, w, h, 6); a = boxBlur(a, w, h, 6); return a; });
      for (var i = 0; i < w * h; i++) { sd.data[i * 4] = ch[0][i]; sd.data[i * 4 + 1] = ch[1][i]; sd.data[i * 4 + 2] = ch[2][i]; sd.data[i * 4 + 3] = 255; }
      sctx.putImageData(sd, 0, 0);
      var bc = document.createElement('canvas'); bc.width = W; bc.height = H;
      var bctx = bc.getContext('2d'); bctx.imageSmoothingQuality = 'high'; bctx.drawImage(sc, 0, 0, W, H);
      var bd = bctx.getImageData(0, 0, W, H).data;
      // 나누기(조명 보정) + 레벨 + 직인 색 살리기
      var black = opt.black != null ? opt.black : 0.35, white = opt.white != null ? opt.white : 0.9, gamma = opt.gamma || 1.3, sat = opt.sat || 2.2, ct = opt.ct || 0.05;
      var lut = new Uint8ClampedArray(1301);
      function lv(v) { v = (v - black) / (white - black); v = v < 0 ? 0 : v > 1 ? 1 : v; return Math.pow(v, gamma); }
      for (i = 0; i <= 1300; i++) lut[i] = Math.round(lv(i / 1000) * 255);
      for (i = 0; i < d.length; i += 4) {
        var r = Math.min(d[i] / Math.max(bd[i], 1), 1.3), g = Math.min(d[i + 1] / Math.max(bd[i + 1], 1), 1.3), b = Math.min(d[i + 2] / Math.max(bd[i + 2], 1), 1.3);
        var Y = 0.299 * r + 0.587 * g + 0.114 * b;
        var cr = r - Y, cg = g - Y, cb = b - Y, cm = Math.max(Math.abs(cr), Math.abs(cg), Math.abs(cb));
        if (cm < ct) { var v = lut[Math.round(Y * 1000)]; d[i] = d[i + 1] = d[i + 2] = v; continue; }
        var Yc = lv(Math.min(Y, 0.97)), wt = Math.min(1, (cm - ct) / 0.08), Ys = Yc * (1 - wt) + Math.min(Yc, 0.72) * wt;
        d[i] = (Ys + cr * sat) * 255; d[i + 1] = (Ys + cg * sat) * 255; d[i + 2] = (Ys + cb * sat) * 255;
      }
      ctx.putImageData(id, 0, 0);
      return c.toDataURL('image/jpeg', 0.9);
    }).catch(function () { return src; });
    cache[src] = p;
    return p;
  }
  // getAttachments 결과([{id,dataUrl}])를 보정본으로 바꿔 줌
  function enhanceList(list) {
    return Promise.all((list || []).map(function (a) {
      if (!a || !a.dataUrl) return a;
      return enhance(a.dataUrl).then(function (u) { var o = {}; for (var k in a) o[k] = a[k]; o.original = a.dataUrl; o.dataUrl = u; return o; });
    }));
  }
  var CHECK = { wave: 3, spread: 4, tilt: 6 };  // 기준값: 평평한 서류는 휨 1 안팎, 구겨진 서류 5~13
  // 서류 사진 상태 검사: 표의 가로줄이 휘었는지(종이 울음·구김), 기울었는지, 줄마다 기울기가 다른지(비스듬히 찍음)
  function analyzeGray(gray, W, H) {
    // 배경 보정 후 어두운 픽셀 마스크
    var w4 = Math.max(1, Math.round(W / 8)), h4 = Math.max(1, Math.round(H / 8)), x, y, i, k;
    var sm = new Float32Array(w4 * h4);
    for (y = 0; y < h4; y++) for (x = 0; x < w4; x++) {
      var m = 0; for (var yy = y * 8; yy < Math.min(H, y * 8 + 8); yy++) for (var xx = x * 8; xx < Math.min(W, x * 8 + 8); xx++) if (gray[yy * W + xx] > m) m = gray[yy * W + xx];
      sm[y * w4 + x] = m;
    }
    sm = boxBlur(maxFilter(sm, w4, h4, 2), w4, h4, 3);
    var dark = new Uint8Array(W * H);
    for (y = 0; y < H; y++) for (x = 0; x < W; x++) {
      var bg = sm[Math.min(h4 - 1, y >> 3) * w4 + Math.min(w4 - 1, x >> 3)];
      if (gray[y * W + x] < bg * 0.82) dark[y * W + x] = 1;
    }
    // 세로로 1px 두껍게 → 살짝 기운 선도 가로로 길게 이어지게
    var thick = new Uint8Array(W * H);
    for (y = 0; y < H; y++) for (x = 0; x < W; x++) if (dark[y * W + x] || (y > 0 && dark[(y - 1) * W + x]) || (y < H - 1 && dark[(y + 1) * W + x])) thick[y * W + x] = 1;
    // 긴 가로 런만 남김
    var L = Math.round(W * 0.05), hl = new Uint8Array(W * H);
    for (y = 0; y < H; y++) { x = 0; while (x < W) { if (!thick[y * W + x]) { x++; continue; } var s = x; while (x < W && thick[y * W + x]) x++; if (x - s >= L) for (k = s; k < x; k++) hl[y * W + k] = 1; } }
    // 연결 요소(8방향)
    var lab = new Int32Array(W * H), comps = [], stack = [];
    for (i = 0; i < W * H; i++) {
      if (!hl[i] || lab[i]) continue;
      var id = comps.length + 1, cols = {}, minx = W, maxx = 0, n = 0; lab[i] = id; stack.push(i);
      while (stack.length) {
        var p = stack.pop(), px = p % W, py = (p - px) / W; n++;
        if (px < minx) minx = px; if (px > maxx) maxx = px;
        var c = cols[px] || (cols[px] = [0, 0]); c[0] += py; c[1]++;
        for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
          var qx = px + dx, qy = py + dy; if (qx < 0 || qy < 0 || qx >= W || qy >= H) continue;
          var q = qy * W + qx; if (hl[q] && !lab[q]) { lab[q] = id; stack.push(q); }
        }
      }
      comps.push({ minx: minx, maxx: maxx, cols: cols, n: n });
    }
    var lines = [];
    comps.forEach(function (c) {
      var span = c.maxx - c.minx; if (span < W * 0.4) return;
      var xs = [], ys = [];
      for (var kx in c.cols) { var v = c.cols[kx]; if (v[1] > 8) continue; xs.push(+kx); ys.push(v[0] / v[1]); }
      if (xs.length < span * 0.5) return;
      var nn = xs.length, mx = 0, my = 0; for (var j = 0; j < nn; j++) { mx += xs[j]; my += ys[j]; } mx /= nn; my /= nn;
      var sxx = 0, sxy = 0; for (j = 0; j < nn; j++) { sxx += (xs[j] - mx) * (xs[j] - mx); sxy += (xs[j] - mx) * (ys[j] - my); }
      var b = sxy / sxx, res = [];
      for (j = 0; j < nn; j++) res.push(Math.abs(ys[j] - (my + b * (xs[j] - mx))));
      res.sort(function (a, b2) { return a - b2; });
      lines.push({ y: my, span: span / W, angle: Math.atan(b) * 180 / Math.PI, wave: res[Math.floor(nn * 0.95)] / W * 1000 });
    });
    return lines;
  }
  function check(src) {
    return loadImg(src).then(function (img) {
      var W0 = img.naturalWidth, H0 = img.naturalHeight, S = 1000 / Math.max(W0, H0);
      var W = Math.round(W0 * S), H = Math.round(H0 * S);
      var c = document.createElement('canvas'); c.width = W; c.height = H;
      var g = c.getContext('2d'); g.drawImage(img, 0, 0, W, H);
      var d = g.getImageData(0, 0, W, H).data, gray = new Float32Array(W * H), grayT = new Float32Array(W * H);
      for (var i = 0; i < W * H; i++) gray[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
      for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) grayT[x * H + y] = gray[y * W + x];
      var a = analyzeGray(gray, W, H), b = analyzeGray(grayT, H, W);
      var lines = b.length > a.length ? b : a;
      var r = { ok: true, reason: '', lines: lines.length, wave: 0, tilt: 0, spread: 0 };
      if (lines.length >= 3) {   // 표 가로줄이 3개 이상 보일 때만 판정 (표 없는 서류는 통과)
        var angs = lines.map(function (l) { return l.angle; });
        var waves = lines.map(function (l) { return l.wave; }).sort(function (p, q) { return p - q; });
        r.wave = waves[Math.floor((waves.length - 1) / 2)];          // 줄 휨 중앙값(가로 1000 기준 px)
        r.tilt = Math.max.apply(null, angs.map(Math.abs));            // 최대 기울기(도)
        r.spread = Math.max.apply(null, angs) - Math.min.apply(null, angs); // 줄마다 기울기 차이(도)
        if (r.wave >= CHECK.wave) { r.ok = false; r.reason = 'wave'; }
        else if (r.spread >= CHECK.spread) { r.ok = false; r.reason = 'perspective'; }
        else if (r.tilt >= CHECK.tilt) { r.ok = false; r.reason = 'tilt'; }
      }
      return r;
    });
  }
  window.DOCFIX = { enhance: enhance, enhanceList: enhanceList, check: check };
})();
