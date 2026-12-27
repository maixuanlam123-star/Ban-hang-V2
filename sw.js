/* Bán Hàng — cho phép mở app khi không có mạng.
   Đặt file này CÙNG THƯ MỤC với index.html trên GitHub Pages.
   - Trang app: hỏi bản mới trên mạng trước (cập nhật ngay khi bạn đưa index.html mới lên);
     mạng chậm quá 1,5 giây, mất mạng hoặc máy chủ trang web báo lỗi tạm thời (502, 503, 504) => mở bản đã lưu trên máy, bản mới tải ngầm và dùng ở lần mở sau.
   - Thư viện React, phông chữ: dùng bản đã lưu (nhanh), tự cập nhật ngầm.
   - Dữ liệu Google Sheet (Apps Script): không đụng tới — luôn gửi / nhận trực tiếp. */
// Tên bộ nhớ đệm gắn với thư mục của app: 2 app chung 1 địa chỉ (…/Ban-hang/ và …/Ban-hang-V2/) không xóa đệm của nhau
const SCOPE = (self.registration && self.registration.scope) || '';
const CACHE = 'bhv3|' + SCOPE; // không bắt đầu bằng 'banhang-' => sw.js bản cũ của app khác cùng địa chỉ không xóa nhầm
const LIBS = [
  'https://cdnjs.cloudflare.com/ajax/libs/react/18.3.1/umd/react.production.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/react-dom/18.3.1/umd/react-dom.production.min.js'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(
    ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './icon-maskable-512.png', './apple-touch-icon.png', './favicon-32.png'].concat(LIBS).map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => {}))
  )).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  // chỉ dọn bộ nhớ đệm CŨ của chính thư mục app này (+ tên 'banhang-v2' của bản sáng 13/12); không đụng đệm của app / trang khác cùng địa chỉ
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && (k.endsWith('|' + SCOPE) || k === 'banhang-v2')).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

