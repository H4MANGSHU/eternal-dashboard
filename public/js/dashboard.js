/* EternalHouse dashboard client — CSP-safe (no inline handlers, no HTML injection). */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var csrf = ($('meta[name="csrf"]') || {}).content || '';

  document.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-pw-toggle]');
    if (!btn) return;
    var inp = document.getElementById(btn.dataset.pwToggle);
    if (!inp) return;
    var show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    btn.textContent = show ? 'Hide' : 'Show';
    btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  });

  function api(url, body) {
    return fetch(url, {
      method: body === undefined ? 'GET' : 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: body === undefined ? undefined : JSON.stringify(body)
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || 'Request failed'); e.status = r.status; e.data = j; throw e; } return j; }); });
  }

  var toastEl, toastT, toastState;
  function initVueToast() {
    var V = window.Vue;
    if (!V || typeof V.createApp !== 'function' || toastState) return false;
    var host = document.createElement('div');
    document.body.appendChild(host);
    toastState = V.reactive({ show: false, msg: '', err: false });
    V.createApp({
      setup: function () {
        return function () {
          return V.h('div', { class: 'toast' + (toastState.show ? ' show' : '') + (toastState.err ? ' err' : ''), role: 'status', 'aria-live': 'polite' }, toastState.msg);
        };
      }
    }).mount(host);
    return true;
  }
  function toast(msg, opts) {
    opts = opts || {};
    if (initVueToast() || toastState) {
      toastState.msg = msg; toastState.err = !!opts.error; toastState.show = false;
      requestAnimationFrame(function () { toastState.show = true; });
      clearTimeout(toastT); toastT = setTimeout(function () { toastState.show = false; }, 3600);
      return;
    }
    if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'toast'; toastEl.setAttribute('role', 'status'); document.body.appendChild(toastEl); }
    toastEl.textContent = msg; toastEl.classList.toggle('err', !!opts.error);
    requestAnimationFrame(function () { toastEl.classList.add('show'); });
    clearTimeout(toastT); toastT = setTimeout(function () { toastEl.classList.remove('show'); }, 3600);
  }

  function makeSealSvg(ok) {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('width', '64'); svg.setAttribute('height', '64'); svg.setAttribute('viewBox', '0 0 64 64');
    var p = document.createElementNS(ns, 'path');
    p.setAttribute('d', 'M32 4c3.5 0 6.1 3.1 9.3 4.4s7-.2 9.4 2.2 1 6.2 2.3 9.4S58 28.5 58 32s-3.1 6.1-4.4 9.3.2 7-2.2 9.4-6.2 1-9.4 2.3S35.5 58 32 58s-6.1-3.1-9.3-4.4-7 .2-9.4-2.2-1-6.2-2.3-9.4S6 35.5 6 32s3.1-6.1 4.4-9.3-.2-7 2.2-9.4 6.2-1 9.4-2.3S28.5 4 32 4z');
    p.setAttribute('fill', ok ? '#bcf56d' : '#fecaca');
    var mark = document.createElementNS(ns, 'path');
    mark.setAttribute('d', ok ? 'M23 32.5l6.2 6.2L41.5 26' : 'M24.5 24.5l15 15M39.5 24.5l-15 15');
    mark.setAttribute('fill', 'none');
    mark.setAttribute('stroke', ok ? '#14532d' : '#991b1b');
    mark.setAttribute('stroke-width', '4.2');
    mark.setAttribute('stroke-linecap', 'round');
    mark.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(p); svg.appendChild(mark);
    return svg;
  }
  function showResultPopup(opts) {
    opts = opts || {};
    var prev = $('.eh-modal-bg'); if (prev) prev.remove();
    var bg = document.createElement('div'); bg.className = 'eh-modal-bg'; bg.setAttribute('role', 'dialog'); bg.setAttribute('aria-modal', 'true');
    var card = document.createElement('div'); card.className = 'eh-modal-card';
    var seal = document.createElement('div'); seal.className = 'eh-modal-seal'; seal.appendChild(makeSealSvg(!!opts.ok));
    var h = document.createElement('h2'); h.className = 'eh-modal-title'; h.textContent = opts.title || (opts.ok ? 'Successful' : 'Failed to Add');
    var msg = document.createElement('p'); msg.className = 'eh-modal-msg'; msg.textContent = opts.msg || '';
    var btn = document.createElement('button'); btn.type = 'button'; btn.className = 'eh-modal-done'; btn.textContent = 'Done';
    var close = function () {
      bg.classList.remove('open');
      setTimeout(function () { bg.remove(); }, 180);
      if (typeof opts.onDone === 'function') opts.onDone();
    };
    btn.addEventListener('click', close);
    bg.addEventListener('click', function (ev) { if (ev.target === bg) close(); });
    card.appendChild(seal); card.appendChild(h); card.appendChild(msg); card.appendChild(btn);
    bg.appendChild(card); document.body.appendChild(bg);
    requestAnimationFrame(function () { bg.classList.add('open'); btn.focus(); });
  }

  /* ---- product editor: photo upload + save ---- */
  var form = $('#pform');
  if (form) {
    var list = $('#imgs'), max = parseInt(list.dataset.max, 10) || 4, busy = 0, saveBtn = $('#save');
    var urls = function () { return [].map.call(list.children, function (li) { return li.dataset.url; }).filter(Boolean); };
    var refreshCover = function () { [].forEach.call(list.children, function (li, i) { li.classList.toggle('is-cover', i === 0); }); };
    refreshCover();

    // shrink big phone photos in the browser (<= 1600px JPEG) so uploads stay well under the 4 MB server limit
    function prepare(file) {
      if (file.size < 900 * 1024 || !window.createImageBitmap) return Promise.resolve(file);
      return createImageBitmap(file).then(function (bm) {
        var k = Math.min(1, 1600 / Math.max(bm.width, bm.height)), c = document.createElement('canvas');
        c.width = Math.round(bm.width * k); c.height = Math.round(bm.height * k);
        c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height);
        return new Promise(function (res) { c.toBlob(function (b) { res(b && b.size < file.size ? b : file); }, 'image/jpeg', 0.86); });
      }).catch(function () { return file; });
    }
    function upload(file) {
      return prepare(file).then(function (blob) {
        var type = blob.type || file.type;
        if (!/^image\/(jpeg|png|webp)$/.test(type)) throw new Error(file.name + ': only JPG, PNG or WebP');
        if (blob.size > 4 * 1024 * 1024) throw new Error(file.name + ' is over 4 MB');
        return fetch('/api/admin/images', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': type, 'X-CSRF-Token': csrf }, body: blob })
          .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || 'Upload failed'); return j.url; }); });
      });
    }
    function addThumb(url) {
      var li = document.createElement('li'); li.dataset.url = url;
      var im = document.createElement('img'); im.src = url; im.alt = ''; im.width = 120; im.height = 150;
      var tag = document.createElement('span'); tag.className = 'cover-tag'; tag.textContent = 'Cover';
      var mk = document.createElement('button'); mk.type = 'button'; mk.className = 'mini'; mk.dataset.cover = ''; mk.textContent = 'Make cover';
      var rm = document.createElement('button'); rm.type = 'button'; rm.className = 'mini x'; rm.dataset.rm = ''; rm.setAttribute('aria-label', 'Remove photo'); rm.textContent = '✕';
      li.append(im, tag, mk, rm); list.appendChild(li); refreshCover();
    }
    function addFiles(files) {
      var room = max - list.children.length, picked = [].slice.call(files).slice(0, Math.max(0, room));
      if (files.length > picked.length) toast('Up to ' + max + ' photos per product', { error: true });
      if (!picked.length) return;
      busy++; saveBtn.disabled = true; toast('Uploading ' + picked.length + ' photo' + (picked.length > 1 ? 's' : '') + '…');
      picked.reduce(function (p, f) { return p.then(function () { return upload(f).then(addThumb).catch(function (e) { toast(e.message, { error: true }); }); }); }, Promise.resolve())
        .then(function () { busy--; if (!busy) { saveBtn.disabled = false; toast('Photos ready'); } });
    }
    $('#f-files').addEventListener('change', function (e) { addFiles(e.target.files); e.target.value = ''; });
    var drop = $('.drop');
    ['dragenter', 'dragover'].forEach(function (n) { drop.addEventListener(n, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
    ['dragleave', 'drop'].forEach(function (n) { drop.addEventListener(n, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
    drop.addEventListener('drop', function (e) { addFiles(e.dataTransfer.files); });
    list.addEventListener('click', function (e) {
      var li = e.target.closest('li'); if (!li) return;
      if (e.target.closest('[data-rm]')) { li.remove(); refreshCover(); }
      else if (e.target.closest('[data-cover]')) { list.prepend(li); refreshCover(); }
    });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var f = form.elements, g = function (n) { return f[n].value; };
      if (g('name').trim().length < 2) { toast('Give the product a name', { error: true }); f.name.focus(); return; }
      if (!/^[0-9]+$/.test(g('price_inr').trim()) || +g('price_inr') < 1) { toast('Enter the price as a whole number of rupees', { error: true }); f.price_inr.focus(); return; }
      var id = form.dataset.id;
      var prodName = g('name').trim();
      var body = { name: prodName, brand: g('brand'), category: g('category'), subcategory: g('subcategory'), gender: g('gender'), price_inr: g('price_inr').trim(),
        stock: g('stock').trim() || '0', sizes: g('sizes'), color: g('color'), material: g('material'), description: g('description'), active: f.active.checked, images: urls() };
      saveBtn.disabled = true; var label = saveBtn.textContent; saveBtn.textContent = 'Saving…';
      api(id ? '/api/admin/product/' + id : '/api/admin/product', body).then(function (r) {
        var nextUrl = id ? '/?tab=edit&id=' + id : '/?tab=edit&id=' + r.id;
        showResultPopup({
          ok: true,
          title: 'Successful',
          msg: '"' + prodName + '" is successfully ' + (id ? 'updated.' : 'added.'),
          onDone: function () { location.href = nextUrl; },
        });
      }).catch(function (er) {
        saveBtn.disabled = false; saveBtn.textContent = label;
        showResultPopup({
          ok: false,
          title: 'Failed to Add',
          msg: 'Failed to ' + (id ? 'update' : 'add') + ' "' + prodName + '": ' + (er.message || 'Please check fields and retry.'),
        });
      });
    });
    var del = $('#del');
    if (del) del.addEventListener('click', function () {
      if (!window.confirm('Hide this product from the store? Existing orders are kept, and you can switch it back on later.')) return;
      api('/api/admin/product/' + form.dataset.id + '/delete', {}).then(function () { toast('Hidden from store'); setTimeout(function () { location.href = '/?tab=products'; }, 600); }).catch(function (er) { toast(er.message, { error: true }); });
    });
  }

  /* admin inline edits (a failed save puts the control back and reloads fresh values) */
  document.addEventListener('change', function (e) {
    var t = e.target;
    var fail = function (er) { toast(er.message, { error: true }); if (t.dataset.prev !== undefined) t.value = t.dataset.prev; else setTimeout(function () { location.reload(); }, 1200); };
    if (t.matches('[data-admin-product]')) {
      var row = t.closest('tr'), body = { price_inr: $('[name=price_inr]', row).value, stock: $('[name=stock]', row).value, active: $('[name=active]', row).checked };
      api('/api/admin/products/' + row.dataset.id, body).then(function () { toast('Saved'); row.classList.remove('ripple-ok'); void row.offsetWidth; row.classList.add('ripple-ok'); }).catch(fail);
    } else if (t.matches('[data-admin-role]')) {
      api('/api/admin/users/' + t.dataset.adminRole + '/role', { role: t.value }).then(function () { t.dataset.prev = t.value; toast('Role updated'); }).catch(fail);
    } else if (t.matches('[data-admin-order]')) {
      if (t.value === 'cancelled' && !window.confirm('Cancel this order? Stock is returned and any online payment is refunded.')) { t.value = t.dataset.prev; return; }
      api('/api/admin/orders/' + t.dataset.adminOrder + '/status', { status: t.value }).then(function (r) {
        t.dataset.prev = t.value; toast(r.refunded ? 'Order cancelled and refunded' : 'Status updated');
        if (t.value === 'cancelled') setTimeout(function () { location.reload(); }, 900);
      }).catch(fail);
    }
  });

  /* ---- product delete from list ---- */
  document.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-delete-product]');
    if (!btn) return;
    var id = btn.dataset.deleteProduct;
    var name = btn.dataset.deleteName || 'this product';
    if (!window.confirm('Permanently delete "' + name + '" from the store and catalog?\n\nPast order history is kept intact.')) return;
    btn.disabled = true; btn.textContent = '…';
    api('/api/admin/product/' + id + '/delete', { permanent: true }).then(function () {
      var row = btn.closest('tr'); if (row) { row.style.transition = 'opacity .3s'; row.style.opacity = '0'; setTimeout(function () { row.remove(); }, 320); }
      toast('Product deleted permanently');
    }).catch(function (er) { btn.disabled = false; btn.textContent = 'Delete'; toast(er.message, { error: true }); });
  });

  /* test email sender on Emails tab */
  var testMailForm = $('#test-mail-form');
  if (testMailForm) {
    testMailForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var to = testMailForm.to.value.trim(), btn = $('#test-mail-btn'), msg = $('#test-mail-msg');
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) { toast('Enter a valid email address', { error: true }); return; }
      btn.disabled = true; msg.textContent = 'Sending via Brevo SMTP…';
      api('/api/admin/emails/test', { to: to }).then(function (r) {
        msg.textContent = '✓ Sent! Message ID: ' + (r.messageId || 'ok');
        toast('Test email sent to ' + to);
        setTimeout(function () { location.reload(); }, 900);
      }).catch(function (er) {
        var extra = (er.data && er.data.hint) ? ' — ' + er.data.hint : '';
        msg.textContent = '✕ Failed: ' + er.message + extra;
        toast('Email failed: ' + er.message, { error: true });
        btn.disabled = false;
      });
    });
  }
})();
