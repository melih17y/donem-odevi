'use strict';
/* OMR görüntü işleme: gri tonlama, eşikleme, bağlantılı bileşenler, köşe işareti bulma,
   yön tespiti (daire), homografi ve baloncuk doluluk analizi. Saf JS, Canvas'tan gelen piksel verisiyle çalışır. */
const OMR = (function () {
  const L = typeof LAYOUT !== 'undefined' ? LAYOUT : require('./layout.js');
  const LET = 'ABCDE';

  // 1) Gri tonlama
  function toGray(rgba, n) {
    const g = new Uint8Array(n);
    for (let i = 0, j = 0; i < n; i++, j += 4) g[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
    return g;
  }

  // 2) Uyarlamalı eşikleme (integral görüntü ile yerel ortalama) -> 1 = koyu
  function binarize(g, w, h) {
    const R = Math.max(8, Math.round(Math.min(w, h) / 40)), iw = w + 1;
    const I = new Uint32Array(iw * (h + 1));
    for (let y = 0; y < h; y++) {
      let row = 0;
      for (let x = 0; x < w; x++) { row += g[y * w + x]; I[(y + 1) * iw + x + 1] = I[y * iw + x + 1] + row; }
    }
    const b = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - R), y1 = Math.min(h, y + R + 1);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - R), x1 = Math.min(w, x + R + 1), a = (x1 - x0) * (y1 - y0);
        const s = I[y1 * iw + x1] - I[y0 * iw + x1] - I[y1 * iw + x0] + I[y0 * iw + x0];
        if (g[y * w + x] * a < s - 18 * a) b[y * w + x] = 1;
      }
    }
    return b;
  }

  // 3) Bağlantılı bileşen analizi (8 komşuluk); içi boş kare/daire adayları
  function candidates(b, w, h) {
    const n = w * h, q = new Int32Array(n), out = [];
    const minS = Math.max(8, Math.min(w, h) * 0.015), maxS = Math.min(w, h) * 0.22;
    let qn = 0;
    for (let i = 0; i < n; i++) {
      if (b[i] !== 1) continue;
      const st = qn; q[qn++] = i; b[i] = 2;
      let head = st, x0 = w, x1 = 0, y0 = h, y1 = 0;
      while (head < qn) {
        const p = q[head++], x = p % w, y = (p / w) | 0;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy; if (yy < 0 || yy >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx; if (xx < 0 || xx >= w) continue;
            const np = yy * w + xx;
            if (b[np] === 1) { b[np] = 2; q[qn++] = np; }
          }
        }
      }
      const area = qn - st, bw = x1 - x0 + 1, bh = y1 - y0 + 1;
      let ok = bw >= minS && bh >= minS && bw <= maxS && bh <= maxS;
      if (ok) { const a = bw / bh; ok = a > 0.6 && a < 1.67; }
      if (ok) { const f = area / (bw * bh); ok = f > 0.24 && f < 0.72; }
      if (ok) {
        let sx = 0, sy = 0;
        for (let k = st; k < qn; k++) { const p = q[k]; sx += p % w; sy += (p / w) | 0; }
        const cx = sx / area, cy = sy / area;
        let r2 = 0, rm = 0;
        for (let k = st; k < qn; k++) {
          const p = q[k], dx = (p % w) - cx, dy = ((p / w) | 0) - cy, d = dx * dx + dy * dy;
          r2 += d; if (d > rm) rm = d;
        }
        const ratio = Math.sqrt(rm) / Math.sqrt(r2 / area); // daire ~1.0-1.2, kare ~1.2-1.45
        // Açısal profil: 16 dilimde merkezden en uzak piksel. Daire -> yarıçap sabit (CV küçük), kare -> köşelerde uzar (CV büyük).
        const rb = new Float64Array(16);
        for (let k = st; k < qn; k++) {
          const p = q[k], dx = (p % w) - cx, dy = ((p / w) | 0) - cy, d = Math.sqrt(dx * dx + dy * dy);
          const bi = ((Math.atan2(dy, dx) + Math.PI) / (2 * Math.PI) * 16) | 0, ib = bi > 15 ? 15 : bi;
          if (d > rb[ib]) rb[ib] = d;
        }
        let m1 = 0, m2 = 0;
        for (let i2 = 0; i2 < 16; i2++) { m1 += rb[i2]; m2 += rb[i2] * rb[i2]; }
        m1 /= 16; const cv = Math.sqrt(Math.max(0, m2 / 16 - m1 * m1)) / (m1 || 1);
        if (ratio > 0.95 && ratio < 1.8) out.push({ x: cx, y: cy, size: (bw + bh) / 2, ratio, cv });
      }
      qn = st;
    }
    return out;
  }

  // C = daire (sağ-alt köşe), sq = 3 kare. Daireye en uzak kare sol-üst (TL); kalan ikisi çapraz çarpımla TR/BL.
  function assign(C, sq) {
    const s = sq.slice().sort((p, q) => Math.hypot(q.x - C.x, q.y - C.y) - Math.hypot(p.x - C.x, p.y - C.y));
    const TL = s[0]; let A = s[1], B = s[2];
    if ((A.x - TL.x) * (B.y - TL.y) - (A.y - TL.y) * (B.x - TL.x) < 0) { const t = A; A = B; B = t; }
    return { TL, TR: A, BL: B, BR: C };
  }
  const orientOk = m => -(m.TR.y - m.TL.y) > 0.7 * Math.abs(m.TR.x - m.TL.x);

  // 4) 3 kare + 1 daireden oluşan doğru dörtlüyü seç
  function pickMarkers(c) {
    c.sort((a, b) => b.size - a.size);
    c = c.slice(0, 9);
    let best = null;
    for (let a = 0; a < c.length; a++) for (let b = a + 1; b < c.length; b++) for (let d = b + 1; d < c.length; d++) for (let e = d + 1; e < c.length; e++) {
      const s = [c[a], c[b], c[d], c[e]];
      const sizes = s.map(o => o.size);
      if (Math.max(...sizes) / Math.min(...sizes) > 1.6) continue;
      s.sort((p, q) => p.cv - q.cv);
      const C = s[0], sq = s.slice(1);
      if (sq[0].cv - C.cv < 0.008) continue; // daire en yuvarlak olandır; kesin karar için numara alanı doğrulaması yapılır (analyze)
      const asg = assign(C, sq), TL = asg.TL, A = asg.TR, B = asg.BL;
      const diag = Math.hypot(C.x - TL.x, C.y - TL.y);
      const dev = Math.hypot(A.x + B.x - TL.x - C.x, A.y + B.y - TL.y - C.y) / diag;
      const asp = Math.hypot(A.x - TL.x, A.y - TL.y) / Math.hypot(B.x - TL.x, B.y - TL.y);
      if (dev > 0.3 || asp < 0.45 || asp > 0.95) continue;
      const score = dev - (sq[0].cv - C.cv) * 0.5;
      if (!best || score < best.score) best = { score, TL, TR: A, BL: B, BR: C, all: [C].concat(sq) };
    }
    return best;
  }

  // 5) Homografi (form mm -> görüntü px)
  function homography(src, dst) {
    const A = [];
    for (let i = 0; i < 4; i++) {
      const [u, v] = src[i], [x, y] = dst[i];
      A.push([u, v, 1, 0, 0, 0, -u * x, -v * x, x]);
      A.push([0, 0, 0, u, v, 1, -u * y, -v * y, y]);
    }
    for (let i = 0; i < 8; i++) {
      let p = i;
      for (let r = i + 1; r < 8; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
      [A[i], A[p]] = [A[p], A[i]];
      for (let r = 0; r < 8; r++) {
        if (r === i) continue;
        const f = A[r][i] / A[i][i];
        for (let c = i; c < 9; c++) A[r][c] -= f * A[i][c];
      }
    }
    return A.map((r, i) => r[8] / r[i]);
  }

  function otsu(vals) {
    const B = 40, hist = new Array(B).fill(0);
    vals.forEach(v => hist[Math.min(B - 1, Math.floor(v * B))]++);
    let tot = vals.length, sum = 0;
    for (let i = 0; i < B; i++) sum += i * hist[i];
    let wb = 0, sb = 0, best = 0, th = 0.3;
    for (let i = 0; i < B; i++) {
      wb += hist[i]; if (!wb) continue;
      const wf = tot - wb; if (!wf) break;
      sb += i * hist[i];
      const mb = sb / wb, mf = (sum - sb) / wf, v = wb * wf * (mb - mf) * (mb - mf);
      if (v > best) { best = v; th = (i + 1) / B; }
    }
    return th;
  }

  // 6) Baloncuk doluluk analizi
  const OFF = [];
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const u = i * 0.6, v = j * 0.6; if (Math.hypot(u, v) <= 0.6 * L.r + 0.01) OFF.push([u, v]); }

  function readForm(g, w, h, hm) {
    const ap = (u, v) => { const z = hm[6] * u + hm[7] * v + 1; return [(hm[0] * u + hm[1] * v + hm[2]) / z, (hm[3] * u + hm[4] * v + hm[5]) / z]; };
    let bad = false;
    const mean = (u, v) => {
      let s = 0, c = 0;
      for (const [du, dv] of OFF) {
        const [x, y] = ap(u + du, v + dv), xi = Math.round(x), yi = Math.round(y);
        if (xi < 0 || yi < 0 || xi >= w || yi >= h) { bad = true; return 0; }
        s += g[yi * w + xi]; c++;
      }
      return s / c;
    };
    const N = L.number, A = L.answers;
    const groups = [{ m: [] }, { m: [] }, { m: [] }, { m: [] }]; // numara, 3 cevap bloğu
    const NP = 9, ND = 10, byRows = N.orient === 'rows'; // NP basamak, ND rakam; sıralama: basamak-major (i*ND+j)
    for (let i = 0; i < NP; i++) for (let j = 0; j < ND; j++) {
      const c = byRows ? j : i, r = byRows ? i : j;
      groups[0].m.push(mean(N.x0 + N.dx * c, N.y0 + N.dy * r));
    }
    for (let q = 0; q < A.total; q++) {
      const bl = Math.floor(q / A.perBlock), r = q % A.perBlock;
      for (let k = 0; k < A.opts; k++) groups[1 + bl].m.push(mean(A.x0[bl] + A.dx * k, A.y0 + A.dy * r));
    }
    if (bad) return { error: 'Form kadraj dışında kalıyor; formun tamamını gösterin.' };
    const all = [];
    for (const gr of groups) {
      const s = gr.m.slice().sort((a, b) => a - b), med = s[s.length >> 1] || 1;
      gr.d = gr.m.map(v => Math.max(0, Math.min(1, (med - v) / Math.max(med, 1))));
      all.push(...gr.d);
    }
    const thr = Math.min(0.42, Math.max(0.17, otsu(all)));
    if (all.filter(v => v >= thr).length > all.length * 0.5) return { error: 'Görüntü net değil (çok fazla koyu alan).' };
    let no = '';
    for (let i = 0; i < NP; i++) {
      const hit = [];
      for (let j = 0; j < ND; j++) if (groups[0].d[i * ND + j] >= thr) hit.push(j);
      if (hit.length !== 1) return { error: 'Öğrenci numarası okunamadı (' + (i + 1) + '. hane ' + (hit.length ? 'çift işaretli' : 'boş') + ').' };
      no += hit[0];
    }
    const ans = [], pct = [];
    for (let q = 0; q < A.total; q++) {
      const bl = Math.floor(q / A.perBlock), r = q % A.perBlock, d = groups[1 + bl].d;
      const hit = []; let mx = 0;
      for (let k = 0; k < A.opts; k++) { const v = d[r * A.opts + k]; if (v >= thr) hit.push(k); if (v > mx) mx = v; }
      ans.push(hit.length === 0 ? '-' : hit.length === 1 ? LET[hit[0]] : '*');
      pct.push(Math.round(mx * 100));
    }
    return { no, ans, pct, hm };
  }

  function tryRead(g, w, h, m) {
    const mk = L.markers;
    const hm = homography([mk.TL, mk.TR, mk.BR, mk.BL], [[m.TL.x, m.TL.y], [m.TR.x, m.TR.y], [m.BR.x, m.BR.y], [m.BL.x, m.BL.y]]);
    return readForm(g, w, h, hm);
  }
  // Ana giriş: gri görüntü -> durum
  function analyze(g, w, h) {
    const b = binarize(g, w, h);
    const m = pickMarkers(candidates(b, w, h));
    if (!m) return { state: 'none' };
    // Daire/kare ayrımı bulanık görüntüde yanılabilir: önce seçilen atamayı, olmazsa diğer olası daire
    // atamalarını dene; yalnızca yönü doğru VE numara alanı geçerli okunan atama kabul edilir.
    const sets = [m];
    m.all.forEach((C, i) => { if (i) sets.push(Object.assign({ all: m.all }, assign(C, m.all.filter(p => p !== C)))); });
    let firstErr = null;
    for (const cand of sets) {
      if (!orientOk(cand)) continue;
      const r = tryRead(g, w, h, cand);
      if (!r.error) return { state: 'ok', markers: cand, res: r };
      if (!firstErr && cand === m) firstErr = { r, cand };
    }
    if (firstErr) return { state: 'err', msg: firstErr.r.error, markers: firstErr.cand };
    return { state: 'orient', markers: m };
  }

  // Form düzleminde (mm) bir dikdörtgeni homografi ile düzleştirilmiş RGBA görüntü olarak kırp (ad-soyad satırı için).
  function crop(rgba, w, h, hm, x0, y0, x1, y1, ppm) {
    const cw = Math.round((x1 - x0) * ppm), ch = Math.round((y1 - y0) * ppm), out = new Uint8ClampedArray(cw * ch * 4);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      const u = x0 + x / ppm, v = y0 + y / ppm, z = hm[6] * u + hm[7] * v + 1;
      const sx = (hm[0] * u + hm[1] * v + hm[2]) / z, sy = (hm[3] * u + hm[4] * v + hm[5]) / z;
      const xi = Math.floor(sx), yi = Math.floor(sy), o = (y * cw + x) * 4;
      if (xi < 0 || yi < 0 || xi >= w - 1 || yi >= h - 1) { out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 255; continue; }
      const fx = sx - xi, fy = sy - yi, i00 = (yi * w + xi) * 4, i10 = i00 + 4, i01 = i00 + w * 4, i11 = i01 + 4;
      for (let c = 0; c < 3; c++) out[o + c] = rgba[i00 + c] * (1 - fx) * (1 - fy) + rgba[i10 + c] * fx * (1 - fy) + rgba[i01 + c] * (1 - fx) * fy + rgba[i11 + c] * fx * fy;
      out[o + 3] = 255;
    }
    return { w: cw, h: ch, data: out };
  }
  return { toGray, analyze, crop };
})();
if (typeof module !== 'undefined') module.exports = OMR;
