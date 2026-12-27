// Wkleja tekst w pole posta na x.com. Niczego nie publikuje.
// mode: "post" (puste pole), "append" (dopisz do tego, co jest), "thread" (dodaj kolejny post).
// Grafiki czekają w window.__pulpitxMedia jako [{mime, data}] (base64), w kawałkach z timeline.rs.
// Zwraca: inserted | noimage | opening | busy | loading | missing. Po "opening" wynik trafia do
// window.__pulpitxInsert, skąd odczytuje go timeline.rs.
//
// X ma dwa układy strony. Nowy (grudzień 2026): zwykłe <textarea> bez data-testid, na /home oraz
// w oknie [role=dialog]. Starszy: edytor contenteditable z data-testid="tweetTextarea_N".
(function (text, mode) {
  function visible(el) { return el.offsetParent !== null; }
  function all(root, selector) { return Array.prototype.slice.call(root.querySelectorAll(selector)); }
  var FILE = 'input[type="file"][data-testid="fileInput"], input[type="file"][accept*="image"]';
  // Najbliższy przodek pola tekstu, który ma też wybór pliku: całe okno pisania posta.
  function composer(el) {
    for (var node = el.parentElement; node && node !== document.body; node = node.parentElement) {
      if (node.querySelector(FILE)) return node;
    }
    return null;
  }
  // Pola posta w otwartym oknie albo na stronie głównej. Pole odpowiedzi pod cudzym postem i czat
  // też są <textarea>, dlatego poza oknem liczy się tylko /home.
  function boxes() {
    var old = all(document,
      '[data-testid^="tweetTextarea_"][contenteditable="true"], [data-testid^="tweetTextarea_"] [contenteditable="true"]'
    ).filter(visible);
    if (old.length) return old;
    var areas = all(document, 'textarea').filter(function (el) { return visible(el) && composer(el); });
    var inDialog = areas.filter(function (el) { return el.closest('[role="dialog"]'); });
    if (inDialog.length) return inDialog;
    return location.pathname === '/home' ? areas : [];
  }
  function find() { return boxes().pop() || null; }
  function content(el) { return el.tagName === 'TEXTAREA' ? el.value : el.textContent || ''; }
  function empty(el) { return content(el).replace(/[\s\u200b\ufeff]/g, '') === ''; }
  // Przycisk „+” (kolejny post). Nigdy nie zgadujemy po położeniu, bo obok stoi przycisk publikacji.
  function addButton(el) {
    var old = all(document, '[data-testid="addButton"]').filter(visible).pop();
    if (old) return old;
    return all(composer(el) || document.createElement('div'), 'button').filter(function (button) {
      return visible(button) && !button.disabled && (
        /^(dodaj kolejny wpis|add another post|add post)$/i.test(button.getAttribute('aria-label') || '') ||
        button.querySelector('path[d="M13 4v7h7v2h-7v7h-2v-7H4v-2h7V4z"]')
      );
    }).pop() || null;
  }
  function files() {
    return (window.__pulpitxMedia || []).map(function (item, i) {
      var raw = atob(item.data);
      var bytes = new Uint8Array(raw.length);
      for (var n = 0; n < raw.length; n += 1) bytes[n] = raw.charCodeAt(n);
      return new File([bytes], 'grafika-' + (i + 1) + '.' + item.mime.split('/')[1], { type: item.mime });
    });
  }
  function attach(el) {
    var list = files();
    if (!list.length) return true;
    var data = new DataTransfer();
    list.forEach(function (file) { data.items.add(file); });
    var area = composer(el);
    var input = area && area.querySelector(FILE);
    if (!input) return false;
    input.files = data.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  function fill(el) {
    if (text && !put(el)) return 'missing';
    try { return attach(el) ? 'inserted' : 'noimage'; } catch { return 'noimage'; }
  }
  // Zwraca false, gdy pole nie przyjęło tekstu.
  function put(el) {
    el.focus();
    if (el.tagName === 'TEXTAREA') {
      var before = el.value;
      el.setSelectionRange(before.length, before.length);
      if (document.execCommand) document.execCommand('insertText', false, text);
      if (el.value === before) {
        // React śledzi wartość pola, więc trzeba ją ustawić z pominięciem jego nakładki.
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, before + text);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
      return el.value !== before;
    }
    var data = new DataTransfer();
    data.setData('text/plain', text);
    var paste = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
    el.dispatchEvent(paste);
    if (!paste.defaultPrevented) document.execCommand('insertText', false, text);
    return true;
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
    var add = addButton(box);
    if (!add) return done('busy');
    add.click();
    return waitFor(function (el) { return el !== box && empty(el) && boxes().length > 1; });
  }
  var button = document.querySelector('[data-testid="SideNav_NewTweet_Button"]') ||
    all(document, 'a[href="/compose/post"]').filter(visible).pop();
  if (!button) return done(document.readyState === 'complete' ? 'missing' : 'loading');
  button.click();
  return waitFor(function (el) { return empty(el) || mode === 'append'; });
})
