(function () {
  'use strict';

  var cfg = window.CE_CONFIG || {};
  var MAX_SECONDS = cfg.MAX_SECONDS || 120;
  var MAX_BYTES = (cfg.MAX_UPLOAD_MB || 30) * 1024 * 1024;
  var MIN_SECONDS = 15;

  var $ = function (id) { return document.getElementById(id); };
  var els = {
    form: $('videoForm'), name: $('name'), email: $('email'), website: $('website'), consent: $('consent'),
    preview: $('preview'), stageEmpty: $('stageEmpty'), cameraBtn: $('cameraBtn'),
    recBadge: $('recBadge'), timer: $('timer'), maxTime: $('maxTime'), maxMb: $('maxMb'),
    recordBtn: $('recordBtn'), stopBtn: $('stopBtn'), retakeBtn: $('retakeBtn'), fileInput: $('fileInput'),
    message: $('message'), progress: $('progress'), progressBar: $('progressBar'), sendBtn: $('sendBtn'),
    done: $('done'), doneFormLink: $('doneFormLink')
  };

  var stream = null;
  var recorder = null;
  var chunks = [];
  var tick = null;
  var startedAt = 0;
  var video = null; // { blob, mimeType, seconds, source }
  var sending = false;
  var frameCanvas = null; // a still from the video, used for the email thumbnail

  // ---------- Links ----------
  document.querySelectorAll('[data-link="jd"]').forEach(function (a) { a.href = cfg.JD_URL || '#'; });
  document.querySelectorAll('[data-link="form"]').forEach(function (a) { a.href = formUrl(''); });
  els.maxTime.textContent = clock(MAX_SECONDS);
  els.maxMb.textContent = String(cfg.MAX_UPLOAD_MB || 30);

  function formUrl(email) {
    var url = cfg.FORM_URL || '#';
    if (email && cfg.FORM_EMAIL_ENTRY) {
      url += (url.indexOf('?') === -1 ? '?' : '&') + 'usp=pp_url&' +
        encodeURIComponent(cfg.FORM_EMAIL_ENTRY) + '=' + encodeURIComponent(email);
    }
    return url;
  }

  // ---------- Helpers ----------
  function clock(s) {
    s = Math.max(0, Math.round(s));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  function say(text, kind) {
    els.message.textContent = text || '';
    els.message.className = 'message' + (kind ? ' ' + kind : '');
  }

  function show(el, on) { el.hidden = !on; }

  function pickMimeType() {
    if (!window.MediaRecorder || !MediaRecorder.isTypeSupported) return '';
    var types = [
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/mp4',
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm'
    ];
    for (var i = 0; i < types.length; i++) {
      if (MediaRecorder.isTypeSupported(types[i])) return types[i];
    }
    return '';
  }

  function canRecord() {
    return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
  }

  function emailOk(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v); }

  function refreshSend() {
    els.sendBtn.disabled = sending || !video;
  }

  // ---------- Email thumbnail ----------
  function grabFrame(el) {
    try {
      if (!el || !el.videoWidth) return null;
      var c = document.createElement('canvas');
      c.width = 640;
      c.height = Math.round(640 * el.videoHeight / el.videoWidth);
      c.getContext('2d').drawImage(el, 0, 0, c.width, c.height);
      return c;
    } catch (e) {
      return null;
    }
  }

  // The frame with a play button and the length drawn on it, as base64 JPEG ('' if there is no frame).
  function makeThumb(seconds) {
    if (!frameCanvas) return '';
    try {
      var c = document.createElement('canvas');
      c.width = frameCanvas.width;
      c.height = frameCanvas.height;
      var g = c.getContext('2d');
      var w = c.width, h = c.height;
      g.drawImage(frameCanvas, 0, 0);
      g.fillStyle = 'rgba(0, 0, 0, 0.18)';
      g.fillRect(0, 0, w, h);

      var r = Math.round(h * 0.14);
      g.beginPath();
      g.arc(w / 2, h / 2, r, 0, Math.PI * 2);
      g.fillStyle = 'rgba(255, 255, 255, 0.92)';
      g.fill();
      g.beginPath();
      g.moveTo(w / 2 - r * 0.32, h / 2 - r * 0.45);
      g.lineTo(w / 2 - r * 0.32, h / 2 + r * 0.45);
      g.lineTo(w / 2 + r * 0.5, h / 2);
      g.closePath();
      g.fillStyle = '#001743';
      g.fill();

      if (seconds) {
        var label = clock(seconds);
        g.font = 'bold 22px -apple-system, Segoe UI, Roboto, Arial, sans-serif';
        var tw = g.measureText(label).width;
        g.fillStyle = 'rgba(0, 0, 0, 0.7)';
        g.fillRect(w - tw - 28, h - 44, tw + 16, 32);
        g.fillStyle = '#fff';
        g.textBaseline = 'middle';
        g.fillText(label, w - tw - 20, h - 28);
      }
      var url = c.toDataURL('image/jpeg', 0.82);
      return url.slice(url.indexOf(',') + 1);
    } catch (e) {
      return '';
    }
  }

  function stopCamera() {
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
    stream = null;
  }

  function showLive() {
    els.preview.controls = false;
    els.preview.muted = true;
    els.preview.classList.add('mirror');
    els.preview.removeAttribute('src');
    els.preview.srcObject = stream;
    els.preview.play().catch(function () {});
  }

  function showPlayback(blob) {
    els.preview.srcObject = null;
    els.preview.classList.remove('mirror');
    if (els.preview.src) URL.revokeObjectURL(els.preview.src);
    els.preview.src = URL.createObjectURL(blob);
    els.preview.muted = false;
    els.preview.controls = true;
  }

  // ---------- Camera and recording ----------
  if (!canRecord()) {
    els.cameraBtn.hidden = true;
    els.stageEmpty.querySelector('p').textContent = 'This browser cannot record here. Please upload a video file below.';
  }

  els.cameraBtn.addEventListener('click', function () {
    say('');
    navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
      audio: { echoCancellation: true, noiseSuppression: true }
    }).then(function (s) {
      stream = s;
      show(els.stageEmpty, false);
      showLive();
      show(els.recordBtn, true);
    }).catch(function (err) {
      var name = err && err.name;
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        say('Camera or microphone access was blocked. Allow it in your browser\'s site settings and try again, or upload a video file.', 'error');
      } else if (name === 'NotFoundError' || name === 'OverconstrainedError') {
        say('No camera or microphone was found. You can upload a video file instead.', 'error');
      } else if (name === 'NotReadableError') {
        say('Your camera is being used by another app. Close it and try again.', 'error');
      } else {
        say('We could not start your camera. You can upload a video file instead.', 'error');
      }
    });
  });

  els.recordBtn.addEventListener('click', function () {
    if (!stream) return;
    say('');
    chunks = [];
    var mimeType = pickMimeType();
    var options = { videoBitsPerSecond: 1200000, audioBitsPerSecond: 64000 };
    if (mimeType) options.mimeType = mimeType;
    try {
      recorder = new MediaRecorder(stream, options);
    } catch (e) {
      recorder = new MediaRecorder(stream);
    }
    recorder.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
    recorder.onstop = finishRecording;
    recorder.start(1000);
    startedAt = Date.now();
    frameCanvas = null;
    setTimeout(function () {
      if (recorder && recorder.state === 'recording') frameCanvas = grabFrame(els.preview);
    }, 2000);
    els.timer.textContent = '0:00';
    show(els.recBadge, true);
    show(els.recordBtn, false);
    show(els.stopBtn, true);
    tick = setInterval(function () {
      var s = (Date.now() - startedAt) / 1000;
      els.timer.textContent = clock(s);
      if (s >= MAX_SECONDS) stopRecording();
    }, 250);
  });

  function stopRecording() {
    clearInterval(tick);
    if (recorder && recorder.state !== 'inactive') recorder.stop();
  }

  els.stopBtn.addEventListener('click', stopRecording);

  function finishRecording() {
    var seconds = Math.min(MAX_SECONDS, (Date.now() - startedAt) / 1000);
    var type = (recorder && recorder.mimeType) || (chunks[0] && chunks[0].type) || 'video/webm';
    var blob = new Blob(chunks, { type: type.split(';')[0] });
    show(els.recBadge, false);
    show(els.stopBtn, false);
    show(els.retakeBtn, true);
    if (!frameCanvas) frameCanvas = grabFrame(els.preview); // stopped within 2 seconds
    stopCamera();

    if (blob.size > MAX_BYTES) {
      video = null;
      say('That recording is too large to send. Please record again, a little shorter.', 'error');
    } else {
      video = { blob: blob, mimeType: blob.type, seconds: Math.round(seconds), source: 'recorded' };
      showPlayback(blob);
      if (seconds < MIN_SECONDS) {
        say('That was quite short. Watch it back; you can record again if you want to add more.', 'info');
      } else {
        say('Watch your video. If you are happy with it, send it below.', 'info');
      }
    }
    refreshSend();
  }

  els.retakeBtn.addEventListener('click', function () {
    video = null;
    frameCanvas = null;
    refreshSend();
    show(els.retakeBtn, false);
    say('');
    if (canRecord()) {
      els.cameraBtn.click();
    } else {
      show(els.stageEmpty, true);
    }
  });

  // ---------- Upload a file instead ----------
  els.fileInput.addEventListener('change', function () {
    var file = els.fileInput.files && els.fileInput.files[0];
    els.fileInput.value = '';
    if (!file) return;
    if (!/^video\//.test(file.type)) {
      say('That file is not a video. Please choose a video file.', 'error');
      return;
    }
    if (file.size > MAX_BYTES) {
      say('That file is ' + (file.size / 1048576).toFixed(0) + ' MB. Please keep it under ' + (cfg.MAX_UPLOAD_MB || 30) +
        ' MB: record a shorter video, or record it on this page instead.', 'error');
      return;
    }
    if (recorder && recorder.state !== 'inactive') stopRecording();
    stopCamera();

    frameCanvas = null;
    var probe = document.createElement('video');
    var accepted = false;
    probe.preload = 'auto';
    probe.muted = true;
    probe.playsInline = true;
    probe.onloadedmetadata = function () {
      var d = isFinite(probe.duration) ? probe.duration : 0;
      // Seek a little way in for the thumbnail; give up on the thumbnail after 3 seconds.
      probe.onseeked = function () { frameCanvas = grabFrame(probe); accept(d); };
      setTimeout(function () { accept(d); }, 3000);
      try { probe.currentTime = Math.min(1, d ? d / 2 : 0.1); } catch (e) { accept(d); }
    };
    probe.onerror = function () { accept(0); };
    probe.src = URL.createObjectURL(file);

    function accept(seconds) {
      if (accepted) return;
      accepted = true;
      URL.revokeObjectURL(probe.src);
      if (seconds > MAX_SECONDS + 10) {
        say('That video is ' + clock(seconds) + ' long. Please keep it to ' + clock(MAX_SECONDS) + ' or less.', 'error');
        return;
      }
      video = { blob: file, mimeType: file.type, seconds: Math.round(seconds), source: 'uploaded' };
      show(els.stageEmpty, false);
      show(els.recordBtn, false);
      show(els.retakeBtn, canRecord());
      showPlayback(file);
      say('Watch your video. If you are happy with it, send it below.', 'info');
      refreshSend();
    }
  });

  // ---------- Send ----------
  els.form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (sending || !video) return;

    var name = els.name.value.trim();
    var email = els.email.value.trim();
    if (name.length < 2) { say('Please enter your name.', 'error'); els.name.focus(); return; }
    if (!emailOk(email)) { say('Please enter a valid email address.', 'error'); els.email.focus(); return; }
    if (!els.consent.checked) { say('Please tick the consent box.', 'error'); return; }
    if (!cfg.APPS_SCRIPT_URL || cfg.APPS_SCRIPT_URL.indexOf('http') !== 0) {
      say('Video upload is not set up yet. Please try again later.', 'error');
      return;
    }

    sending = true;
    refreshSend();
    say('Preparing your video…', 'info');

    var reader = new FileReader();
    reader.onerror = function () { failed('We could not read your video. Please record it again.'); };
    reader.onload = function () {
      var dataUrl = String(reader.result || '');
      var payload = JSON.stringify({
        name: name,
        email: email,
        consent: true,
        website: els.website.value,
        source: video.source,
        durationSec: video.seconds,
        mimeType: video.mimeType || 'video/webm',
        userAgent: navigator.userAgent,
        thumb: makeThumb(video.seconds),
        data: dataUrl.slice(dataUrl.indexOf(',') + 1)
      });
      upload(payload, email);
    };
    reader.readAsDataURL(video.blob);
  });

  function upload(payload, email) {
    var xhr = new XMLHttpRequest();
    xhr.open('POST', cfg.APPS_SCRIPT_URL);
    // Apps Script cannot answer a CORS preflight, so this must stay a "simple" request:
    // a plain-text body, no custom headers, and NO xhr.upload listeners (any listener there forces a preflight).
    // That is why the bar below is an animation, not real upload progress.
    xhr.setRequestHeader('Content-Type', 'text/plain;charset=utf-8');
    show(els.progress, true);
    els.progress.classList.add('indeterminate');
    say('Sending your video… this can take up to a minute. Please keep this page open.', 'info');

    xhr.onload = function () {
      var res = null;
      try { res = JSON.parse(xhr.responseText); } catch (err) { res = null; }
      if (xhr.status === 200 && res && res.ok) {
        els.progressBar.style.width = '100%';
        succeeded(email);
      } else {
        failed((res && res.error) || 'Your video did not reach us. Please try again.');
      }
    };
    xhr.onerror = function () { failed('Your video did not reach us. Check your internet connection and try again.'); };
    xhr.ontimeout = xhr.onerror;
    xhr.timeout = 10 * 60 * 1000;
    xhr.send(payload);
  }

  function succeeded(email) {
    sending = false;
    video = null;
    if (els.preview.src) URL.revokeObjectURL(els.preview.src);
    els.doneFormLink.href = formUrl(email);
    show(els.form, false);
    show(els.done, true);
  }

  function failed(text) {
    sending = false;
    show(els.progress, false);
    say(text, 'error');
    refreshSend();
  }

  window.addEventListener('beforeunload', function (e) {
    if (video || sending) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
})();
