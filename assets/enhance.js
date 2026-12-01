/* 증빙서류 자동 보정: 휴대폰으로 찍은 서류 사진을 스캔본처럼 (배경 흰색, 글씨 진하게, 직인 색 유지)
   원본(Firebase)은 그대로 두고, 교사 화면에서 보기·인쇄할 때만 보정본을 씀 */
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
  window.DOCFIX = { enhance: enhance, enhanceList: enhanceList };
})();