const timeout = (ms, p) => new Promise((ok, no) => { const t = setTimeout(() => no(new Error('timeout')), ms); p.then(v => { clearTimeout(t); ok(v); }, err => { clearTimeout(t); no(err); }); });

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;                       // ghi dữ liệu (POST) => để nguyên
  const url = new URL(req.url);
  if (/script\.google(usercontent)?\.com$/.test(url.hostname)) return; // dữ liệu Sheet => để nguyên

  // Trang app (index.html, demo.html…): mạng trước, mất mạng => bản đã lưu
  if (req.mode === 'navigate') {
    const key = url.origin + url.pathname;
    // chỉ lấy trong bộ nhớ của CHÍNH app này (không lấy nhầm đệm của app / thư mục khác cùng địa chỉ);
    // trang khác (vd. demo.html) chưa lưu thì KHÔNG mở thay bằng app thật
    const sc = SCOPE || new URL('./', self.location.href).href, isApp = url.pathname === new URL(sc).pathname || /\/index\.html$/.test(url.pathname);
    const saved = caches.open(CACHE).then(c => c.match(key).then(r => r || (isApp ? c.match(new URL('./index.html', sc).href) : null)).then(r => r || (isApp ? c.match(sc) : null))).catch(() => null);
    // cache: 'no-cache' => luôn hỏi máy chủ có bản mới chưa (không đổi thì máy chủ trả rất nhanh)
    let put = null;
    const net = fetch(new Request(req.url, { cache: 'no-cache', credentials: 'same-origin' })).then(res => {
      if (res && res.ok) { const copy = res.clone(); put = caches.open(CACHE).then(c => c.put(key, copy)); }
      return res;
    });
    // trả lời chậm vẫn được lưu lại cho lần mở sau
    e.waitUntil(net.then(() => put).catch(() => {}));
    // Máy chủ trang web đang lỗi tạm thời (502, 503, 504): dùng bản đã lưu nếu có và báo cho app. Lỗi khác (404, 403…) thì trả nguyên.
    const tell = async () => { // trang mới chỉ có sau khi trả lời xong => thử lại vài lần
      for (let i = 0; i < 10 && e.resultingClientId; i++) { const c = await self.clients.get(e.resultingClientId); if (c) { c.postMessage({ type: 'BAN_LUU' }); return; } await new Promise(r => setTimeout(r, 500)); } };
    const old = hit => { try { e.waitUntil(tell().catch(() => {})); } catch (x) {} return hit; };
    e.respondWith(saved.then(hit => hit ? timeout(1500, net).then(res => (res && [502, 503, 504].includes(res.status) ? old(hit) : res), () => hit) : net)
      .catch(() => new Response('<meta charset="utf-8"><p style="font:16px sans-serif;padding:24px">Không có mạng và chưa có bản lưu trên máy. Hãy mở app 1 lần khi có mạng.</p>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
    return;
  }

  // Biểu tượng + manifest của app: dùng bản đã lưu (mở được khi mất mạng), cập nhật ngầm
  if (url.origin === self.location.origin && /\/(manifest\.webmanifest|icon-[\w-]+\.png|apple-touch-icon\.png|favicon-32\.png)$/.test(url.pathname)) {
    e.respondWith(caches.open(CACHE).then(c => c.match(req).then(hit => {
      const net = fetch(req).then(res => { if (res && res.ok) c.put(req, res.clone()); return res; }).catch(() => hit);
      return hit || net;
    })));
    return;
  }

  // Thư viện + phông chữ: dùng bản đã lưu, đồng thời cập nhật ngầm
  if (/cdnjs\.cloudflare\.com$|fonts\.googleapis\.com$|fonts\.gstatic\.com$/.test(url.hostname)) {
    e.respondWith(caches.open(CACHE).then(c => c.match(req).then(hit => {
      const net = fetch(req).then(res => { if (res && (res.ok || res.type === 'opaque')) c.put(req, res.clone()); return res; }).catch(() => hit);
      return hit || net;
    })));
  }
});

/* ---------- THÔNG BÁO ĐẨY (bh-1.31) ----------
   Máy chủ gửi { t: tiêu đề, b: nội dung, tag, tab, id: mã tin }. id trả lại nguyên trong DA_HIEN để nút Gửi thử biết đúng tin của lần đó. Đang dùng app: chỉ nhắn app tải ngay (app tự hiện chuông trong app).
   iPhone / Safari: lần nào cũng phải hiện thông báo, không thì Apple thu quyền. */
const BAN = 'tb3'; // khớp SW_BAN trong index.html: app hỏi để biết máy đã có bản nhận thông báo mới chưa
self.addEventListener('message', e => { if (e.data && e.data.type === 'HOI_BAN' && e.ports[0]) e.ports[0].postMessage({ ban: BAN }); });
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (x) {}
  e.waitUntil((async () => {
    const cs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    cs.forEach(c => c.postMessage({ type: 'CO_MOI' }));
    let apple = false; try { const s = await self.registration.pushManager.getSubscription(); apple = !!s && /push\.apple\.com/.test(s.endpoint); } catch (x) {}
    if (!apple && d.tag !== 'thu' && cs.some(c => c.focused && /\/(index\.html)?$/.test(new URL(c.url).pathname))) return; // trang khác cùng địa chỉ (demo.html…) đang mở thì vẫn báo
    const bao = x => cs.forEach(c => c.postMessage(Object.assign({ type: 'DA_HIEN', tag: d.tag || '', id: d.id || '' }, x))); // cho nút Gửi thử biết máy đã nhận
    let cu = false; try { cu = !!d.id && (await self.registration.getNotifications({ tag: d.tag || 'bh' })).some(n => n.data && n.data.id === d.id); } catch (x) {} // máy chủ gửi lại cùng 1 tin: không rung lần nữa
    try { await self.registration.showNotification(d.t || 'Bán Hàng', { body: d.b || '', tag: d.tag || 'bh', renotify: !cu, icon: './icon-192.png', vibrate: [120, 60, 120], data: { tab: d.tab || '', id: d.id || '' } });
      // showNotification xong không có nghĩa là đã hiện: có máy nhận lệnh, không báo lỗi mà không hiện gì. Đợi nửa giây rồi đếm xem thông báo có thật trong danh sách của máy không (n = -1: máy không cho đếm)
      let n = -1; if (d.tag === 'thu') { try { await new Promise(r => setTimeout(r, 500)); n = (await self.registration.getNotifications({ tag: 'thu' })).length; } catch (x) {} }
      bao({ ok: true, n }); }
    catch (x) { bao({ ok: false, msg: String((x && x.message) || x) }); throw x; }
  })());
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const tab = (e.notification.data && e.notification.data.tab) || '';
  e.waitUntil((async () => {
    const base = SCOPE || new URL('./', self.location.href).href;
    const cs = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter(c => c.url.startsWith(base));
    const c = cs.find(x => x.visibilityState === 'visible') || cs[0];
    if (c) { try { await c.focus(); if (tab) c.postMessage({ type: 'MO', tab }); return; } catch (x) {} }
    await self.clients.openWindow(base + (tab ? '?mo=' + encodeURIComponent(tab) : ''));
  })());
});
