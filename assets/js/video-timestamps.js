(function () {
  'use strict';

  var MAP = window.VIDEO_MAP || {};
  var recipeId = document.body ? document.body.getAttribute('data-recipe-id') : '';
  var conf = recipeId ? MAP[recipeId] : null;
  if (!conf || !conf.lessons) return;

  var RANGE_RE = /(\d{1,2}):(\d{2})(?::(\d{2}))?\s*[–—-]\s*(\d{1,2}):(\d{2})(?::(\d{2}))?/;

  function toSec(min, sec, hour) {
    return hour ? (+hour) * 3600 + (+min) * 60 + (+sec) : (+min) * 60 + (+sec);
  }

  function pad(n) {
    return (n < 10 ? '0' : '') + n;
  }

  function fmt(t) {
    t = Math.max(0, Math.round(t));
    return pad(Math.floor(t / 60)) + ':' + pad(t % 60);
  }

  function norm(s) {
    return s.toLowerCase().replace(/ё/g, 'е').replace(/[^0-9a-zа-я]+/g, ' ').replace(/^\s+|\s+$/g, '').replace(/\s+/g, ' ');
  }

  function lessonKey(label) {
    var m = label.match(/^(урок|серия)\s*_?\s*0*(\d+)$/i);
    if (m) return (m[1].toLowerCase() === 'урок' ? 'урок ' : 'серия ') + parseInt(m[2], 10);
    return norm(label);
  }

  function shortName(path) {
    var name = decodeURI(path.split('/').pop() || '');
    return name.replace(/\.(mp4|mkv|mov|webm|avi|m4v)$/i, '').replace(/_/g, ' ');
  }

  var panel = null;
  var video = null;
  var titleEl = null;
  var segEl = null;
  var chipsEl = null;
  var pathEl = null;
  var msgEl = null;
  var currentPath = null;
  var pendingStart = null;
  var pendingPlay = false;
  var segEnd = 0;

  function injectStyles() {
    if (document.getElementById('tsVideoStyles')) return;
    var style = document.createElement('style');
    style.id = 'tsVideoStyles';
    style.textContent = [
      '.source-badge.ts-play{cursor:pointer;transition:background .15s,color .15s}',
      '.source-badge.ts-play:hover,.source-badge.ts-play:focus-visible{background:#5b6b48;color:#fff;outline:none}',
      '.ts-player{position:fixed;right:18px;bottom:18px;z-index:1000;width:min(580px,calc(100vw - 36px));display:none;flex-direction:column;background:#fff;border:1px solid rgba(91,107,72,.18);border-radius:14px;overflow:hidden;box-shadow:0 18px 50px rgba(31,35,24,.3)}',
      '.ts-player.is-open{display:flex}',
      '.ts-player-head{display:flex;align-items:center;gap:10px;padding:10px 12px;background:#f3f5ec;border-bottom:1px solid #e3e6d8}',
      '.ts-player-titles{display:flex;flex-direction:column;gap:1px;margin-right:auto;min-width:0}',
      '.ts-player-title{font-size:14px;color:#3f4636;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.ts-player-seg{font-size:11px;color:#7a8365}',
      '.ts-player-close{font:inherit;font-size:16px;line-height:1;padding:4px 6px;border:0;background:transparent;color:#6b7458;cursor:pointer}',
      '.ts-player video{display:block;width:100%;max-height:56vh;background:#000}',
      '.ts-player-chips{display:flex;flex-wrap:wrap;gap:6px;padding:8px 12px;background:#fafbf6;border-bottom:1px solid #eceee2}',
      '.ts-player-chips button{font:inherit;font-size:11px;padding:4px 8px;border:1px solid #cfd6bd;border-radius:6px;background:#fff;color:#4c5540;cursor:pointer}',
      '.ts-player-chips button.is-active{background:#5b6b48;border-color:#5b6b48;color:#fff}',
      '.ts-player-foot{padding:7px 12px;font-size:10.5px;color:#8a9179;background:#fbfbf7;word-break:break-all}',
      '.ts-player-msg{margin:0;padding:10px 12px;font-size:12px;color:#a2452a;background:#fff5f2;border-top:1px solid #f0d8d0}',
      '.ts-player-msg[hidden]{display:none}',
      '@media (max-width:720px){.ts-player{right:0;bottom:0;left:0;width:100%;border-radius:14px 14px 0 0}.ts-player video{max-height:42vh}}'
    ].join('');
    document.head.appendChild(style);
  }

  function showMsg(text) {
    if (!msgEl) return;
    msgEl.textContent = text;
    msgEl.hidden = false;
  }

  function clearMsg() {
    if (!msgEl) return;
    msgEl.textContent = '';
    msgEl.hidden = true;
  }

  function buildPanel() {
    injectStyles();
    panel = document.createElement('section');
    panel.className = 'ts-player';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Проигрыватель фрагмента видеоурока');
    panel.innerHTML =
      '<div class="ts-player-head">' +
        '<div class="ts-player-titles">' +
          '<strong class="ts-player-title">Видеоурок</strong>' +
          '<span class="ts-player-seg"></span>' +
        '</div>' +
        '<button type="button" class="ts-player-close" aria-label="Закрыть плеер">✕</button>' +
      '</div>' +
      '<div class="ts-player-chips" hidden></div>' +
      '<video controls preload="metadata" playsinline></video>' +
      '<div class="ts-player-foot"><span class="ts-player-path"></span></div>' +
      '<p class="ts-player-msg" hidden></p>';
    document.body.appendChild(panel);

    video = panel.querySelector('video');
    titleEl = panel.querySelector('.ts-player-title');
    segEl = panel.querySelector('.ts-player-seg');
    chipsEl = panel.querySelector('.ts-player-chips');
    pathEl = panel.querySelector('.ts-player-path');
    msgEl = panel.querySelector('.ts-player-msg');

    panel.querySelector('.ts-player-close').addEventListener('click', close);

    video.addEventListener('loadedmetadata', function () {
      if (pendingStart !== null) {
        var start = pendingStart;
        pendingStart = null;
        if (isFinite(video.duration) && start < video.duration - 0.3) {
          video.currentTime = start;
        }
      }
      if (pendingPlay) {
        pendingPlay = false;
        var attempt = video.play();
        if (attempt && attempt.catch) {
          attempt.catch(function () {
            showMsg('Браузер не запустил воспроизведение — нажмите ▶ в плеере.');
          });
        }
      }
    });

    video.addEventListener('timeupdate', function () {
      if (segEnd && video.currentTime >= segEnd - 0.05) {
        video.pause();
      }
    });

    video.addEventListener('error', function () {
      showMsg('Не удалось открыть файл. Проверьте путь: ' + decodeURI(currentPath || ''));
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && panel.classList.contains('is-open')) close();
    });
  }

  function setSource(path) {
    if (currentPath === path) return;
    currentPath = path;
    pathEl.textContent = decodeURI(path);
    video.src = encodeURI(path);
    video.load();
  }

  function playFile(path, start, end) {
    segEnd = end || 0;
    clearMsg();
    var switched = currentPath !== path;
    setSource(path);
    titleEl.textContent = shortName(path);
    pendingPlay = true;
    if (switched) {
      pendingStart = start;
    } else if (video.readyState >= 1 && isFinite(video.duration) && start < video.duration - 0.3) {
      video.currentTime = start;
      var attempt = video.play();
      if (attempt && attempt.catch) {
        attempt.catch(function () {});
      }
    } else {
      pendingStart = start;
    }
    renderChips();
  }

  function renderChips() {
    if (!chipsEl) return;
    var entries = chipsEl._entries || [];
    if (entries.length < 2) {
      chipsEl.hidden = true;
      return;
    }
    chipsEl.hidden = false;
    chipsEl.innerHTML = '';
    entries.forEach(function (path) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = shortName(path);
      btn.classList.toggle('is-active', path === currentPath);
      btn.addEventListener('click', function () {
        playFile(path, chipsEl._start || 0, chipsEl._end || 0);
      });
      chipsEl.appendChild(btn);
    });
  }

  function open(paths, start, end, label) {
    if (!panel) buildPanel();
    panel.classList.add('is-open');
    segEl.textContent = end ? 'фрагмент ' + fmt(start) + '–' + fmt(end) : 'весь урок';
    if (chipsEl) {
      chipsEl._entries = paths;
      chipsEl._start = start;
      chipsEl._end = end;
    }
    playFile(paths[0], start, end);
    if (label) panel.setAttribute('aria-label', 'Видеоурок: ' + label);
  }

  function close() {
    if (!panel) return;
    if (video) video.pause();
    panel.classList.remove('is-open');
  }

  function init() {
    var badges = document.querySelectorAll('.source-badge');
    var bound = 0;
    Array.prototype.forEach.call(badges, function (badge) {
      var text = badge.textContent;
      if (text.indexOf('⏱') < 0) return;
      var range = text.match(RANGE_RE);
      if (!range) return;
      var label = text.replace(/^[\s⏱]*/, '').split(':')[0].trim();
      var key = lessonKey(label);
      var files = conf.lessons[key];
      if (!files || !files.length) return;

      var start = toSec(range[1], range[2], range[3]);
      var end = toSec(range[4], range[5], range[6]);

      badge.classList.add('ts-play');
      badge.setAttribute('role', 'button');
      badge.tabIndex = 0;
      badge.title = 'Открыть видео: ' + shortName(files[0]) + ', ' + fmt(start) + '–' + fmt(end);

      var handler = function (e) {
        if (e) e.preventDefault();
        open(files, start, end, label);
      };
      badge.addEventListener('click', handler);
      badge.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') handler(e);
      });
      bound++;
    });
    window.__tsBoundBadges = bound;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
