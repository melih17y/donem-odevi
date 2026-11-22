(() => {
'use strict';
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));

/* ===== ÖĞRENCİ KAYITLARI ===== */
// ALTINCI ÖĞRENCİ: kendi öğrenci numaranızı (9 hane) ve adınızı buraya yazın.
// Adınızı soyadınızı tırnakların içine yazın (örn. 'Ahmet Yılmaz'). Boş bırakırsanız Sonuçlar sekmesinden girilebilir.
const ME = { no: '254442020', name: '' };
const STUDENTS = [
  { no: '234442001', name: 'Halil Arslan' }, { no: '234442003', name: 'Elif Karaca' },
  { no: '234442006', name: 'Mert Yıldırım' }, { no: '234442007', name: 'Zeynep Aydın' },
  { no: '234442011', name: 'Kerem Demir' }, ME
];
const KEY_NO = '000000000';

/* ===== MASAÜSTÜ: yalnızca form yazdırma ekranı ===== */
const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
  (navigator.maxTouchPoints > 1 && matchMedia('(pointer:coarse)').matches);
if (!mobile) {
  $('#desktop').hidden = false;
  $('#btnPrint').onclick = () => { const f = $('#frm').contentWindow; f.focus(); f.print(); };
  return;
}
$('#app').hidden = false;

/* ===== DEPOLAMA ===== */
const ls = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};
let key = ls.get('omr_key', null), results = ls.get('omr_results', []), names = ls.get('omr_names', {});
$('#three').checked = ls.get('omr_three', true);
$('#three').onchange = e => { ls.set('omr_three', e.target.checked); resetStreak(); };

/* ===== DURUM ===== */
let wake = null, tab = 'key', stream = null, running = false, torch = false, loopT = 0;
let lastNo = '', streak = [], lastSeen = 0, lastCount = 0, needRemove = false, warnUntil = 0, popupOpen = false, popT = 0, tickT = 0;
const video = $('#vid'), ov = $('#ov'), oc = ov.getContext('2d');
const work = document.createElement('canvas'), wc = work.getContext('2d', { willReadFrequently: true });
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sysName = no => { const s = STUDENTS.find(x => x.no === no); return s ? s.name : ''; }; // sistemde kayıtlı ad
const nameOf = no => sysName(no) || names[no] || '';
const resetStreak = () => { streak = []; };

/* ===== POP-UP ===== */
function popup(kind, html) {
  if (navigator.vibrate) navigator.vibrate(kind === 'ok' ? 120 : [80, 60, 80]);
  popupOpen = true; clearTimeout(popT);
  const p = $('#popup'); p.className = 'pop ' + kind; $('#popTxt').innerHTML = html; p.hidden = false;
  if (kind === 'ok') popT = setTimeout(closePop, 2800);
}
function closePop() { $('#popup').hidden = true; popupOpen = false; clearTimeout(popT); }
$('#popClose').onclick = closePop;

function tmsg(t, kind) { const m = $('#tmsg'); m.hidden = false; m.textContent = t; m.className = 'msg ' + (kind || ''); }
function msg(t, kind) { const m = $('#msg'); m.textContent = t; m.className = 'msg ' + (kind || ''); }

