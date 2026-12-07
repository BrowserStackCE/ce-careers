(function () {
  'use strict';

  var cfg = window.CE_CONFIG || {};
  var form = document.getElementById('buildForm');
  var sendBtn = document.getElementById('sendBtn');
  var message = document.getElementById('message');
  var progress = document.getElementById('progress');

  function field(id) { return document.getElementById(id).value.trim(); }

  // People often type "myapp.vercel.app"; treat that as https://myapp.vercel.app.
  function withScheme(value) {
    return value && !/^[a-z][a-z0-9+.-]*:/i.test(value) ? 'https://' + value : value;
  }

  function show(text, kind) {
    message.textContent = text || '';
    message.className = 'message' + (kind ? ' ' + kind : '');
  }

  function isWebLink(value) {
    try {
      var u = new URL(value);
      return u.protocol === 'https:' || u.protocol === 'http:';
    } catch (e) {
      return false;
    }
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var name = field('name');
    var email = field('email');
    var appUrl = withScheme(field('appUrl'));
    var codeUrl = withScheme(field('codeUrl'));

    if (name.length < 2) return show('Please enter your name.', 'error');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return show('Please enter a valid email address.', 'error');
    if (!isWebLink(appUrl)) return show('That does not look like a web link. Please paste the address of your app, e.g. https://myapp.vercel.app or http://localhost:3000', 'error');
    if (codeUrl && !isWebLink(codeUrl)) return show('Please enter the full link to your code, or leave it empty.', 'error');

    show('Sending…', 'info');
    progress.hidden = false;
    sendBtn.disabled = true;

    // A plain-text body keeps this a "simple" request: Apps Script cannot answer a CORS preflight.
    fetch(cfg.APPS_SCRIPT_URL, {
      method: 'POST',
      body: JSON.stringify({
        type: 'build',
        name: name,
        email: email,
        appUrl: appUrl,
        codeUrl: codeUrl,
        notes: field('notes'),
        website: field('website'),
        userAgent: navigator.userAgent
      })
    })
      .then(function (res) { return res.json(); })
      .then(function (data) {
        progress.hidden = true;
        if (!data.ok) {
          sendBtn.disabled = false;
          return show(data.error || 'Something went wrong. Please try again.', 'error');
        }
        if (data.warning) document.getElementById('doneNote').textContent = data.warning;
        form.hidden = true;
        document.getElementById('done').hidden = false;
      })
      .catch(function () {
        progress.hidden = true;
        sendBtn.disabled = false;
        show('We could not reach the server. Check your connection and try again.', 'error');
      });
  });
})();
