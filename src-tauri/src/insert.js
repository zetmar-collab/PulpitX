// Wkleja tekst w pole posta na x.com. Niczego nie publikuje.
// mode: "post" (puste pole), "append" (dopisz do tego, co jest), "thread" (dodaj kolejny post).
// Grafiki czekają w window.__pulpitxMedia jako [{mime, data}] (base64), w kawałkach z timeline.rs.
// Zwraca: inserted | noimage | opening | busy | loading | missing. Po "opening" wynik trafia do
// window.__pulpitxInsert, skąd odczytuje go timeline.rs.
(function (text, mode) {
  function visible(el) { return el.offsetParent !== null; }
  function find() {
    var nodes = Array.prototype.slice.call(document.querySelectorAll(
      '[data-testid^="tweetTextarea_"][contenteditable="true"], [data-testid^="tweetTextarea_"] [contenteditable="true"]'
    )).filter(visible);
    return nodes.length ? nodes[nodes.length - 1] : null;
  }
  function empty(el) { return (el.textContent || '').replace(/[\s\u200b\ufeff]/g, '') === ''; }
  function files() {
    return (window.__pulpitxMedia || []).map(function (item, i) {
      var raw = atob(item.data);
      var bytes = new Uint8Array(raw.length);
      for (var n = 0; n < raw.length; n += 1) bytes[n] = raw.charCodeAt(n);
      return new File([bytes], 'grafika-' + (i + 1) + '.' + item.mime.split('/')[1], { type: item.mime });
    });
  }
  // Pole wyboru pliku należące do tego samego okna posta co pole tekstu.
  function fileInput(el) {
    for (var node = el.parentElement; node; node = node.parentElement) {
      var input = node.querySelector('input[type="file"][data-testid="fileInput"]');
      if (input) return input;
    }
    return null;
  }
  function attach(el) {
    var list = files();
    if (!list.length) return true;
    var data = new DataTransfer();
    list.forEach(function (file) { data.items.add(file); });
    var input = fileInput(el);
    if (!input) return false;
    input.files = data.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  function fill(el) {
    if (text) put(el);
    try { return attach(el) ? 'inserted' : 'noimage'; } catch { return 'noimage'; }
  }
  function put(el) {
    el.focus();
    var data = new DataTransfer();
    data.setData('text/plain', text);
    var paste = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
    el.dispatchEvent(paste);
    if (!paste.defaultPrevented) document.execCommand('insertText', false, text);
  }
  function done(status) { if (status !== 'opening') delete window.__pulpitxMedia; window.__pulpitxInsert = status; return status; }
  function waitFor(ready) {
    var tries = 0;
    var timer = setInterval(function () {
      tries += 1;
      var next = find();
      if (next && ready(next)) { clearInterval(timer); done(fill(next)); }
      else if (tries > 40) { clearInterval(timer); done(next ? 'busy' : 'missing'); }
    }, 100);
    return done('opening');
  }

  var box = find();
  if (box) {
    if (empty(box) || mode === 'append') return done(fill(box));
    if (mode !== 'thread') return done('busy');
    var add = Array.prototype.slice.call(document.querySelectorAll('[data-testid="addButton"]')).filter(visible).pop();
    if (!add) return done('busy');
    add.click();
    return waitFor(function (el) { return el !== box && empty(el); });
  }
  var button = document.querySelector('[data-testid="SideNav_NewTweet_Button"]');
  if (!button) return done(document.readyState === 'complete' ? 'missing' : 'loading');
  button.click();
  return waitFor(function (el) { return empty(el) || mode === 'append'; });
})