/* ===== SEKMELER ===== */
function setTab(t) {
  stopCam(); tab = t; resetStreak(); needRemove = false;
  $$('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  $('#p-key').hidden = t !== 'key'; $('#p-scan').hidden = t !== 'scan'; $('#p-res').hidden = t !== 'res';
  $('#cam').hidden = t === 'res' || (t === 'key' && !!key);
  if (t === 'key') { $('#slotKey').append($('#cam')); renderKey(); }
  if (t === 'scan') { $('#slotScan').append($('#cam')); $('#cam').hidden = false; renderScanNote(); }
  if (t === 'res') renderRes();
  msg(t === 'scan' && !key ? 'Önce cevap anahtarını okutmalısınız.' : 'Kamera kapalı.', t === 'scan' && !key ? 'err' : '');
}
$$('.tabs button').forEach(b => b.onclick = () => setTab(b.dataset.tab));

/* ===== KAMERA ===== */
async function startCam() {
  if (tab === 'scan' && !key) {
    popup('err', '<b>Cevap anahtarı okutulmadı!</b><br>Öğrenci formu taramadan önce “Anahtar” sekmesinden cevap anahtarını (öğrenci no: 000000000) okutup kaydedin.');
    return;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { msg('Bu tarayıcı kamera erişimini desteklemiyor (HTTPS gerekir).', 'err'); return; }
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
  } catch (e) {
    const n = e && e.name;
    msg(n === 'NotAllowedError' || n === 'SecurityError' ? 'Kamera izni verilmedi. Tarayıcı ayarlarından bu site için kamera iznini açın.'
      : n === 'NotFoundError' ? 'Cihazda kamera bulunamadı.' : n === 'NotReadableError' ? 'Kamera başka bir uygulama tarafından kullanılıyor.' : 'Kamera açılamadı: ' + (e && e.message), 'err');
    return;
  }
  video.srcObject = stream;
  try { await video.play(); } catch {}
  try { await stream.getVideoTracks()[0].applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch {}
  try { if (navigator.wakeLock) wake = await navigator.wakeLock.request('screen'); } catch {}
  running = true; resetStreak(); lastSeen = 0; needRemove = false;
  $('#btnCam').textContent = 'Kamerayı kapat';
  msg('Formu kameraya tutun; dört köşe işareti görünmeli.');
  tick();
}
function stopCam() {
  running = false; clearTimeout(loopT);
  try { if (wake) wake.release(); } catch {} wake = null;
  if (stream) stream.getTracks().forEach(t => t.stop());
  stream = null; video.srcObject = null; torch = false;
  oc.clearRect(0, 0, ov.width, ov.height); $('#banner').hidden = true; $('#tick').hidden = true;
  $('#tmsg').hidden = true; $('#btnCam').textContent = 'Kamerayı aç'; $('#btnTorch').textContent = '🔦 Feneri aç';
}
$('#btnCam').onclick = () => running ? (stopCam(), msg('Kamera kapalı.')) : startCam();
const openStream = id => navigator.mediaDevices.getUserMedia({ audio: false, video: Object.assign({ width: { ideal: 1920 }, height: { ideal: 1080 } }, id ? { deviceId: { exact: id } } : { facingMode: { ideal: 'environment' } }) });
const hasTorch = t => { try { return !!(t.getCapabilities && t.getCapabilities().torch); } catch { return false; } };
async function useStream(ns) { stream = ns; video.srcObject = ns; try { await video.play(); } catch {} }
// Birden çok arka kamerası olan telefonlarda fener yalnızca ana kamerada olabilir: fener destekleyen kamerayı ara.
async function findTorchCam() {
  const devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput' && !/front|ön|user/i.test(d.label));
  stream.getTracks().forEach(t => t.stop()); video.srcObject = null;
  for (const d of devs) {
    try {
      const ns = await openStream(d.deviceId);
      if (hasTorch(ns.getVideoTracks()[0])) { await useStream(ns); return true; }
      ns.getTracks().forEach(t => t.stop());
    } catch {}
  }
  try { await useStream(await openStream()); } catch { stopCam(); msg('Kamera yeniden açılamadı.', 'err'); }
  return false;
}
$('#btnTorch').onclick = async () => {
  if (!stream) { tmsg('Fener için önce kamerayı açın.', 'err'); return; }
  const want = !torch;
  let t = stream.getVideoTracks()[0];
  if (want && !hasTorch(t)) { tmsg('Fener destekleyen kamera aranıyor…'); await findTorchCam(); if (!stream) return; t = stream.getVideoTracks()[0]; }
  try {
    await t.applyConstraints({ advanced: [{ torch: want }] });
    const st = t.getSettings ? t.getSettings() : {};
    if (st.torch !== undefined && st.torch !== want) throw new Error('torch');
    torch = want; $('#btnTorch').textContent = torch ? '🔦 Feneri kapat' : '🔦 Feneri aç';
    tmsg(torch ? 'Fener açık.' : 'Fener kapalı.');
  } catch { let n = '?'; try { n = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput').length; } catch {}
    tmsg('Bu cihaz/tarayıcı fener kontrolünü desteklemiyor. [kamera sayısı: ' + n + ', fener yeteneği: ' + (hasTorch(t) ? 'var' : 'yok') + ', güvenli bağlantı: ' + (window.isSecureContext ? 'evet' : 'hayır') + ']', 'err'); }
};

/* ===== TARAMA DÖNGÜSÜ ===== */
function showTick(n, N) {
  const t = $('#tick'); t.textContent = '✔ ' + n + '/' + N; t.hidden = false;
  clearTimeout(tickT); tickT = setTimeout(() => t.hidden = true, 1000);
}
function drawMarkers(m, color) {
  oc.clearRect(0, 0, ov.width, ov.height);
  if (!m) return;
  oc.strokeStyle = color; oc.lineWidth = Math.max(3, ov.width / 250);
  oc.beginPath();
  [m.TL, m.TR, m.BR, m.BL].forEach((p, i) => i ? oc.lineTo(p.x, p.y) : oc.moveTo(p.x, p.y));
  oc.closePath(); oc.stroke();
  // Algılanan daire işaretini belirt (yön kontrolü için)
  oc.beginPath(); oc.arc(m.BR.x, m.BR.y, Math.max(14, ov.width / 40), 0, 7); oc.stroke();
  oc.fillStyle = color; oc.font = 'bold ' + Math.max(14, ov.width / 45) + 'px sans-serif'; oc.fillText('○', m.BR.x + 10, m.BR.y - 10);
}
// Dairenin (ekranda) bulunduğu bölge: sol/sağ + üst/alt
function circlePos(m) {
  const cx = (m.TL.x + m.TR.x + m.BL.x + m.BR.x) / 4, cy = (m.TL.y + m.TR.y + m.BL.y + m.BR.y) / 4;
  return (m.BR.y < cy ? 'üst' : 'alt') + '-' + (m.BR.x < cx ? 'sol' : 'sağ');
}

function tick() {
  if (!running) return;
  try { frame(); } catch (e) { console.error(e); }
  $('#banner').hidden = performance.now() >= warnUntil;
  loopT = setTimeout(tick, 100);
}

function frame() {
  const vw = video.videoWidth, vh = video.videoHeight;
  if (!vw || popupOpen) return;
  const sc = Math.min(1, 1600 / Math.max(vw, vh)), w = Math.round(vw * sc), h = Math.round(vh * sc);
  if (work.width !== w || work.height !== h) { work.width = w; work.height = h; ov.width = w; ov.height = h; }
  wc.drawImage(video, 0, 0, w, h);
  const rgba = wc.getImageData(0, 0, w, h).data;
  const g = OMR.toGray(rgba, w * h);
  const r = OMR.analyze(g, w, h), now = performance.now();

  if (r.state === 'none') {
    drawMarkers(null);
    if (lastSeen && now - lastSeen > 1500) { resetStreak(); needRemove = false; lastSeen = 0; }
    if (!needRemove) msg('Form algılanmadı: dört köşe işaretinin (3 kare + 1 daire) tamamı kadrajda ve net olmalı.');
    return;
  }
  lastSeen = now;
  if (r.state === 'orient') {
    drawMarkers(r.markers, '#f59e0b'); resetStreak(); warnUntil = now + 2000;
    msg('Form yanlış yönde. Formu döndürün: üst kenarı kameranın soluna baksın. Daire (○) işareti ekranda SAĞ-ÜSTTE olmalı; şu an ' + circlePos(r.markers) + ' köşede görünüyor.', 'err');
    return;
  }
  // Aynı form hâlâ kameradaysa tekrar okuma; farklı bir öğrenci numarası görünürse doğrudan devam et.
  if (needRemove && r.state === 'ok' && r.res.no !== lastNo) needRemove = false;
  if (needRemove) { drawMarkers(r.markers, '#22c55e'); msg('Okuma tamamlandı. Yeni forma geçmek için formu kameradan uzaklaştırın.', 'good'); return; }
  if (r.state === 'err') { drawMarkers(r.markers, '#ef4444'); resetStreak(); msg(r.msg, 'err'); return; }

  drawMarkers(r.markers, '#22c55e');
  const res = r.res, isKey = res.no === KEY_NO;
  if (tab === 'key' && !isKey) { resetStreak(); msg('Bu bir cevap anahtarı değil (numara 000000000 olmalı). Okunan: ' + res.no, 'err'); return; }
  if (tab === 'scan' && isKey) { resetStreak(); msg('Bu form cevap anahtarı (000000000). Öğrenci formu okutun.', 'err'); return; }
  if (tab === 'key' && res.ans.every(a => a === '-')) { resetStreak(); msg('Anahtarda hiç cevap işaretli değil.', 'err'); return; }
  if (tab === 'key' && res.ans.includes('*')) { resetStreak(); msg('Cevap anahtarında bir sorunun birden fazla işareti var; her sorunun tek cevabı olmalı.', 'err'); return; }

  const need = $('#three').checked ? 3 : 1, sig = res.no + '|' + res.ans.join('');
  if (streak.length && streak[0] !== sig) { resetStreak(); msg('Okumalar tutmadı; doğrulama yeniden başlıyor…', 'err'); }
  if (streak.length && now - lastCount < 250) return;
  streak.push(sig); lastCount = now;
  if (streak.length < need) { showTick(streak.length, need); msg('Doğrulama ' + streak.length + '/' + need + ' · Formu sabit tutun.'); return; }
  resetStreak(); finish(res, rgba, w, h);
}

/* ===== DEĞERLENDİRME ===== */
function evaluate(ans) {
  let c = 0, w = 0, b = 0, tot = 0; const res = [];
  ans.forEach((a, i) => {
    const k = key.ans[i];
    if (!k || k === '-') { res.push('N'); return; }
    tot++;
    if (a === '-') { b++; res.push('B'); } else if (a === '*') { w++; res.push('M'); } else if (a === k) { c++; res.push('D'); } else { w++; res.push('Y'); }
  });
  return { c, w, b, tot, res, score: tot ? Math.round(c / tot * 10000) / 100 : 0 };
}

function nameCrop(read, rgba, w, h) { // kayıtsız öğrencide formdaki ad-soyad satırının düzleştirilmiş görüntüsü
  try {
    const n = LAYOUT.name, c = OMR.crop(rgba, w, h, read.hm, n.x0, n.y0, n.x1, n.y1, 6);
    const cv = document.createElement('canvas'); cv.width = c.w; cv.height = c.h;
    cv.getContext('2d').putImageData(new ImageData(c.data, c.w, c.h), 0, 0);
    return cv.toDataURL('image/jpeg', 0.7);
  } catch { return ''; }
}
function finish(read, rgba, w, h) {
  if (tab === 'key') {
    key = { ans: read.ans, pct: read.pct, time: Date.now() }; ls.set('omr_key', key);
    stopCam(); setTab('key');
    popup('ok', '✔ Cevap anahtarı okundu ve kaydedildi.');
    return;
  }
  const ev = evaluate(read.ans);
  const rec = { no: read.no, ans: read.ans, pct: read.pct, res: ev.res, c: ev.c, w: ev.w, b: ev.b, tot: ev.tot, score: ev.score, time: Date.now() };
  if (!sysName(rec.no)) rec.nameImg = nameCrop(read, rgba, w, h);
  const i = results.findIndex(r => r.no === rec.no);
  if (i >= 0) results[i] = rec; else results.push(rec);
  const typed = $('#nameIn').value.trim();
  if (typed && !sysName(rec.no)) { names[rec.no] = typed; ls.set('omr_names', names); }
  $('#nameIn').value = ''; ls.set('omr_results', results);
  needRemove = true; lastNo = rec.no;
  const nm = nameOf(rec.no), lab = nm || (STUDENTS.some(s => s.no === rec.no) ? 'ad girilmemiş' : 'Sistemde bulunamadı');
  $('#scanOut').innerHTML = '<div class="msg good">Okuma tamamlandı: ' + esc(rec.no) + ' · ' + esc(lab) + ' · Puan: ' + rec.score +
    ' · Doğru: ' + rec.c + ' · Yanlış: ' + rec.w + ' · Boş: ' + rec.b + '</div>' +
    (nm ? '' : '<div class="msg">Ad yok: Sonuçlar sekmesinden öğrencinin adını girebilirsiniz.</div>') +
    '<div class="legend"><i class="d"></i>Doğru <i class="y"></i>Yanlış <i class="b"></i>Boş <i class="m"></i>Mükerrer</div><div class="grid">' + tiles(rec.ans, rec.pct, rec.res) + '</div>';
  popup('ok', '✔ Okuma tamamlandı<br>' + esc(rec.no) + ' · ' + esc(lab) + '<br>Puan: ' + rec.score + ' (D:' + rec.c + ' Y:' + rec.w + ' B:' + rec.b + ')');
}

/* ===== ARAYÜZ ÇİZİMİ ===== */
function tiles(ans, pct, res) {
  const cls = { D: 'd', Y: 'y', B: 'b', M: 'm', N: 'n' };
  return ans.map((a, i) => {
    const t = a === '-' ? 'BOŞ' : a === '*' ? 'MÜKERRER' : a;
    return '<div class="t ' + (res ? cls[res[i]] : 'k') + '"><small>' + (i + 1) + '. soru</small><b>' + t + '</b><small>' + pct[i] + '% dolu</small></div>';
  }).join('');
}
function renderKey() {
  $('#keyScan').hidden = !!key; $('#keyView').hidden = !key; $('#cam').hidden = !!key;
  if (key) $('#keyTiles').innerHTML = tiles(key.ans, key.pct);
}
function renderScanNote() { $('#scanOut').innerHTML = key ? '' : '<div class="msg err">Cevap anahtarı kaydedilmeden öğrenci formu okutulamaz.</div>'; }
$('#btnKeyDel').onclick = () => {
  if (!confirm('Cevap anahtarı silinsin mi? (Kayıtlı sonuçlar korunur.)')) return;
  key = null; ls.set('omr_key', null); setTab('key');
};

let openNo = null;
function renderRes() {
  const box = $('#resList');
  $('#resSum').hidden = true;
  if (!results.length) { box.innerHTML = '<p class="hint">Henüz sonuç yok.</p>'; return; }
  const sc = results.map(r => r.score), avg = Math.round(sc.reduce((a, b) => a + b, 0) / sc.length * 100) / 100;
  const sum = $('#resSum'); sum.hidden = false;
  sum.textContent = results.length + ' öğrenci · Ortalama: ' + avg + ' · En yüksek: ' + Math.max(...sc) + ' · En düşük: ' + Math.min(...sc);
  let h = '<table><tr><th>Öğrenci No</th><th>Ad Soyad</th><th>Puan</th><th>Doğru</th><th>Yanlış</th><th>Boş</th></tr>';
  results.forEach(r => {
    const reg = sysName(r.no);
    const nm = reg ? esc(reg) : '<input data-name="' + r.no + '" value="' + esc(names[r.no] || '') + '" placeholder="Adı yazın">';
    h += '<tr class="main" data-no="' + r.no + '"><td>' + r.no + '</td><td class="nm">' + nm + '</td><td><b>' + r.score + '</b></td><td>' + r.c + '</td><td>' + r.w + '</td><td>' + r.b + '</td></tr>';
    if (!reg && r.nameImg) h += '<tr><td colspan="6" class="nr"><small>Formdaki ad-soyad (görüntü):</small><img class="ni" alt="Formdaki ad-soyad" src="' + r.nameImg + '"></td></tr>';
    if (openNo === r.no) h += '<tr><td colspan="6"><div class="grid">' + tiles(r.ans, r.pct, r.res) + '</div></td></tr>';
  });
  box.innerHTML = h + '</table>';
}
$('#resList').addEventListener('click', e => {
  if (e.target.tagName === 'INPUT') return;
  const tr = e.target.closest('tr.main'); if (!tr) return;
  openNo = openNo === tr.dataset.no ? null : tr.dataset.no; renderRes();
});
$('#resList').addEventListener('change', e => {
  const n = e.target.dataset && e.target.dataset.name;
  if (n) { names[n] = e.target.value.trim(); ls.set('omr_names', names); }
});
$('#btnDel').onclick = () => {
  if (!results.length) return;
  if (!confirm('Tüm sonuçlar silinsin mi? (Cevap anahtarı korunur.)')) return;
  results = []; ls.set('omr_results', results); openNo = null; renderRes();
};

/* ===== CSV (UTF-8 BOM, ; ayracı: Türkçe Excel uyumlu) ===== */
$('#btnCsv').onclick = () => {
  if (!results.length) { alert('Dışa aktarılacak sonuç yok.'); return; }
  const q = v => { v = String(v); return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const W = { D: 'Doğru', Y: 'Yanlış', B: 'Boş', M: 'Mükerrer', N: '-' };
  const head = ['Öğrenci No', 'Ad Soyad', 'Puan', 'Doğru', 'Yanlış', 'Boş'];
  for (let i = 1; i <= 25; i++) head.push('S' + i);
  const rows = [head].concat(results.map(r => [r.no, nameOf(r.no) || 'Sistemde bulunamadı', String(r.score).replace('.', ','), r.c, r.w, r.b]
    .concat(r.ans.map((a, i) => (a === '-' ? 'BOŞ' : a === '*' ? 'MÜKERRER' : a) + ' (' + W[r.res[i]] + ')'))));
  const blob = new Blob(['\uFEFF' + rows.map(r => r.map(q).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'sonuclar.csv';
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};

let dip = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); dip = e; $('#btnInstall').hidden = false; });
window.addEventListener('appinstalled', () => { $('#btnInstall').hidden = true; dip = null; });
$('#btnInstall').onclick = async () => { if (!dip) return; dip.prompt(); try { await dip.userChoice; } catch {} dip = null; $('#btnInstall').hidden = true; };
if (matchMedia('(display-mode: standalone)').matches) $('#btnInstall').hidden = true;
document.addEventListener('visibilitychange', () => { if (document.hidden && running) { stopCam(); msg('Kamera kapatıldı (uygulama arka plana alındı).'); } });
setTab('key');
})();
