/* Kindle E-Ink Desk Companion — Strict ES5 for Kindle PW3 WebKit (Stitch v4) */
(function () {
  var DAYS_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  var PAGE_SIZE = 3;
  var DAY_START_HR = 0;
  var DAY_END_HR = 24;
  var HOUR_PX = 74;
  var CAL_TOTAL_WIDTH = 620;
  var CAL_BASE_LEFT = 14;
  var CAL_LANE_GAP = 10;
  var CAL_SCROLL_STEP = 296;
  var ST_CHART_HEIGHT_PX = 254;
  var isCloudHost = /\.workers\.dev$/i.test(window.location.hostname || '');
  var liveInFlight = false;
  var txLedTimer = null;
  var rxLedTimer = null;
  var lastTxPulseMs = 0;
  var lastRxPulseMs = 0;
  var LED_PULSE_MS = 380;
  var LED_IDLE_DEBOUNCE_MS = 1200;

  var MUSE_WAVE_PATH = 'M63.043 0c9.243 0 15.854 7.218 15.854 18.542c0 11.322-1.826 21.536-4.854 43.22c-2.172 15.192-5.895 38.387-7.448 48.031c2.982-5.702 9.969-19.029 11.208-21.531c14.635-29.536 29.887-55.921 34.282-62.907c5.829-9.328 10.955-13.063 18.885-13.063c4.119 0 9.02 2.08 11.448 4.854c3.293 3.765 3.98 9.834 3.865 16.448c-.172 10.146-1.488 26.324-3.292 44.355c-.803 8.028-2.352 24.414-3.396 35.407c9.369-16.761 26.707-47.59 33.699-58.355c6.094-9.384 12.221-15.427 20.458-15.428c7.107 0 15.866 5.023 15.344 18.376c-.767 19.708-3.61 62.633-4.906 81.897c8.718-12.69 20.165-31.472 24.459-38.532c4.34-7.14 8.794-12.909 15.552-13.105c6.935-.2 11.58 4.514 11.792 11.792c.21 7.28-4.128 15.467-9.886 24.761c-6.248 10.086-13.241 20.88-21.75 30.959c-8.508 10.077-16.328 17.74-28.26 17.74c-10.688 0-18.208-7.103-18.73-20.105c-.272-6.813 1.017-21.465 1.99-32.917c1.125-13.26 2.486-26.064 3.437-34.532c-9.394 17.202-29.166 53.221-38.063 67.282c-8.706 13.757-12.947 18.603-22.136 18.605c-9.191 0-13.224-6.62-13.354-16.584c-.147-10.806 7.97-75.694 10.719-97.313c-4.456 9.535-15.41 32.944-22.282 46.865c-6.647 13.47-17.795 36.747-25.885 50.157c-5.83 9.66-12.377 16.874-22.084 16.875c-9.708 0-15.188-6.526-15.188-17.021s3.039-27.98 6.303-49.668a1998 1998 0 0 1 5.593-34.052c1.539-8.776 4.211-24.216 5.854-33.698c-7.465 11.625-20.901 32.55-24.99 38.854c-4.545 7.012-8.625 12.124-15.385 12.125C4.436 88.334 0 82.512 0 75.751s3.439-11.973 9.02-21.146c7.17-11.788 20.056-27.856 27.116-36.292C44.456 8.37 52.772 0 63.043 0';
  var ANTIGRAVITY_LOGO_PATH = 'M21.751 22.607c1.34 1.005 3.35.335 1.508-1.508C17.73 15.74 18.904 1 12.037 1 5.17 1 6.342 15.74.815 21.1c-2.01 2.009.167 2.511 1.507 1.506 5.192-3.517 4.857-9.714 9.715-9.714 4.857 0 4.522 6.197 9.714 9.715z';
  var WHATSAPP_BUBBLE_PATH = 'M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.82 9.82 0 0 0 12.04 2zm0 1.8c4.47 0 8.11 3.64 8.11 8.11 0 4.47-3.64 8.11-8.11 8.11-1.45 0-2.87-.39-4.11-1.12l-.29-.17-3.12.82.83-3.04-.19-.31a8.06 8.06 0 0 1-1.23-4.29c0-4.47 3.64-8.11 8.11-8.11z';
  var WHATSAPP_PHONE_PATH = 'M9.6 7.45c-.2-.45-.41-.46-.6-.47h-.51c-.18 0-.47.07-.71.34-.25.27-.94.92-.94 2.24s.96 2.6 1.1 2.78c.13.18 1.86 2.98 4.6 4.06 2.27.9 2.73.72 3.23.67.49-.05 1.59-.65 1.81-1.28.22-.63.22-1.17.16-1.28-.07-.11-.25-.18-.51-.31-.27-.13-1.59-.78-1.83-.87-.25-.09-.43-.13-.6.13-.18.27-.7.87-.85 1.05-.16.18-.31.2-.58.07-.27-.13-1.13-.42-2.16-1.33-.8-.71-1.34-1.59-1.5-1.86-.16-.27-.02-.41.12-.54.12-.12.27-.31.4-.47.13-.16.18-.27.27-.45.09-.18.04-.34-.02-.47-.07-.13-.59-1.45-.82-1.97z';
  var OUTLOOK_TILE_PATH = 'M1 7.5A1.5 1.5 0 0 1 2.5 6h9A1.5 1.5 0 0 1 13 7.5v9a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 1 16.5v-9zm6 0.9c-1.85 0-3.3 1.55-3.3 3.6s1.45 3.6 3.3 3.6 3.3-1.55 3.3-3.6-1.45-3.6-3.3-3.6zm0 1.7c.88 0 1.5.8 1.5 1.9s-.62 1.9-1.5 1.9-1.5-.8-1.5-1.9.62-1.9 1.5-1.9z';
  var OUTLOOK_ENV_PATH = 'M9.5 3h10A1.5 1.5 0 0 1 21 4.5V6h-1.8V4.6H11V5H9.5V3zm4.9 4.5h7.1A1.5 1.5 0 0 1 23 9v9.5a1.5 1.5 0 0 1-1.5 1.5H10a1.5 1.5 0 0 1-1.5-1.5v-.5h1.8v.3h10.9v-7.1l-6.8 4.4v-2.1l6.4-4.2h-6.4V7.5z';

  function getSourceBadgeInfo(item, compact) {
    var isAgent = item && item.kind === 'agent';
    var isCalendar = item && item.kind === 'calendar';
    var sourceRaw = String((item && item.source) || (isAgent ? 'ANTIGRAVITY \u00B7 INPUT' : (isCalendar ? 'ALL DAY' : 'MUSE'))).toUpperCase();
    var tagRaw = String((item && item.tag) || '').toLowerCase();
    if (isAgent) {
      return {
        cls: 'badge-agent',
        label: sourceRaw.replace(/^AGENT\b/i, 'ANTIGRAVITY'),
        svg: '<svg class="' + (compact ? '' : 'badge-icon-agy') + '" width="' + (compact ? 16 : 20) + '" height="' + (compact ? 15 : 17) + '" viewBox="-1 0 26 24" fill="currentColor" aria-hidden="true"><path d="' + ANTIGRAVITY_LOGO_PATH + '"></path></svg>'
      };
    }
    if (isCalendar) {
      return {
        cls: 'badge-muse',
        label: (sourceRaw === 'LOW PRIORITY' || sourceRaw === 'SYSTEM') ? sourceRaw : ('CALENDAR \u00B7 ' + sourceRaw),
        svg: ''
      };
    }
    if (/\bWHATSAPP\b|^WA\b/i.test(sourceRaw) || tagRaw.indexOf('wa:') === 0) {
      return {
        cls: 'badge-muse',
        label: 'WHATSAPP',
        svg: '<svg class="' + (compact ? '' : 'badge-icon-wa') + '" width="' + (compact ? 16 : 19) + '" height="' + (compact ? 16 : 19) + '" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="' + WHATSAPP_BUBBLE_PATH + '"></path><path d="' + WHATSAPP_PHONE_PATH + '"></path></svg>'
      };
    }
    if (/\b(OUTLOOK|EMAIL|MAIL|GMAIL)\b/i.test(sourceRaw) || tagRaw.indexOf('mail:') === 0) {
      return {
        cls: 'badge-muse',
        label: 'OUTLOOK',
        svg: '<svg class="' + (compact ? '' : 'badge-icon-outlook') + '" width="' + (compact ? 17 : 20) + '" height="' + (compact ? 17 : 20) + '" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="' + OUTLOOK_TILE_PATH + '"></path><path d="' + OUTLOOK_ENV_PATH + '"></path></svg>'
      };
    }
    var museLabel = (sourceRaw.indexOf('AGENT') === 0 || sourceRaw.indexOf('ANTIGRAVITY') === 0 || sourceRaw.indexOf('MUSE') === 0)
      ? sourceRaw
      : ('MUSE \u00B7 ' + sourceRaw);
    return {
      cls: 'badge-muse',
      label: museLabel,
      svg: '<svg class="' + (compact ? '' : 'badge-icon-muse') + '" width="' + (compact ? 18 : 20) + '" height="' + (compact ? 12 : 14) + '" viewBox="0 0 256 174" fill="currentColor" aria-hidden="true"><path d="' + MUSE_WAVE_PATH + '"></path></svg>'
    };
  }

  var activeTab = 'agent';
  var prayerData = null;
  var calendarData = null;
  var dismissedPrayerKey = '';

  var boardItems = [];
  var filteredItems = [];
  var boardItemsById = {};
  var boardPage = 0;
  var lastBriefSig = '';
  var lastAgentBannerSig = '';
  var lastWaSecSig = '';
  var lastMailSecSig = '';
  var lastOtherSecSig = '';
  var lastFocusSig = '';
  var seenNotifIds = {};
  var notifBooted = false;
  var POPUP_AUTO_CLOSE_MS = 15000;
  var notifPingTimer = null;
  var alertModalTimer = null;
  var expandedAlertItem = null;
  var lastPingItem = null;
  var lastFocusBriefItem = null;

  var calDateKey = '';
  var calIsToday = true;
  var calAutoScrolledDate = '';
  var calUserScrolledDates = {};
  var isAutoScrollingCal = false;
  var lastCalAutoTop = 0;
  var calReqSeq = 0;
  var calAllDayItems = [];
  var calTimedItems = [];
  var liveDaySummary = null;
  var leftDaySummaryItem = null;
  var lastLeftDaySummarySig = '';
  var lastCalRenderSig = '';
  var weatherData = null;
  var weatherViewMode = '24h';
  var lastWeatherRenderSig = '';
  var lastStRenderSig = '';
  var stNoteModalItem = null;
  var toastedPrayerKey = '';
  var serverTimeOffsetMs = 0;
  var serverDateKey = '';
  var serverNowMins = -1;
  var syncSchedule = null;
  var lastSyncScheduleSig = '';
  var calViewMode = 'timeline';
  var calMapTravelMode = 'auto';
  var calMapData = null;
  var calMapReqSeq = 0;
  var calMapLoadedKey = '';
  var calMapStopsList = [];
  var calMapUnlocList = [];
  var calRefreshErrTimer = null;

  var stDateKey = '';
  var stIsToday = true;

  var initialUiVersion = 'v78';
  var pendingReloadVer = '';
  var redirectingToUnlock = false;
  var runningAgentsList = [];
  var lastSnapCmdId = '';
  var lastClockMinute = '';
  var lastPrayerTableSig = '';
  var pendingDismiss = {};
  var pendingRestore = {};
  var clearedAtMs = 0;
  var healthReqSeq = 0;
  var stReqSeq = 0;
  var calScrollReflowTimer = null;
  var calScrollReleaseTimer = null;
  var refreshCooldownTimer = null;
  var clearConfirmTimer = null;
  var clearConfirmActive = false;
  var clearConfirmArmedAtMs = 0;
  var PENDING_DISMISS_MS = 10000;
  var livePollTimer = null;
  var liveFastUntilMs = 0;
  var liveFailCount = 0;
  var LIVE_FAST_MS = 1000;
  var LIVE_IDLE_MS = 5000;
  var LIVE_FAST_WINDOW_MS = 60000;
  var lastBootDateKey = '';

  function byId(id) {
    return document.getElementById(id);
  }

  function setHtml(el, html) {
    if (!el) return;
    var next = String(html);
    if (el._lastHtml === next) return;
    el._lastHtml = next;
    el.innerHTML = next;
  }

  function setClass(el, cls) {
    if (!el) return;
    var next = String(cls);
    if (el.className === next) return;
    el.className = next;
  }

  function boostLivePolling() {
    liveFastUntilMs = (new Date().getTime()) + LIVE_FAST_WINDOW_MS;
    if (livePollTimer) {
      clearTimeout(livePollTimer);
      livePollTimer = null;
    }
    scheduleNextLivePoll(LIVE_FAST_MS);
  }

  function scheduleNextLivePoll(overrideMs) {
    if (livePollTimer) {
      clearTimeout(livePollTimer);
      livePollTimer = null;
    }
    var nowMs = new Date().getTime();
    var delay = overrideMs !== undefined
      ? overrideMs
      : (nowMs < liveFastUntilMs ? LIVE_FAST_MS : LIVE_IDLE_MS);
    livePollTimer = setTimeout(function () {
      livePollTimer = null;
      loadLive();
    }, delay);
  }

  function isCardPendingDismiss(it, nowMs) {
    if (clearedAtMs && (nowMs - clearedAtMs) < PENDING_DISMISS_MS) return true;
    var id = String((it && it.id) || '');
    var tag = String((it && it.tag) || '');
    if (id && pendingDismiss[id] && (nowMs - pendingDismiss[id]) < PENDING_DISMISS_MS) return true;
    if (tag && pendingDismiss[tag] && (nowMs - pendingDismiss[tag]) < PENDING_DISMISS_MS) return true;
    return false;
  }

  function prunePendingDismiss(nowMs) {
    var keys = [];
    var k;
    for (k in pendingDismiss) {
      if (pendingDismiss.hasOwnProperty(k)) keys.push(k);
    }
    var i;
    for (i = 0; i < keys.length; i++) {
      if ((nowMs - pendingDismiss[keys[i]]) >= PENDING_DISMISS_MS) {
        delete pendingDismiss[keys[i]];
      }
    }
    var rKeys = [];
    for (k in pendingRestore) {
      if (pendingRestore.hasOwnProperty(k)) rKeys.push(k);
    }
    for (i = 0; i < rKeys.length; i++) {
      if ((nowMs - pendingRestore[rKeys[i]]) >= PENDING_DISMISS_MS) {
        delete pendingRestore[rKeys[i]];
      }
    }
  }

  function isCardPendingRestore(it, nowMs) {
    var id = String((it && it.id) || '');
    var tag = String((it && it.tag) || '');
    if (id && pendingRestore[id] && (nowMs - pendingRestore[id]) < PENDING_DISMISS_MS) return true;
    if (tag && pendingRestore[tag] && (nowMs - pendingRestore[tag]) < PENDING_DISMISS_MS) return true;
    return false;
  }

  function pad2(n) {
    return n < 10 ? '0' + n : '' + n;
  }

  function cleanEinkText(str) {
    return String(str || '')
      .replace(/[\uD83C-\uDBFF][\uDC00-\uDFFF]/g, '')
      .replace(/[\u2600-\u27BF\uFE0E\uFE0F\u200D\u20E3\u200B-\u200F\u202A-\u202E\u2066-\u2069\u061C\uFEFF]/g, '')
      .replace(/\s+([,.:;!?])/g, '$1')
      .replace(/\s+/g, ' ')
      .replace(/^\s+|\s+$/g, '');
  }

  function escapeAttr(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function escapeHtml(str, preserveNewlines) {
    if (str === null || str === undefined) return '';
    var raw = String(str);
    var cleaned;
    if (preserveNewlines) {
      var lines = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
      var outLines = [];
      var li;
      for (li = 0; li < lines.length; li++) {
        outLines.push(cleanEinkText(lines[li]));
      }
      cleaned = outLines.join('\n');
    } else {
      cleaned = cleanEinkText(raw);
    }
    return cleaned
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getServerNow() {
    return new Date((new Date().getTime()) + serverTimeOffsetMs);
  }

  function getTodayKey() {
    if (serverDateKey && /^\d{4}-\d{2}-\d{2}$/.test(serverDateKey)) {
      return serverDateKey;
    }
    var d = getServerNow();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function shiftDateKey(key, deltaDays) {
    var base = key || getTodayKey();
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(base));
    var d;
    if (m) {
      d = new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10) + deltaDays);
    } else {
      d = new Date();
      d.setDate(d.getDate() + deltaDays);
    }
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function parseHHMMToMins(str) {
    if (!str || str === '--') return -1;
    var parts = String(str).split(':');
    if (parts.length !== 2) return -1;
    var h = parseInt(parts[0], 10);
    var m = parseInt(parts[1], 10);
    if (isNaN(h) || isNaN(m)) return -1;
    return h * 60 + m;
  }

  function formatDurationShort(totalMins) {
    var m = Math.max(0, Math.round(totalMins || 0));
    var h = Math.floor(m / 60);
    var r = m % 60;
    if (h > 0 && r > 0) return h + 'h ' + r + 'm';
    if (h > 0) return h + 'h 00m';
    return r + 'm';
  }

  function formatDurationCompact(totalMins) {
    var m = Math.max(0, Math.round(totalMins || 0));
    var h = Math.floor(m / 60);
    var r = m % 60;
    if (h > 0 && r > 0) return h + 'h ' + r + 'm';
    if (h > 0) return h + 'h';
    return r + 'm';
  }

  function formatDurationUpper(totalSecs) {
    var s = Math.max(0, Math.floor(totalSecs || 0));
    var m = Math.floor(s / 60);
    var h = Math.floor(m / 60);
    var rem = m % 60;
    if (h > 0) return h + 'H ' + rem + 'M';
    return m + 'M';
  }

  function formatMinsUpper(totalMins) {
    var m = Math.max(0, Math.round(totalMins || 0));
    var h = Math.floor(m / 60);
    var rem = m % 60;
    if (h > 0) return h + 'H ' + rem + 'M';
    return m + 'M';
  }

  function shortConditionWord(label, icon) {
    var low = String(label || '').toLowerCase();
    if (low.indexOf('clear') !== -1) return 'Clear';
    if (low.indexOf('partly') !== -1) return 'Partly';
    if (low.indexOf('overcast') !== -1 || low.indexOf('cloud') !== -1) return 'Cloudy';
    if (low.indexOf('rain') !== -1) return 'Rain';
    if (low.indexOf('snow') !== -1) return 'Snow';
    if (low.indexOf('fog') !== -1) return 'Fog';
    if (low.indexOf('thunder') !== -1 || low.indexOf('storm') !== -1) return 'Storm';
    if (icon === 'sun' || icon === 'moon') return 'Clear';
    if (icon === 'partly') return 'Partly';
    if (icon === 'rain') return 'Rain';
    if (icon === 'snow') return 'Snow';
    if (icon === 'fog') return 'Fog';
    if (icon === 'storm') return 'Storm';
    return 'Cloudy';
  }

  function weatherSvg(kind, size) {
    var s = size || 32;
    var open = '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="#000000" stroke-width="2.4" stroke-linecap="square" aria-hidden="true">';
    if (kind === 'sun') {
      return open + '<circle cx="12" cy="12" r="4"></circle><path d="M12 2v3M12 19v3M4.93 4.93l2.12 2.12M16.95 16.95l2.12 2.12M2 12h3M19 12h3M4.93 19.07l2.12-2.12M16.95 7.05l2.12-2.12"></path></svg>';
    }
    if (kind === 'moon') {
      return open + '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>';
    }
    if (kind === 'partly') {
      return open + '<circle cx="9" cy="9" r="3"></circle><path d="M9 3v2M3 9h2M17 12h-1.2A5 5 0 0 0 7 15a4 4 0 0 0 .5 7H17a4 4 0 0 0 0-8z"></path></svg>';
    }
    if (kind === 'rain') {
      return open + '<path d="M18 10h-1.26A6 6 0 1 0 9 16h9a3.5 3.5 0 0 0 0-7z"></path><line x1="8" y1="19" x2="7" y2="22"></line><line x1="12" y1="19" x2="11" y2="22"></line><line x1="16" y1="19" x2="15" y2="22"></line></svg>';
    }
    if (kind === 'snow') {
      return open + '<path d="M18 10h-1.26A6 6 0 1 0 9 16h9a3.5 3.5 0 0 0 0-7z"></path><circle cx="8" cy="20" r="1" fill="#000000"></circle><circle cx="12" cy="20" r="1" fill="#000000"></circle><circle cx="16" cy="20" r="1" fill="#000000"></circle></svg>';
    }
    if (kind === 'fog') {
      return open + '<line x1="3" y1="8" x2="21" y2="8"></line><line x1="3" y1="12" x2="21" y2="12"></line><line x1="5" y1="16" x2="19" y2="16"></line></svg>';
    }
    if (kind === 'storm') {
      return open + '<path d="M18 10h-1.26A6 6 0 1 0 9 16h9a3.5 3.5 0 0 0 0-7z"></path><polyline points="13 15 10 19 13 19 11 22"></polyline></svg>';
    }
    return open + '<path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z"></path></svg>';
  }

  function formatRelativeAge(createdAtMs, fallbackTime) {
    var ts = Number(createdAtMs || 0);
    if (ts > 0) {
      var diffSec = Math.max(0, Math.floor((getServerNow().getTime() - ts) / 1000));
      if (diffSec < 60) return 'now';
      var diffMin = Math.floor(diffSec / 60);
      if (diffMin < 60) return diffMin + 'm ago';
      var diffHr = Math.floor(diffMin / 60);
      if (diffHr < 24) return diffHr + 'h ago';
      return Math.floor(diffHr / 24) + 'd ago';
    }
    return fallbackTime || '--:--';
  }

  function pulseLed(which, urgent) {
    var isTx = which === 'tx';
    var el = byId(isTx ? 'led-tx' : 'led-rx');
    if (!el) return;
    var now = new Date().getTime();
    var lastMs = isTx ? lastTxPulseMs : lastRxPulseMs;
    if (!urgent && lastMs && (now - lastMs) < LED_IDLE_DEBOUNCE_MS) {
      return;
    }
    if (isTx) {
      lastTxPulseMs = now;
      if (txLedTimer) clearTimeout(txLedTimer);
    } else {
      lastRxPulseMs = now;
      if (rxLedTimer) clearTimeout(rxLedTimer);
    }
    var baseCls = isTx ? 'io-arrow io-arrow-up' : 'io-arrow';
    setClass(el, baseCls + ' io-led-on');
    var timer = setTimeout(function () {
      setClass(el, baseCls);
    }, LED_PULSE_MS);
    if (isTx) {
      txLedTimer = timer;
    } else {
      rxLedTimer = timer;
    }
  }

  function apiPost(url, bodyObj, cb) {
    var xhr = new XMLHttpRequest();
    var done = false;
    var safetyTimer = null;
    function finish(err, data) {
      if (done) return;
      done = true;
      if (safetyTimer) {
        clearTimeout(safetyTimer);
        safetyTimer = null;
      }
      cb(err, data);
    }
    xhr.open('POST', url, true);
    xhr.timeout = 15000;
    xhr.setRequestHeader('Content-Type', 'application/json');
    safetyTimer = setTimeout(function () {
      try { xhr.abort(); } catch (e) {}
      finish(new Error('Timeout'), null);
    }, 17000);
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4) return;
      if (xhr.status === 401) {
        if (!redirectingToUnlock) {
          redirectingToUnlock = true;
          window.location.replace('/unlock');
        }
        finish(new Error('HTTP 401'), null);
        return;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        pulseLed('rx', true);
        try {
          finish(null, JSON.parse(xhr.responseText));
        } catch (e) {
          finish(e, null);
        }
      } else {
        finish(new Error('HTTP ' + xhr.status), null);
      }
    };
    xhr.onerror = function () { finish(new Error('Network error'), null); };
    xhr.ontimeout = function () { finish(new Error('Timeout'), null); };
    pulseLed('tx', true);
    xhr.send(JSON.stringify(bodyObj || {}));
  }

  function apiGet(url, cb) {
    var isLivePoll = String(url || '').indexOf('/api/live') === 0;
    var sep = url.indexOf('?') !== -1 ? '&' : '?';
    var fullUrl = url + sep + '_t=' + (new Date().getTime());
    var xhr = new XMLHttpRequest();
    var done = false;
    var safetyTimer = null;
    function finish(err, data) {
      if (done) return;
      done = true;
      if (safetyTimer) {
        clearTimeout(safetyTimer);
        safetyTimer = null;
      }
      cb(err, data);
    }
    xhr.open('GET', fullUrl, true);
    xhr.timeout = 10000;
    safetyTimer = setTimeout(function () {
      try {
        xhr.abort();
      } catch (e) {}
      finish(new Error('Timeout'), null);
    }, 12000);
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4) return;
      if (xhr.status === 401) {
        if (!redirectingToUnlock) {
          redirectingToUnlock = true;
          window.location.replace('/unlock');
        }
        finish(new Error('HTTP 401'), null);
        return;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        pulseLed('rx', !isLivePoll);
        try {
          finish(null, JSON.parse(xhr.responseText));
        } catch (err) {
          finish(err, null);
        }
      } else {
        finish(new Error('HTTP ' + xhr.status), null);
      }
    };
    xhr.onerror = function () {
      finish(new Error('Network error'), null);
    };
    xhr.ontimeout = function () {
      finish(new Error('Timeout'), null);
    };
    pulseLed('tx', !isLivePoll);
    xhr.send(null);
  }

  function resetClearConfirm() {
    clearConfirmActive = false;
    clearConfirmArmedAtMs = 0;
    if (clearConfirmTimer) {
      clearTimeout(clearConfirmTimer);
      clearConfirmTimer = null;
    }
    var cb = byId('btn-brief-clear');
    if (cb) cb.innerHTML = 'Clear';
  }

  function switchTab(name) {
    resetClearConfirm();
    activeTab = name;
    var tabs = ['agent', 'calendar', 'prayer', 'screentime'];
    var i;
    for (i = 0; i < tabs.length; i++) {
      var t = tabs[i];
      var btn = byId('tab-' + t);
      var scr = byId('screen-' + t);
      if (btn) {
        btn.className = (t === name ? 'nav-btn active' : 'nav-btn') + (t === 'screentime' ? ' nav-btn-last' : '');
      }
      if (scr) {
        scr.className = (t === name) ? 'subview' : 'subview hidden';
      }
    }
    loadActivity();
    if (name === 'calendar') {
      syncCalendarShellHeight();
      updateTimelineNow();
      if (liveDaySummary) {
        renderLeftDaySummary(liveDaySummary);
      }
      if (calendarData) {
        autoScrollCalendar(calendarData, false);
      }
    } else {
      if (liveDaySummary) {
        renderLeftDaySummary(liveDaySummary);
      }
      if (name === 'screentime') {
        loadScreenTime();
      }
    }
  }

  function updateClock() {
    var now = getServerNow();
    var hh = pad2(now.getHours());
    var mm = pad2(now.getMinutes());
    var minuteKey = getTodayKey() + ' ' + hh + ':' + mm;
    if (minuteKey !== lastClockMinute) {
      lastClockMinute = minuteKey;
      setHtml(byId('clock-main'), hh + ':' + mm);
      setHtml(
        byId('date-gregorian'),
        DAYS_FULL[now.getDay()] + ', ' + MONTHS_SHORT[now.getMonth()] + ' ' + now.getDate() + ', ' + now.getFullYear()
      );
      updateNextPrayer(now);
      if (activeTab === 'calendar') {
        updateTimelineNow();
      }
    }
    var todayNow = getTodayKey();
    if (lastBootDateKey && todayNow !== lastBootDateKey) {
      var prevToday = lastBootDateKey;
      lastBootDateKey = todayNow;
      if (calIsToday || calDateKey === prevToday) {
        calDateKey = todayNow;
        calAutoScrolledDate = '';
        loadCalendar();
      }
      if (stIsToday || stDateKey === prevToday) {
        stDateKey = todayNow;
        loadScreenTime();
      }
      loadPrayers();
    }
  }

  function findNextPrayerInfo(now) {
    if (!prayerData || !prayerData.prayers) return null;
    var nowMins = now.getHours() * 60 + now.getMinutes();
    var oblig = [];
    var i;
    for (i = 0; i < prayerData.prayers.length; i++) {
      if (prayerData.prayers[i] && prayerData.prayers[i].obligatory) {
        oblig.push(prayerData.prayers[i]);
      }
    }
    if (oblig.length === 0) return null;

    for (i = 0; i < oblig.length; i++) {
      var m = parseHHMMToMins(oblig[i].athan);
      if (m > nowMins) {
        return { prayer: oblig[i], minsUntil: m - nowMins };
      }
    }
    var firstM = parseHHMMToMins(oblig[0].athan);
    return {
      prayer: oblig[0],
      minsUntil: firstM >= 0 ? (24 * 60 - nowMins + firstM) : 0
    };
  }

  function findCurrentPrayerInfo(now) {
    if (!prayerData || !prayerData.prayers) return null;
    var nowMins = now.getHours() * 60 + now.getMinutes();
    var oblig = [];
    var sunrise = null;
    var i;
    for (i = 0; i < prayerData.prayers.length; i++) {
      var item = prayerData.prayers[i];
      if (!item) continue;
      if (item.obligatory) {
        oblig.push(item);
      } else if (/sunrise|shuruq/i.test(String(item.name || ''))) {
        sunrise = item;
      }
    }
    if (oblig.length === 0) return null;

    var fajr = oblig[0];
    var dhuhr = oblig.length > 1 ? oblig[1] : null;
    var fajrM = parseHHMMToMins(fajr.athan);
    var sunriseM = sunrise ? parseHHMMToMins(sunrise.athan) : -1;
    var dhuhrM = dhuhr ? parseHHMMToMins(dhuhr.athan) : -1;

    // Between Sunrise and Dhuhr: Fajr window has ended, show NEXT PRAYER (Dhuhr)
    if (sunriseM >= 0 && dhuhrM > sunriseM && nowMins >= sunriseM && nowMins < dhuhrM) {
      return {
        isCurrent: false,
        prayer: dhuhr,
        minsLeft: dhuhrM - nowMins,
        subText: 'Fajr ended at Sunrise (' + (sunrise.athan || '--:--') + ')'
      };
    }

    // Active Fajr window (Fajr -> Sunrise)
    if (fajrM >= 0 && sunriseM > fajrM && nowMins >= fajrM && nowMins < sunriseM) {
      return {
        isCurrent: true,
        prayer: fajr,
        minsLeft: sunriseM - nowMins,
        subText: 'Sunrise ' + (sunrise.athan || '--:--') + (dhuhr ? (' \u00B7 Dhuhr ' + (dhuhr.athan || '--:--')) : '')
      };
    }

    // Find the most recent obligatory prayer whose Athan has started
    var currentIdx = -1;
    for (i = 0; i < oblig.length; i++) {
      var m = parseHHMMToMins(oblig[i].athan);
      if (m >= 0 && m <= nowMins) {
        currentIdx = i;
      }
    }

    var cur;
    var nextP;
    var minsLeft;
    if (currentIdx === -1) {
      // After midnight, before Fajr -> still in Isha window
      cur = oblig[oblig.length - 1];
      nextP = oblig[0];
      minsLeft = fajrM >= 0 ? (fajrM - nowMins) : 0;
    } else if (currentIdx === oblig.length - 1) {
      // After Isha Athan, before midnight -> Isha window until tomorrow's Fajr
      cur = oblig[currentIdx];
      nextP = oblig[0];
      minsLeft = fajrM >= 0 ? (24 * 60 - nowMins + fajrM) : 0;
    } else {
      cur = oblig[currentIdx];
      nextP = oblig[currentIdx + 1];
      var nextM = parseHHMMToMins(nextP.athan);
      minsLeft = nextM >= 0 ? (nextM - nowMins) : 0;
    }

    return {
      isCurrent: true,
      prayer: cur,
      minsLeft: minsLeft < 0 ? 0 : minsLeft,
      subText: 'Next: ' + nextP.name + ' ' + (nextP.athan || '--:--')
    };
  }

  function formatCountdownBrief(mins) {
    var m = Math.max(0, Math.round(mins || 0));
    var hrs = Math.floor(m / 60);
    var rem = m % 60;
    return hrs > 0 ? (hrs + 'h ' + rem + 'm') : (rem + 'm');
  }

  function updateNextPrayer(now) {
    var dt = now || getServerNow();
    var nextInfo = findNextPrayerInfo(dt);
    var curInfo = findCurrentPrayerInfo(dt);
    if (!nextInfo || !curInfo) return;

    var isFriday = dt.getDay() === 5;
    var cardPrayer = curInfo.prayer;
    var cardName = (isFriday && String(cardPrayer.name || '').toLowerCase() === 'dhuhr') ? 'Jumu\u2019ah' : cardPrayer.name;
    var labelEl = byId('left-prayer-label');
    var cdEl = byId('left-prayer-countdown');
    var nameEl = byId('left-prayer-name');
    var athanEl = byId('left-prayer-athan');
    var iqamahEl = byId('left-prayer-iqamah');
    var subEl = byId('left-prayer-sub');
    var cardEl = byId('left-prayer-card');

    var p = nextInfo.prayer;
    var mins = nextInfo.minsUntil;
    var reminderMins = (prayerData && typeof prayerData.reminderMinutes === 'number') ? prayerData.reminderMinutes : 15;
    var key = (prayerData && prayerData.dateKey ? prayerData.dateKey : '') + '|' + p.name;
    var isAlertWindow = (mins >= 0 && mins <= reminderMins && dismissedPrayerKey !== key);

    setClass(cardEl, isAlertWindow ? 'next-prayer-card prayer-card-alert' : 'next-prayer-card');
    setHtml(labelEl, curInfo.isCurrent ? 'CURRENT PRAYER' : 'NEXT PRAYER');
    setHtml(
      cdEl,
      curInfo.isCurrent
        ? (formatCountdownBrief(curInfo.minsLeft) + ' left')
        : ('in ' + formatCountdownBrief(curInfo.minsLeft))
    );
    var statusSuffix = '';
    if (prayerData && (prayerData.source === 'CACHED' || prayerData.source === 'OFFLINE' || prayerData.stale)) {
      statusSuffix = ' \u00B7 ' + (prayerData.source === 'OFFLINE' ? 'OFFLINE' : 'CACHED');
    }
    setHtml(nameEl, escapeHtml(cardName));
    setHtml(athanEl, escapeHtml(cardPrayer.athan || '--:--'));
    setHtml(iqamahEl, escapeHtml(cardPrayer.iqamah || '--'));
    setHtml(subEl, escapeHtml((curInfo.subText || '') + statusSuffix));

    var banner = byId('prayer-reminder');
    var bannerText = byId('prayer-reminder-text');
    var nextDisplayName = (isFriday && String(p.name || '').toLowerCase() === 'dhuhr') ? 'Jumu\u2019ah' : p.name;
    if (banner && bannerText) {
      if (isAlertWindow) {
        setHtml(
          bannerText,
          'Upcoming Prayer: ' + escapeHtml(nextDisplayName) + ' Athan in ' + mins + (mins === 1 ? ' minute (' : ' minutes (') + escapeHtml(p.athan) + ')'
        );
        setClass(banner, 'prayer-alert');
      } else {
        setClass(banner, 'prayer-alert hidden');
      }
    }

    // Surface 15-min prayer reminder globally on Action Board (and other tabs) via toast once per prayer
    if (isAlertWindow && toastedPrayerKey !== key && activeTab !== 'prayer') {
      toastedPrayerKey = key;
      showNotifPing({
        kind: 'muse',
        source: 'PRAYER REMINDER',
        headline: nextDisplayName + ' Athan in ' + mins + (mins === 1 ? ' min' : ' mins'),
        body: 'Athan at ' + (p.athan || '--:--') + ((p.iqamah && p.iqamah !== '--') ? (' \u00B7 Iqamah ' + p.iqamah) : ''),
        time: p.athan || '--:--',
        id: '',
        tag: ''
      });
    }

    renderPrayerTable(curInfo.isCurrent ? cardPrayer.name : '', p.name, isFriday);
  }

  function formatJumuahLine(arr) {
    if (!arr || !arr.length) {
      return 'Friday Jumu\u2019ah: 12:30 (1st) \u00B7 13:20 (2nd)';
    }
    var times = [];
    var i;
    for (i = 0; i < arr.length && i < 2; i++) {
      var s = String(arr[i] || '');
      if (s.toLowerCase().indexOf('south woodford') !== -1 || s.toLowerCase().indexOf('swic') !== -1) {
        s = s.replace(/south woodford islamic centre|swic/gi, '');
      }
      var pick = '';
      var prayerMatch = /(\d{1,2}:\d{2})\s*[-\u2013]?\s*jumu'?ah\s+prayer/i.exec(s);
      if (prayerMatch && prayerMatch[1]) {
        pick = prayerMatch[1];
      } else {
        var matchAll = s.match(/\d{1,2}:\d{2}/g);
        var bestMins = -1;
        var j;
        if (matchAll) {
          for (j = 0; j < matchAll.length; j++) {
            var m = parseHHMMToMins(matchAll[j]);
            if (m > bestMins) {
              bestMins = m;
              pick = matchAll[j];
            }
          }
        }
      }
      if (pick) {
        times.push(pick + (i === 0 ? ' (1st)' : ' (2nd)'));
      }
    }
    if (times.length === 0) {
      return 'Friday Jumu\u2019ah: 12:30 (1st) \u00B7 13:20 (2nd)';
    }
    return 'Friday Jumu\u2019ah: ' + times.join(' \u00B7 ');
  }

  function renderPrayerTable(currentName, nextName, isFriday) {
    var body = byId('prayer-table-body');
    if (!body || !prayerData || !prayerData.prayers) return;
    var html = '';
    var i;
    for (i = 0; i < prayerData.prayers.length; i++) {
      var row = prayerData.prayers[i];
      var isCur = row.obligatory && currentName && row.name === currentName;
      var isNext = row.obligatory && !isCur && nextName && row.name === nextName;
      var cls = isCur ? ' class="pt-current"' : (isNext ? ' class="pt-next"' : '');
      var dispName = (isFriday && String(row.name || '').toLowerCase() === 'dhuhr') ? 'Jumu\u2019ah' : row.name;
      var tag = isCur ? ' (Now)' : (isNext ? ' (Next)' : '');
      var iq = (row.iqamah && row.iqamah !== '--') ? escapeHtml(row.iqamah) : '\u2014';
      html += '<tr' + cls + '>' +
        '<td>' + escapeHtml(dispName) + tag + '</td>' +
        '<td class="pt-time">' + escapeHtml(row.athan || '\u2014') + '</td>' +
        '<td class="pt-time">' + iq + '</td>' +
      '</tr>';
    }
    if (html !== lastPrayerTableSig) {
      lastPrayerTableSig = html;
      body.innerHTML = html;
    }
  }

  function renderPrayers(data) {
    prayerData = data;
    var hijriEl = byId('date-hijri');
    if (hijriEl && data.hijri) {
      var h = String(data.hijri);
      if (h.indexOf('AH') === -1) h += ' AH';
      setHtml(hijriEl, escapeHtml(h));
    }
    var jEl = byId('prayer-jumuah-times');
    if (jEl) {
      setHtml(jEl, escapeHtml(formatJumuahLine(data.jumuah)));
    }
    updateNextPrayer(getServerNow());
    if (calendarData) {
      renderCalendar(calendarData, true);
    }
  }

  function miniWeatherSvgInner(kind) {
    if (kind === 'sun') {
      return '<circle cx="12" cy="12" r="4"></circle><path d="M12 2v3M12 19v3M4.93 4.93l2.12 2.12M16.95 16.95l2.12 2.12M2 12h3M19 12h3M4.93 19.07l2.12-2.12M16.95 7.05l2.12-2.12"></path>';
    }
    if (kind === 'moon') {
      return '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>';
    }
    if (kind === 'partly') {
      return '<circle cx="9" cy="9" r="3"></circle><path d="M9 3v2M3 9h2M17 12h-1.2A5 5 0 0 0 7 15a4 4 0 0 0 .5 7H17a4 4 0 0 0 0-8z"></path>';
    }
    if (kind === 'rain') {
      return '<path d="M18 10h-1.26A6 6 0 1 0 9 16h9a3.5 3.5 0 0 0 0-7z"></path><line x1="8" y1="19" x2="7" y2="22"></line><line x1="12" y1="19" x2="11" y2="22"></line><line x1="16" y1="19" x2="15" y2="22"></line>';
    }
    if (kind === 'snow') {
      return '<path d="M18 10h-1.26A6 6 0 1 0 9 16h9a3.5 3.5 0 0 0 0-7z"></path><circle cx="8" cy="20" r="1" fill="#000000"></circle><circle cx="12" cy="20" r="1" fill="#000000"></circle><circle cx="16" cy="20" r="1" fill="#000000"></circle>';
    }
    if (kind === 'fog') {
      return '<line x1="3" y1="8" x2="21" y2="8"></line><line x1="3" y1="12" x2="21" y2="12"></line><line x1="5" y1="16" x2="19" y2="16"></line>';
    }
    if (kind === 'storm') {
      return '<path d="M18 10h-1.26A6 6 0 1 0 9 16h9a3.5 3.5 0 0 0 0-7z"></path><polyline points="13 15 10 19 13 19 11 22"></polyline>';
    }
    return '<path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z"></path>';
  }

  function buildWeather24hGraphHtml(data) {
    var slots = (data && data.hourly) ? data.hourly.slice(0, 24) : [];
    if (slots.length === 0) {
      return '<div class="wx-graph-card"><div class="st-empty-note">Weather forecast unavailable.</div></div>';
    }
    var W = 924;
    var H = 232;
    var leftPad = 42;
    var rightPad = 24;
    var plotTop = 62;
    var plotBot = 178;
    var plotW = W - leftPad - rightPad;
    var plotH = plotBot - plotTop;

    var minT = Number(slots[0].temp || 0);
    var maxT = minT;
    var maxRain = 0;
    var i;
    for (i = 0; i < slots.length; i++) {
      var tVal = Number(slots[i].temp || 0);
      var rVal = Number(slots[i].rain || 0);
      if (tVal < minT) minT = tVal;
      if (tVal > maxT) maxT = tVal;
      if (rVal > maxRain) maxRain = rVal;
    }
    if (maxT - minT < 4) {
      var midT = (maxT + minT) / 2;
      minT = Math.floor(midT - 2);
      maxT = Math.ceil(midT + 2);
    } else {
      minT = Math.floor(minT - 1);
      maxT = Math.ceil(maxT + 1);
    }
    var spanT = Math.max(1, maxT - minT);

    var n = slots.length;
    var stepX = n > 1 ? (plotW / (n - 1)) : plotW;
    var barW = Math.max(10, Math.min(24, Math.floor(stepX * 0.62)));

    var parts = [];
    parts.push('<div class="wx-graph-card">');
    parts.push('<svg class="wx-graph-svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" aria-label="24 hour temperature and rain forecast">');

    // Legend top-right
    parts.push('<line x1="650" y1="16" x2="676" y2="16" stroke="#000000" stroke-width="3"></line>');
    parts.push('<text x="684" y="21" font-size="14" font-weight="700" fill="#000000">TEMP (\u00B0C)</text>');
    parts.push('<rect x="780" y="9" width="16" height="12" fill="#E0E0E0" stroke="#000000" stroke-width="1.5"></rect>');
    parts.push('<text x="802" y="21" font-size="14" font-weight="700" fill="#000000">RAIN %</text>');

    // Guide lines + Y-axis labels
    var guides = [
      { y: plotTop, lbl: maxT + '\u00B0' },
      { y: Math.round((plotTop + plotBot) / 2), lbl: Math.round((maxT + minT) / 2) + '\u00B0' },
      { y: plotBot, lbl: minT + '\u00B0' }
    ];
    for (i = 0; i < guides.length; i++) {
      parts.push('<line x1="' + leftPad + '" y1="' + guides[i].y + '" x2="' + (W - rightPad) + '" y2="' + guides[i].y + '" stroke="#000000" stroke-width="1" stroke-dasharray="4 4"></line>');
      parts.push('<text x="' + (leftPad - 8) + '" y="' + (guides[i].y + 5) + '" text-anchor="end" font-family="Courier New, monospace" font-size="14" font-weight="700" fill="#000000">' + guides[i].lbl + '</text>');
    }
    if (maxRain >= 20) {
      parts.push('<text x="468" y="21" font-family="Courier New, monospace" font-size="14" font-weight="700" fill="#000000">PEAK RAIN ' + Math.round(maxRain) + '%</text>');
    }

    // Rain probability bars behind temperature line
    for (i = 0; i < n; i++) {
      var rp = Math.max(0, Math.min(100, Number(slots[i].rain || 0)));
      if (rp < 15) continue;
      var cx = leftPad + i * stepX;
      var bh = Math.max(6, Math.round((rp / 100) * (plotH * 0.58)));
      var bx = Math.round(cx - barW / 2);
      var by = plotBot - bh;
      parts.push('<rect x="' + bx + '" y="' + by + '" width="' + barW + '" height="' + bh + '" fill="#E0E0E0"></rect>');
      parts.push('<line x1="' + bx + '" y1="' + by + '" x2="' + (bx + barW) + '" y2="' + by + '" stroke="#000000" stroke-width="2"></line>');
    }

    // Temperature polyline
    var pts = [];
    for (i = 0; i < n; i++) {
      var px = Math.round(leftPad + i * stepX);
      var py = Math.round(plotBot - ((Number(slots[i].temp || 0) - minT) / spanT) * plotH);
      pts.push(px + ',' + py);
    }
    parts.push('<polyline fill="none" stroke="#000000" stroke-width="3" points="' + pts.join(' ') + '"></polyline>');

    // Sampled icons, temp labels, dots, and X-axis time ticks every 3rd hour (plus last point if spaced)
    for (i = 0; i < n; i++) {
      var showTick = (i % 3 === 0) || (i === n - 1 && n > 3 && (n - 1) % 3 >= 2);
      if (!showTick) continue;
      var tx = Math.round(leftPad + i * stepX);
      var ty = Math.round(plotBot - ((Number(slots[i].temp || 0) - minT) / spanT) * plotH);
      var sIcon = slots[i].icon || 'cloud';
      if (slots[i].isDay === false && sIcon === 'sun') sIcon = 'moon';

      parts.push('<circle cx="' + tx + '" cy="' + ty + '" r="4.5" fill="#000000"></circle>');
      parts.push('<g transform="translate(' + (tx - 11) + ',26) scale(0.88)" fill="none" stroke="#000000" stroke-width="2.2" stroke-linecap="square">' + miniWeatherSvgInner(sIcon) + '</g>');
      var lblY = ty - 11;
      if (lblY < plotTop + 2) lblY = ty + 20;
      parts.push('<text x="' + tx + '" y="' + lblY + '" text-anchor="middle" font-size="16" font-weight="800" fill="#000000">' + Math.round(Number(slots[i].temp || 0)) + '\u00B0</text>');
      parts.push('<text x="' + tx + '" y="202" text-anchor="middle" font-family="Courier New, monospace" font-size="15" font-weight="700" fill="#000000">' + escapeHtml(slots[i].time || '--') + '</text>');
      if (Number(slots[i].rain || 0) >= 20) {
        parts.push('<text x="' + tx + '" y="220" text-anchor="middle" font-family="Courier New, monospace" font-size="13" font-weight="700" fill="#000000">' + Math.round(Number(slots[i].rain || 0)) + '%</text>');
      }
    }

    parts.push('</svg></div>');
    return parts.join('');
  }

  function buildWeather5DayHtml(data) {
    var days = (data && data.daily) ? data.daily.slice(0, 5) : [];
    if (days.length === 0) {
      return '<div class="wx-graph-card"><div class="st-empty-note">5-day forecast unavailable.</div></div>';
    }
    var gMin = Number(days[0].low || 0);
    var gMax = Number(days[0].high || 0);
    var i;
    for (i = 0; i < days.length; i++) {
      if (Number(days[i].low || 0) < gMin) gMin = Number(days[i].low || 0);
      if (Number(days[i].high || 0) > gMax) gMax = Number(days[i].high || 0);
    }
    var span = Math.max(1, gMax - gMin);
    var html = '<div class="hourly-table">';
    for (i = 0; i < days.length; i++) {
      var d = days[i];
      var dLow = Number(d.low || 0);
      var dHigh = Number(d.high || 0);
      var leftPct = Math.max(0, Math.min(92, Math.round(((dLow - gMin) / span) * 100)));
      var widthPct = Math.max(10, Math.min(100 - leftPct, Math.round(((dHigh - dLow) / span) * 100)));
      var tileCls = (i === 0) ? 'wx-tile wx-tile-now' : 'wx-tile';
      html += '<div class="' + tileCls + '">' +
        '<div class="wx-tile-time">' + escapeHtml(d.dayLabel || d.dateKey || '') + '</div>' +
        '<div class="wx-tile-icon">' + weatherSvg(d.icon || 'cloud', 28) + '</div>' +
        '<div class="wx-tile-temp">' + Math.round(dHigh) + '&deg; / ' + Math.round(dLow) + '&deg;</div>' +
        '<div class="wx-5d-bar-track"><div class="wx-5d-bar-fill" style="left: ' + leftPct + '%; width: ' + widthPct + '%;"></div></div>' +
        '<div class="wx-tile-label">' + escapeHtml(shortConditionWord(d.label, d.icon || 'cloud')) + '</div>' +
        '<div class="wx-5d-rain">Rain ' + Math.round(Number(d.rainChance || 0)) + '%</div>' +
      '</div>';
    }
    html += '</div>';
    return html;
  }

  function updateWeatherModeButtons() {
    var b24 = byId('btn-wx-24h');
    var b5d = byId('btn-wx-5d');
    if (b24) b24.className = (weatherViewMode === '24h') ? 'mini-nav-btn mini-nav-today mini-nav-sm mini-nav-highlight' : 'mini-nav-btn mini-nav-today mini-nav-sm';
    if (b5d) b5d.className = (weatherViewMode === '5d') ? 'mini-nav-btn mini-nav-today mini-nav-sm mini-nav-highlight' : 'mini-nav-btn mini-nav-today mini-nav-sm';
  }

  function renderWeather(data) {
    if (!data) return;
    weatherData = data;
    var wxSig = weatherViewMode + '|' + (data.temp || '') + '|' + (data.icon || '') + '|' + (data.label || '') + '|' + (data.high || '') + '|' + (data.low || '') + '|' + (data.wind || '') + '|' + (data.humidity || '') + '|' + (data.sunset || '') + '|' + (data.hourly ? data.hourly.length : 0) + '|' + (data.daily ? data.daily.length : 0) + '|' + (data.hourly && data.hourly[0] ? data.hourly[0].time : '');
    if (wxSig === lastWeatherRenderSig) return;
    lastWeatherRenderSig = wxSig;
    updateWeatherModeButtons();

    var iconKind = data.icon || 'cloud';
    if (data.isDay === false && iconKind === 'sun') {
      iconKind = 'moon';
    }

    setHtml(byId('left-weather-icon'), weatherSvg(iconKind, 46));
    setHtml(byId('left-weather-headline'), escapeHtml(data.temp + '\u00B0C \u00B7 ' + shortConditionWord(data.label, iconKind)));
    setHtml(byId('left-weather-hl'), escapeHtml('High ' + data.high + '\u00B0 \u00B7 Low ' + data.low + '\u00B0'));
    setHtml(byId('wx-metrics-strip'), 'Wind: ' + escapeHtml(data.wind) + ' km/h &nbsp;&nbsp;&nbsp; Humidity: ' + escapeHtml(data.humidity) + '% &nbsp;&nbsp;&nbsp; Sunset: ' + escapeHtml(data.sunset || '--:--'));

    var rowEl = byId('weather-hourly-row');
    if (!rowEl) return;
    if (weatherViewMode === '5d' && data.daily && data.daily.length > 0) {
      setHtml(rowEl, buildWeather5DayHtml(data));
    } else {
      setHtml(rowEl, buildWeather24hGraphHtml(data));
    }
  }

  /* --- SCREEN 1: Unresponded Action Board + Focus Brief --- */

  function buildFeedCardHtml(item, isLast, idx) {
    var isAgent = item.kind === 'agent';
    var cardCls = (isAgent ? 'feed-card feed-card-agent' : 'feed-card feed-card-muse') + (isLast ? ' feed-card-last' : '');
    var badgeInfo = getSourceBadgeInfo(item, false);
    var badgeHtml = '<span class="source-badge ' + badgeInfo.cls + '">' +
      badgeInfo.svg +
      '<span>' + escapeHtml(badgeInfo.label) + '</span>' +
    '</span>';

    var headline = item.headline || item.message || '';
    var body = item.body || '';
    var dismissId = String(item.id || item.tag || '');
    var doneBtn = dismissId
      ? ('<button type="button" class="card-done-btn" data-dismiss-id="' + escapeAttr(dismissId) + '">Done</button>')
      : '';
    var timeTxt = formatRelativeAge(item.createdAtMs, item.time);

    return '<div class="' + cardCls + '" data-card-idx="' + idx + '">' +
      '<div class="feed-card-head">' +
        '<div class="fch-left">' + badgeHtml + '</div>' +
        '<div class="fch-right">' +
          '<span class="fch-time">' + escapeHtml(timeTxt) + '</span>' +
          doneBtn +
        '</div>' +
      '</div>' +
      '<div class="feed-headline">' + escapeHtml(headline) + '</div>' +
      (body ? '<div class="feed-body">' + escapeHtml(body) + '</div>' : '') +
    '</div>';
  }

  function classifyBoardItem(item) {
    if (!item) return 'other';
    if (item.kind === 'agent') return 'agent';
    var src = String(item.source || '').toUpperCase();
    var tag = String(item.tag || '').toLowerCase();
    if (/\bWHATSAPP\b|^WA\b/.test(src) || tag.indexOf('wa:') === 0) return 'wa';
    if (/\b(OUTLOOK|EMAIL|MAIL|GMAIL)\b/.test(src) || tag.indexOf('mail:') === 0) return 'mail';
    return 'other';
  }

  function buildCompactSectionHtml(kindLabel, svgHtml, items, maxRows, isLastSection, syncMetaText) {
    var total = items.length;
    var secCls = isLastSection ? 'ab-section ab-section-last' : 'ab-section';
    var syncHtml = syncMetaText ? ('<span class="ab-sec-sync">&middot; ' + escapeHtml(syncMetaText) + '</span>') : '';
    if (total === 0) {
      return '<div class="' + secCls + '">' +
        '<div class="ab-sec-head ab-sec-head-empty">' +
          '<div class="ab-sec-head-left">' + svgHtml + escapeHtml(kindLabel) + syncHtml + '</div>' +
          '<div class="ab-sec-head-right">All caught up</div>' +
        '</div>' +
      '</div>';
    }
    var countText = total === 1 ? '1 PENDING' : (total + ' PENDING');
    var shown = Math.min(total, maxRows);
    var html = '<div class="ab-sec-head">' +
        '<div class="ab-sec-head-left">' + svgHtml + escapeHtml(kindLabel) + syncHtml + '</div>' +
        '<div class="ab-sec-head-right">' + escapeHtml(countText) + '</div>' +
      '</div>';
    var i;
    for (i = 0; i < shown; i++) {
      var it = items[i];
      var dismissId = String(it.id || it.tag || '');
      var itemId = String(it.id || it.tag || ('idx_' + kindLabel + '_' + i));
      boardItemsById[itemId] = it;
      var headline = it.headline || it.message || '';
      var summary = it.body || '';
      var timeTxt = formatRelativeAge(it.createdAtMs, it.time);
      var rowCls = (i === shown - 1 && total <= maxRows) ? 'ab-row ab-row-last' : 'ab-row';
      var doneBtn = dismissId
        ? ('<button type="button" class="ab-row-done" data-dismiss-id="' + escapeAttr(dismissId) + '">Done</button>')
        : '';
      html += '<div class="' + rowCls + '" data-item-id="' + escapeAttr(itemId) + '">' +
        '<div class="ab-row-left">' +
          '<div class="ab-row-title">' + escapeHtml(headline) + '</div>' +
          (summary ? ('<div class="ab-row-summary">' + escapeHtml(summary) + '</div>') : '') +
        '</div>' +
        '<div class="ab-row-right">' +
          '<span class="ab-row-time">' + escapeHtml(timeTxt) + '</span>' +
          doneBtn +
        '</div>' +
      '</div>';
    }
    if (total > maxRows) {
      html += '<div class="ab-sec-more">+' + (total - maxRows) + ' more &mdash; clear top items to view</div>';
    }
    return html;
  }

  function formatHealthAge(sec) {
    if (sec === null || sec === undefined || isNaN(sec)) return 'Never';
    var n = Math.max(0, Math.round(Number(sec)));
    if (n < 60) return n + 's ago';
    if (n < 3600) return Math.floor(n / 60) + 'm ago';
    return Math.floor(n / 3600) + 'h ' + Math.floor((n % 3600) / 60) + 'm ago';
  }

  function restoreFilteredItem(id, alwaysKeep) {
    if (!id) return;
    var nowMs = new Date().getTime();
    clearedAtMs = 0;
    delete pendingDismiss[String(id)];
    pendingRestore[String(id)] = nowMs;
    var restoredItem = null;
    var nextFiltered = [];
    var i;
    for (i = 0; i < filteredItems.length; i++) {
      var it = filteredItems[i];
      if (!it) continue;
      if (String(it.id || '') === id || String(it.tag || '') === id) {
        restoredItem = it;
        if (it.id) {
          delete pendingDismiss[String(it.id)];
          pendingRestore[String(it.id)] = nowMs;
        }
        if (it.tag) {
          delete pendingDismiss[String(it.tag)];
          pendingRestore[String(it.tag)] = nowMs;
        }
        continue;
      }
      nextFiltered.push(it);
    }
    filteredItems = nextFiltered;
    if (restoredItem) {
      restoredItem.lowPriority = false;
      boardItems.unshift(restoredItem);
    }
    boostLivePolling();
    renderBoardPage();
    if (filteredItems.length > 0) {
      openFilteredModal();
    } else {
      closeAlertModal();
    }

    apiPost('/api/brief', {
      action: 'restore_filtered',
      id: id,
      alwaysKeep: Boolean(alwaysKeep)
    }, function (err, data) {
      if (!err && data) {
        renderBriefFeed(data);
        if (expandedAlertItem && expandedAlertItem.source === 'LOW PRIORITY') {
          if (filteredItems.length > 0) {
            openFilteredModal();
          } else {
            closeAlertModal();
          }
        }
      }
    });
  }

  function dismissFilteredItem(id) {
    if (!id) return;
    var nowMs = new Date().getTime();
    pendingDismiss[String(id)] = nowMs;
    var nextFiltered = [];
    var i;
    for (i = 0; i < filteredItems.length; i++) {
      var it = filteredItems[i];
      if (!it) continue;
      if (String(it.id || '') === id || String(it.tag || '') === id) {
        if (it.id) pendingDismiss[String(it.id)] = nowMs;
        if (it.tag) pendingDismiss[String(it.tag)] = nowMs;
        continue;
      }
      nextFiltered.push(it);
    }
    filteredItems = nextFiltered;
    boostLivePolling();
    renderBoardPage();
    if (filteredItems.length > 0) {
      openFilteredModal();
    } else {
      closeAlertModal();
    }

    apiPost('/api/brief', { action: 'dismiss', id: id }, function (err, data) {
      if (!err && data) {
        renderBriefFeed(data);
        if (expandedAlertItem && expandedAlertItem.source === 'LOW PRIORITY') {
          if (filteredItems.length > 0) {
            openFilteredModal();
          } else {
            closeAlertModal();
          }
        }
      }
    });
  }

  function clearAllFilteredItems() {
    if (!filteredItems || filteredItems.length === 0) return;
    var nowMs = new Date().getTime();
    var i;
    for (i = 0; i < filteredItems.length; i++) {
      var it = filteredItems[i];
      if (!it) continue;
      if (it.id) pendingDismiss[String(it.id)] = nowMs;
      if (it.tag) pendingDismiss[String(it.tag)] = nowMs;
    }
    filteredItems = [];
    boostLivePolling();
    renderBoardPage();
    closeAlertModal();

    apiPost('/api/brief', { action: 'clear_filtered' }, function (err, data) {
      if (!err && data) {
        renderBriefFeed(data);
      }
    });
  }

  function openFilteredModal() {
    if (!filteredItems || filteredItems.length === 0) return;
    var rowsHtml = '';
    var i;
    for (i = 0; i < filteredItems.length; i++) {
      var it = filteredItems[i];
      if (!it) continue;
      var cls = (i === filteredItems.length - 1) ? 'filtered-modal-row filtered-modal-row-last' : 'filtered-modal-row';
      var srcTag = classifyBoardItem(it) === 'wa' ? 'WhatsApp' : (classifyBoardItem(it) === 'mail' ? 'Outlook' : (it.source || 'Update'));
      var titleTxt = srcTag + ' \u00B7 ' + (it.headline || 'Update') + ' (' + formatRelativeAge(it.createdAtMs, it.time) + ')';
      var subTxt = it.body || it.rawDetail || it.message || '';
      var fid = String(it.id || it.tag || '');
      var btnsHtml = fid
        ? ('<button type="button" class="fm-btn fm-btn-restore" data-restore-id="' + escapeAttr(fid) + '" data-always-keep="1">Restore</button>' +
           '<button type="button" class="fm-btn fm-btn-dismiss" data-dismiss-filtered-id="' + escapeAttr(fid) + '">Dismiss</button>')
        : '';
      rowsHtml += '<div class="' + cls + '">' +
        '<div class="fm-row-table">' +
          '<div class="fm-row-left">' +
            '<div class="agents-modal-title">' + escapeHtml(titleTxt) + '</div>' +
            (subTxt ? ('<div class="agents-modal-focus">' + escapeHtml(subTxt) + '</div>') : '') +
          '</div>' +
          '<div class="fm-row-right">' + btnsHtml + '</div>' +
        '</div>' +
      '</div>';
    }
    openAlertModal({
      kind: 'calendar',
      source: 'LOW PRIORITY',
      headline: filteredItems.length + (filteredItems.length === 1 ? ' filtered notification' : ' filtered notifications'),
      body: '',
      message: '',
      time: 'BUNDLED',
      id: '',
      tag: ''
    }, rowsHtml);
  }

  function openHealthModal() {
    var reqSeq = ++healthReqSeq;
    openAlertModal({
      kind: 'calendar',
      source: 'SYSTEM',
      headline: 'System Health',
      body: 'Checking status...',
      message: '',
      time: initialUiVersion || 'v78',
      id: '',
      tag: ''
    });
    apiGet('/api/health', function (err, h) {
      if (reqSeq !== healthReqSeq) return;
      if (!expandedAlertItem || expandedAlertItem.source !== 'SYSTEM') return;
      if (err || !h) {
        openAlertModal({
          kind: 'calendar',
          source: 'SYSTEM',
          headline: 'System Health',
          body: 'Could not load health status. Check connection.',
          message: '',
          time: initialUiVersion || 'v78',
          id: '',
          tag: ''
        });
        return;
      }
      var lap = h.laptop || {};
      var wa = h.whatsapp || {};
      var em = h.email || {};
      var gm = h.gemini || {};
      var cal = h.calendar || {};
      var bd = h.board || {};
      var lapTxt = lap.online
        ? ('ONLINE (' + formatHealthAge(lap.ageSec) + ') \u00B7 ' + String(lap.label || 'ACTIVE').toUpperCase())
        : 'OFFLINE';
      var schedWa = (h.syncSchedule && h.syncSchedule.wa) ? h.syncSchedule.wa : null;
      var schedEm = (h.syncSchedule && h.syncSchedule.email) ? h.syncSchedule.email : null;
      var waTxt = !wa.configured
        ? 'Not configured'
        : (wa.backoffSec > 0
            ? ('Backoff ' + wa.backoffSec + 's' + (schedWa && schedWa.nextTime ? (' \u00B7 Next ' + schedWa.nextTime) : ''))
            : (wa.ok
                ? ('OK \u00B7 ' + formatHealthAge(wa.lastSyncAgeSec) + (schedWa && schedWa.nextTime ? (' \u00B7 Next ' + schedWa.nextTime + ' (' + schedWa.intervalMin + 'm)') : '') + ' \u00B7 ' + (wa.contactsCount || 0) + ' named \u00B7 ' + (wa.alwaysKeepCount || 0) + ' pinned')
                : (wa.error ? ('ERROR: ' + wa.error) : 'Waiting for first sync')));
      var emTxt = !em.configured
        ? (em.lastRunMs ? ('Live push \u00B7 ' + formatHealthAge(em.lastSyncAgeSec)) : 'Live push (waiting for webhook)')
        : (em.ok
            ? ('OK \u00B7 ' + formatHealthAge(em.lastSyncAgeSec) + (schedEm && schedEm.nextTime ? (' \u00B7 Next ' + schedEm.nextTime + ' (' + schedEm.intervalMin + 'm)') : ''))
            : (em.error ? ('ERROR: ' + em.error) : 'Waiting for first sync'));
      var gmTxt = !gm.configured
        ? 'Not configured'
        : (gm.statusCode === 429
            ? 'RATE LIMITED (429)'
            : (gm.ok === false
                ? ('ERROR: ' + (gm.error || 'failed'))
                : (gm.ok === true
                    ? ('OK \u00B7 ' + (gm.modelUsed || 'gemini') + ' \u00B7 ' + formatHealthAge(gm.lastRunAgeSec))
                    : 'Ready (idle)')));
      var calTxt = cal.configuredCount === 0
        ? 'No feeds configured'
        : ((cal.stale ? 'STALE \u00B7 ' : '') + cal.loaded + '/' + cal.configuredCount + ' loaded' + (cal.failed > 0 ? (' \u00B7 ' + cal.failed + ' failed') : '') + ' \u00B7 ' + formatHealthAge(cal.lastFetchAgeSec));
      var bdTxt = (bd.activeCount || 0) + ' active \u00B7 ' + (bd.filteredCount || 0) + ' filtered \u00B7 ' + (bd.runningAgentsCount || 0) + ' running agents';
      var kb = h.kindle || {};
      var kbTxt = (kb.online && kb.batteryPct !== null && kb.batteryPct !== undefined)
        ? (kb.batteryPct + '%' + (kb.charging ? ' (Charging)' : '') + ' \u00B7 ' + formatHealthAge(kb.ageSec))
        : 'Not reporting (update snap_daemon.sh via USB)';
      var pairs = [
        ['Laptop', lapTxt],
        ['Kindle Battery', kbTxt],
        ['WhatsApp Sync', waTxt],
        ['Outlook Sync', emTxt],
        ['Gemini AI', gmTxt],
        ['Calendar Feeds', calTxt],
        ['Action Board', bdTxt]
      ];
      var html = '';
      var i;
      for (i = 0; i < pairs.length; i++) {
        var rCls = (i === pairs.length - 1) ? 'health-row health-row-last' : 'health-row';
        html += '<div class="' + rCls + '">' +
          '<div class="health-key">' + escapeHtml(pairs[i][0]) + '</div>' +
          '<div class="health-val">' + escapeHtml(pairs[i][1]) + '</div>' +
        '</div>';
      }
      html += '<div class="health-foot-note">Manage WhatsApp names &amp; rules on phone: /settings</div>';
      openAlertModal({
        kind: 'calendar',
        source: 'SYSTEM',
        headline: 'System Health',
        body: '',
        message: '',
        time: String(h.uiVersion || initialUiVersion || 'v78'),
        id: '',
        tag: ''
      }, html);
    });
  }

  function openWaitingAgentsModal() {
    var list = [];
    var i;
    for (i = 0; i < boardItems.length; i++) {
      if (classifyBoardItem(boardItems[i]) === 'agent') {
        list.push(boardItems[i]);
      }
    }
    if (list.length === 0) {
      closeAlertModal();
      return;
    }
    var rowsHtml = '';
    for (i = 0; i < list.length; i++) {
      var ag = list[i];
      var cls = (i === list.length - 1) ? 'filtered-modal-row filtered-modal-row-last' : 'filtered-modal-row';
      var dismissId = String(ag.id || ag.tag || '');
      var timeTxt = formatRelativeAge(ag.createdAtMs, ag.time);
      var titleTxt = (ag.headline || ag.message || 'Agent ready for input') + (timeTxt ? (' (' + timeTxt + ')') : '');
      var subTxt = ag.body || '';
      var btnHtml = dismissId
        ? ('<button type="button" class="fm-btn fm-btn-keep" data-dismiss-id="' + escapeAttr(dismissId) + '">Done</button>')
        : '';
      rowsHtml += '<div class="' + cls + '">' +
        '<div class="fm-row-table">' +
          '<div class="fm-row-left">' +
            '<div class="agents-modal-title">' + escapeHtml(titleTxt) + '</div>' +
            (subTxt ? ('<div class="agents-modal-focus">' + escapeHtml(subTxt) + '</div>') : '') +
          '</div>' +
          '<div class="fm-row-right">' + btnHtml + '</div>' +
        '</div>' +
      '</div>';
    }
    openAlertModal({
      kind: 'agent',
      source: 'ANTIGRAVITY \u00B7 WAITING',
      headline: list.length + (list.length === 1 ? ' agent waiting for you' : ' agents waiting for you'),
      body: '',
      message: '',
      time: 'QUEUE',
      id: '',
      tag: ''
    }, rowsHtml);
  }

  function renderBoardPage() {
    var bannerEl = byId('ab-agent-banner');
    var wrapEl = byId('ab-sections-wrap');
    var waEl = byId('ab-wa-section');
    var mailEl = byId('ab-mail-section');
    var otherEl = byId('ab-other-section');
    var emptyEl = byId('muse-empty-state');
    var metaEl = byId('board-page-meta');
    var filtBtn = byId('btn-board-filtered');
    if (!wrapEl || !waEl || !mailEl || !emptyEl) return;

    var total = boardItems.length;
    setHtml(metaEl, total + ' PENDING');
    if (filtBtn) {
      if (filteredItems.length > 0) {
        setHtml(filtBtn, filteredItems.length + ' filtered');
        setClass(filtBtn, 'filtered-pill');
      } else {
        setClass(filtBtn, 'filtered-pill hidden');
      }
    }

    boardItemsById = {};
    var agentItems = [];
    var waItems = [];
    var mailItems = [];
    var otherItems = [];
    var i;
    for (i = 0; i < boardItems.length; i++) {
      var it = boardItems[i];
      var cat = classifyBoardItem(it);
      if (cat === 'agent') agentItems.push(it);
      else if (cat === 'wa') waItems.push(it);
      else if (cat === 'mail') mailItems.push(it);
      else otherItems.push(it);
    }

    var waSyncTxt = (syncSchedule && syncSchedule.wa && syncSchedule.wa.label) ? String(syncSchedule.wa.label) : '';
    var mailSyncTxt = (syncSchedule && syncSchedule.email && syncSchedule.email.label) ? String(syncSchedule.email.label) : '';
    var emptySchedEl = byId('ab-empty-schedule');

    if (total === 0) {
      setClass(bannerEl, 'ab-agent-banner hidden');
      setClass(wrapEl, 'ab-sections-wrap hidden');
      setClass(emptyEl, 'empty-state');
      if (emptySchedEl) {
        var schedParts = [];
        if (waSyncTxt) schedParts.push('WhatsApp: ' + waSyncTxt);
        if (mailSyncTxt) schedParts.push('Outlook: ' + mailSyncTxt);
        if (schedParts.length > 0) {
          setHtml(emptySchedEl, escapeHtml(schedParts.join(' \u00B7 ')));
          setClass(emptySchedEl, 'empty-schedule');
        } else {
          setClass(emptySchedEl, 'empty-schedule hidden');
        }
      }
      lastAgentBannerSig = '';
      lastWaSecSig = '';
      lastMailSecSig = '';
      lastOtherSecSig = '';
      return;
    }

    setClass(emptyEl, 'empty-state hidden');
    if (emptySchedEl) setClass(emptySchedEl, 'empty-schedule hidden');
    setClass(wrapEl, 'ab-sections-wrap');

    var bothActive = waItems.length > 0 && mailItems.length > 0;
    var hasOther = otherItems.length > 0;
    var hasBanner = agentItems.length > 0;
    var maxAgents = bothActive ? 2 : ((waItems.length > 0 || mailItems.length > 0) ? 3 : 5);
    var shownAgents = Math.min(agentItems.length, maxAgents);

    if (bannerEl) {
      if (hasBanner) {
        var agHtml = '';
        for (i = 0; i < shownAgents; i++) {
          var ag = agentItems[i];
          var agDismiss = String(ag.id || ag.tag || '');
          var agId = String(ag.id || ag.tag || ('ag_' + i));
          boardItemsById[agId] = ag;
          var agHead = ag.headline || ag.message || 'Agent ready for input';
          var agSub = ag.body || '';
          var agTime = formatRelativeAge(ag.createdAtMs, ag.time);
          var agRowCls = (i === shownAgents - 1 && agentItems.length <= shownAgents)
            ? 'ab-agent-row ab-agent-row-last'
            : 'ab-agent-row';
          agHtml += '<div class="' + agRowCls + '">' +
            '<div class="ab-agent-table" data-item-id="' + escapeAttr(agId) + '">' +
              '<div class="ab-agent-left">' +
                '<div class="ab-agent-title">' + escapeHtml(agHead) + '</div>' +
                (agSub ? ('<div class="ab-agent-sub">' + escapeHtml(agSub) + '</div>') : '') +
              '</div>' +
              '<div class="ab-agent-right">' +
                (agTime ? ('<span class="ab-agent-time">' + escapeHtml(agTime) + '</span>') : '') +
                (agDismiss ? ('<button type="button" class="ab-agent-done" data-dismiss-id="' + escapeAttr(agDismiss) + '">Done</button>') : '') +
              '</div>' +
            '</div>' +
          '</div>';
        }
        if (agentItems.length > shownAgents) {
          var extraAg = agentItems.length - shownAgents;
          agHtml += '<div class="ab-agent-more" data-open-waiting-agents="1">+' +
            extraAg + (extraAg === 1 ? ' more agent waiting \u2014 tap to view all' : ' more agents waiting \u2014 tap to view all') +
          '</div>';
        }
        if (agHtml !== lastAgentBannerSig) {
          lastAgentBannerSig = agHtml;
          setHtml(bannerEl, agHtml);
        }
        setClass(bannerEl, 'ab-agent-banner');
      } else {
        setClass(bannerEl, 'ab-agent-banner hidden');
        lastAgentBannerSig = '';
      }
    }

    var waSvg = '<svg class="ab-sec-icon" width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="' + WHATSAPP_BUBBLE_PATH + '"></path><path d="' + WHATSAPP_PHONE_PATH + '"></path></svg>';
    var mailSvg = '<svg class="ab-sec-icon" width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="' + OUTLOOK_TILE_PATH + '"></path><path d="' + OUTLOOK_ENV_PATH + '"></path></svg>';

    var maxWa;
    var maxMail;
    if (bothActive) {
      maxWa = hasBanner || hasOther ? 2 : 3;
      maxMail = hasBanner || hasOther ? 2 : 3;
    } else if (waItems.length > 0) {
      maxWa = (shownAgents >= 2) ? 3 : (hasBanner || hasOther ? 4 : 5);
      maxMail = 0;
    } else {
      maxWa = 0;
      maxMail = (shownAgents >= 2) ? 3 : (hasBanner || hasOther ? 4 : 5);
    }

    var waHtml = buildCompactSectionHtml('WHATSAPP', waSvg, waItems, maxWa, false, waSyncTxt);
    if (waHtml !== lastWaSecSig) {
      lastWaSecSig = waHtml;
      setHtml(waEl, waHtml);
    }
    setClass(waEl, 'ab-section');

    var mailHtml = buildCompactSectionHtml('OUTLOOK', mailSvg, mailItems, maxMail, !hasOther, mailSyncTxt);
    if (mailHtml !== lastMailSecSig) {
      lastMailSecSig = mailHtml;
      setHtml(mailEl, mailHtml);
    }
    setClass(mailEl, hasOther ? 'ab-section' : 'ab-section ab-section-last');

    if (otherEl) {
      if (hasOther) {
        var otherHtml = buildCompactSectionHtml('OTHER ALERTS', '', otherItems, 2, true, '');
        if (otherHtml !== lastOtherSecSig) {
          lastOtherSecSig = otherHtml;
          setHtml(otherEl, otherHtml);
        }
        setClass(otherEl, 'ab-section ab-section-last');
      } else {
        setClass(otherEl, 'ab-section hidden');
        lastOtherSecSig = '';
      }
    }
  }

  function renderFocusBrief(data) {
    var focusEl = byId('focus-text');
    var museIconEl = byId('focus-muse-icon');
    if (!focusEl || !data) return;

    var fb = data.focusBrief || {};
    var isMuseSource = String(fb.source || '').toUpperCase() === 'MUSE' && Boolean(fb.text);
    if (museIconEl) museIconEl.setAttribute('class', isMuseSource ? 'focus-muse-icon' : 'focus-muse-icon hidden');

    var text = '';
    if (fb.text) {
      text = String(fb.text);
    } else if (fb.headline || fb.body) {
      text = String((fb.headline || '') + (fb.body ? (' ' + fb.body) : ''));
    }
    text = text.replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
    if (!text) text = '\u2014';

    if (text !== lastFocusSig) {
      lastFocusSig = text;
      setHtml(focusEl, escapeHtml(text));
    }
    lastFocusBriefItem = text === '\u2014' ? null : {
      kind: isMuseSource ? 'muse' : 'calendar',
      source: isMuseSource ? 'FOCUS' : 'SCHEDULE',
      headline: 'Current Focus',
      body: text,
      message: text,
      time: fb.time || data.updatedAt || '--:--',
      id: '',
      tag: ''
    };
  }

  function hideNotifPing() {
    if (notifPingTimer) {
      clearTimeout(notifPingTimer);
      notifPingTimer = null;
    }
    lastPingItem = null;
    var pingEl = byId('notif-ping');
    if (pingEl) pingEl.className = 'notif-ping hidden';
  }

  function extractGroupJid(item) {
    var tag = String((item && item.tag) || '');
    if (tag.toLowerCase().indexOf('wa:') === 0 && /@g\.us$/i.test(tag)) {
      return tag.slice(3);
    }
    return '';
  }

  function muteGroupChat(jid, dismissId) {
    if (!jid) return;
    var nowMs = new Date().getTime();
    var waTag = 'wa:' + jid;
    pendingDismiss[waTag] = nowMs;
    if (dismissId) pendingDismiss[String(dismissId)] = nowMs;
    var next = [];
    var i;
    for (i = 0; i < boardItems.length; i++) {
      var it = boardItems[i];
      if ((dismissId && String(it.id || '') === dismissId) || String(it.tag || '') === waTag) {
        if (it.id) pendingDismiss[String(it.id)] = nowMs;
        if (it.tag) pendingDismiss[String(it.tag)] = nowMs;
        continue;
      }
      next.push(it);
    }
    boardItems = next;
    var nextFilt = [];
    for (i = 0; i < filteredItems.length; i++) {
      var fit = filteredItems[i];
      if (!fit) continue;
      if ((dismissId && String(fit.id || '') === dismissId) || String(fit.tag || '') === waTag) {
        if (fit.id) pendingDismiss[String(fit.id)] = nowMs;
        if (fit.tag) pendingDismiss[String(fit.tag)] = nowMs;
        continue;
      }
      nextFilt.push(fit);
    }
    filteredItems = nextFilt;
    boostLivePolling();
    renderBoardPage();

    apiPost('/api/brief', { action: 'mute_gc', jid: jid }, function (err, data) {
      if (!err && data) {
        renderBriefFeed(data);
      }
    });
  }

  function openAlertModal(item, trustedBodyHtml) {
    if (!item) return;
    resetClearConfirm();
    var modalEl = byId('alert-modal');
    var badgeRow = byId('am-badge-row');
    var timeEl = byId('am-time');
    var headEl = byId('am-headline');
    var bodyEl = byId('am-body');
    var doneBtn = byId('btn-am-done');
    var muteGcBtn = byId('btn-am-mute-gc');
    if (!modalEl || !badgeRow || !timeEl || !headEl || !bodyEl) return;

    expandedAlertItem = item;
    var badgeInfo = getSourceBadgeInfo(item, false);
    badgeRow.innerHTML = '<span class="source-badge ' + badgeInfo.cls + '">' +
      badgeInfo.svg +
      '<span>' + escapeHtml(badgeInfo.label) + '</span>' +
    '</span>';
    timeEl.innerHTML = escapeHtml(item.time || '--:--');
    var headTxt = String(item.headline || item.message || 'Notification');
    var bodyTxt = String(item.rawDetail || item.body || '').replace(/^\s+|\s+$/g, '');
    if (!bodyTxt && item.message && String(item.message) !== headTxt) {
      bodyTxt = String(item.message);
    }
    headEl.innerHTML = escapeHtml(headTxt);
    if (typeof trustedBodyHtml === 'string' && trustedBodyHtml) {
      bodyEl.innerHTML = trustedBodyHtml;
      bodyEl.className = 'am-body';
    } else if (bodyTxt) {
      bodyEl.innerHTML = escapeHtml(bodyTxt, true).replace(/\r?\n/g, '<br>');
      bodyEl.className = 'am-body';
    } else {
      bodyEl.innerHTML = '';
      bodyEl.className = 'am-body hidden';
    }

    var filteredFootEl = byId('am-filtered-foot');
    if (filteredFootEl) {
      filteredFootEl.className = (item.source === 'LOW PRIORITY') ? 'fm-clear-bar' : 'fm-clear-bar hidden';
    }

    var footEl = byId('am-foot');
    var gcJid = extractGroupJid(item);
    if (muteGcBtn) {
      muteGcBtn.className = gcJid ? 'am-btn am-btn-mute' : 'am-btn am-btn-mute hidden';
    }

    var dismissId = String(item.id || item.tag || '');
    if (doneBtn) {
      doneBtn.className = dismissId ? 'am-btn am-btn-done' : 'am-btn am-btn-done hidden';
    }

    if (footEl) {
      var hasFootActions = Boolean(gcJid || dismissId);
      footEl.className = hasFootActions ? 'am-foot' : 'am-foot hidden';
    }

    modalEl.className = 'alert-modal-backdrop';
    if (alertModalTimer) clearTimeout(alertModalTimer);
    alertModalTimer = setTimeout(closeAlertModal, POPUP_AUTO_CLOSE_MS);
  }

  function closeAlertModal() {
    if (alertModalTimer) {
      clearTimeout(alertModalTimer);
      alertModalTimer = null;
    }
    expandedAlertItem = null;
    var filteredFootEl = byId('am-filtered-foot');
    if (filteredFootEl) filteredFootEl.className = 'fm-clear-bar hidden';
    var modalEl = byId('alert-modal');
    if (modalEl) modalEl.className = 'alert-modal-backdrop hidden';
  }

  function showNotifPing(item) {
    if (!item) return;
    lastPingItem = item;
    var pingEl = byId('notif-ping');
    var badgeRow = byId('np-badge-row');
    var headEl = byId('np-headline');
    var bodyEl = byId('np-body');
    if (!pingEl || !badgeRow || !headEl || !bodyEl) return;

    var badgeInfo = getSourceBadgeInfo(item, true);
    badgeRow.innerHTML = '<span class="np-badge">' + badgeInfo.svg + '<span>' + escapeHtml(badgeInfo.label) + '</span></span>';
    headEl.innerHTML = escapeHtml(item.headline || item.message || 'New notification');
    var bodyTxt = String(item.body || '').replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
    if (bodyTxt) {
      bodyEl.innerHTML = escapeHtml(bodyTxt);
      bodyEl.className = 'np-body';
    } else {
      bodyEl.innerHTML = '';
      bodyEl.className = 'np-body hidden';
    }

    pingEl.className = 'notif-ping';
    if (notifPingTimer) clearTimeout(notifPingTimer);
    notifPingTimer = setTimeout(hideNotifPing, POPUP_AUTO_CLOSE_MS);
  }

  function renderBriefFeed(data) {
    if (!data) return;
    renderFocusBrief(data);

    var nowMs = new Date().getTime();
    prunePendingDismiss(nowMs);
    var rawFeed = (data.feed && data.feed.length) ? data.feed : [];
    var filtered = [];
    var newlyArrived = [];
    var nextSeen = {};
    var i;
    for (i = 0; i < rawFeed.length; i++) {
      var it = rawFeed[i];
      if (!it || it.kind === 'gemini') continue;
      if (isCardPendingDismiss(it, nowMs)) continue;
      filtered.push(it);
      var key = String(it.id || it.tag || '');
      if (key) {
        nextSeen[key] = true;
        if (!seenNotifIds[key] && notifBooted) {
          newlyArrived.push(it);
        }
      }
    }
    seenNotifIds = nextSeen;
    if (!notifBooted) {
      notifBooted = true;
    } else if (newlyArrived.length > 0) {
      boostLivePolling();
      showNotifPing(newlyArrived[0]);
    }
    boardItems = filtered;
    var rawFiltered = (data.filteredFeed && data.filteredFeed.length) ? data.filteredFeed : [];
    var nextFiltered = [];
    for (i = 0; i < rawFiltered.length; i++) {
      var fit = rawFiltered[i];
      if (!fit || isCardPendingDismiss(fit, nowMs)) continue;
      if (isCardPendingRestore(fit, nowMs)) {
        var alreadyInBoard = false;
        var bi;
        for (bi = 0; bi < boardItems.length; bi++) {
          var b = boardItems[bi];
          if (b && ((fit.id && b.id === fit.id) || (fit.tag && b.tag === fit.tag))) {
            alreadyInBoard = true;
            break;
          }
        }
        if (!alreadyInBoard) {
          fit.lowPriority = false;
          boardItems.unshift(fit);
        }
        continue;
      }
      nextFiltered.push(fit);
    }
    filteredItems = nextFiltered;
    renderBoardPage();
  }

  function dismissBoardItem(id) {
    if (!id) return;
    var nowMs = new Date().getTime();
    pendingDismiss[String(id)] = nowMs;
    var next = [];
    var i;
    for (i = 0; i < boardItems.length; i++) {
      var it = boardItems[i];
      if (String(it.id || '') === id || String(it.tag || '') === id) {
        if (it.id) pendingDismiss[String(it.id)] = nowMs;
        if (it.tag) pendingDismiss[String(it.tag)] = nowMs;
        continue;
      }
      next.push(it);
    }
    boardItems = next;
    var nextFilt = [];
    for (i = 0; i < filteredItems.length; i++) {
      var fit = filteredItems[i];
      if (!fit) continue;
      if (String(fit.id || '') === id || String(fit.tag || '') === id) {
        if (fit.id) pendingDismiss[String(fit.id)] = nowMs;
        if (fit.tag) pendingDismiss[String(fit.tag)] = nowMs;
        continue;
      }
      nextFilt.push(fit);
    }
    filteredItems = nextFilt;
    boostLivePolling();
    renderBoardPage();

    apiPost('/api/brief', { action: 'dismiss', id: id }, function (err, data) {
      if (!err && data) {
        renderBriefFeed(data);
      }
    });
  }

  function trySafeReload(nextVer) {
    if (pendingReloadVer === nextVer) return;
    pendingReloadVer = nextVer;
    var xhr = new XMLHttpRequest();
    var finished = false;
    var safetyTimer = setTimeout(function () {
      if (finished) return;
      finished = true;
      pendingReloadVer = '';
      try { xhr.abort(); } catch (e) {}
    }, 9000);
    xhr.open('GET', '/api/health?_t=' + (new Date().getTime()), true);
    xhr.timeout = 8000;
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4 || finished) return;
      finished = true;
      clearTimeout(safetyTimer);
      if (xhr.status === 401) {
        if (!redirectingToUnlock) {
          redirectingToUnlock = true;
          window.location.replace('/unlock');
        }
        return;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        window.location.replace('/?_t=' + (new Date().getTime()));
      } else {
        pendingReloadVer = '';
      }
    };
    xhr.onerror = function () {
      if (finished) return;
      finished = true;
      clearTimeout(safetyTimer);
      pendingReloadVer = '';
    };
    xhr.ontimeout = function () {
      if (finished) return;
      finished = true;
      clearTimeout(safetyTimer);
      pendingReloadVer = '';
    };
    xhr.send(null);
  }

  function renderActivity(data) {
    if (!data) return;
    if (data.uiVersion) {
      var nextVer = String(data.uiVersion);
      if (!initialUiVersion) {
        initialUiVersion = nextVer;
      } else if (nextVer !== initialUiVersion) {
        trySafeReload(nextVer);
      }
    }
    var src = String(data.source || 'STANDBY').toUpperCase();
    var modeLabel = String(data.label || 'Standby').toUpperCase();
    if (src === 'MUSE') {
      modeLabel += ' \u00B7 MUSE';
    } else if (src === 'CALENDAR') {
      modeLabel += ' \u00B7 CALENDAR';
    }
    setHtml(byId('activity-mode-pill'), escapeHtml(modeLabel));
    setHtml(byId('activity-streak'), 'FOR ' + formatDurationUpper(data.streakSeconds || 0));
    setHtml(byId('activity-today-total'), 'LAPTOP ' + formatDurationUpper(data.todayFocusSeconds || 0));
    setHtml(byId('activity-app'), escapeHtml(data.app || 'No active laptop window'));
  }

  /* --- SCREEN 2: Scrollable Full-Day Timeline (00:00 - 24:00) --- */
  function renderTimelineSkeleton() {
    var axisEl = byId('timeline-axis');
    var gridEl = byId('timeline-grid');
    if (!axisEl || !gridEl) return;

    var axisHtml = '';
    var gridHtml = '';
    var totalHours = DAY_END_HR - DAY_START_HR;
    var i;
    for (i = 0; i <= totalHours; i++) {
      var hr = DAY_START_HR + i;
      var y = i * HOUR_PX;
      var labelTop = (i === 0) ? 0 : (i === totalHours ? (y - 20) : (y - 10));
      axisHtml += '<span class="axis-tick" style="top: ' + labelTop + 'px;">' + pad2(hr) + ':00</span>';
      if (i < totalHours) {
        gridHtml += '<div class="grid-hour-line" style="top: ' + y + 'px;"></div>';
      } else {
        gridHtml += '<div class="grid-hour-line grid-hour-bottom" style="top: ' + y + 'px;"></div>';
      }
    }
    axisEl.innerHTML = axisHtml;
    gridEl.innerHTML = gridHtml;
  }

  function computeWindowFreeGaps(events, startMins, endMins) {
    var intervals = [];
    var i;
    for (i = 0; i < events.length; i++) {
      var ev = events[i];
      if (!ev || ev.allDay) continue;
      var s = Math.max(startMins, ev.startMins);
      var e = Math.min(endMins, ev.endMins);
      if (e > s) intervals.push([s, e]);
    }
    intervals.sort(function (a, b) { return a[0] - b[0]; });
    var gaps = [];
    var cursor = startMins;
    for (i = 0; i < intervals.length; i++) {
      if (intervals[i][0] > cursor) {
        gaps.push({ start: cursor, end: intervals[i][0], mins: intervals[i][0] - cursor });
      }
      if (intervals[i][1] > cursor) cursor = intervals[i][1];
    }
    if (cursor < endMins) {
      gaps.push({ start: cursor, end: endMins, mins: endMins - cursor });
    }
    return gaps;
  }

  function layoutOverlappingEvents(events, startBound, endBound) {
    var items = [];
    var i;
    for (i = 0; i < events.length; i++) {
      var ev = events[i];
      if (!ev || ev.allDay) continue;
      var s = Math.max(startBound, ev.startMins);
      var e = Math.min(endBound, ev.endMins);
      if (e <= startBound || s >= endBound || e <= s) continue;
      items.push({ ev: ev, s: s, e: e, lane: 0, laneCount: 1 });
    }

    items.sort(function (a, b) {
      if (a.s !== b.s) return a.s - b.s;
      return (b.e - b.s) - (a.e - a.s);
    });

    var cluster = [];
    var clusterEnd = -1;
    var laneEnds = [];

    function flushCluster() {
      var maxLanes = laneEnds.length > 0 ? laneEnds.length : 1;
      var k;
      for (k = 0; k < cluster.length; k++) {
        cluster[k].laneCount = maxLanes;
      }
      cluster = [];
      laneEnds = [];
    }

    for (i = 0; i < items.length; i++) {
      var it = items[i];
      if (cluster.length > 0 && it.s >= clusterEnd) {
        flushCluster();
      }
      // Reserve minimum 31-minute visual height in lane collision checks so short events never visually overlap.
      var visEnd = Math.max(it.e, it.s + 31);
      var placedLane = -1;
      var l;
      for (l = 0; l < laneEnds.length; l++) {
        if (it.s >= laneEnds[l]) {
          placedLane = l;
          laneEnds[l] = visEnd;
          break;
        }
      }
      if (placedLane === -1) {
        placedLane = laneEnds.length;
        laneEnds.push(visEnd);
      }
      it.lane = placedLane;
      cluster.push(it);
      if (visEnd > clusterEnd) clusterEnd = visEnd;
    }
    if (cluster.length > 0) flushCluster();

    return items;
  }

  function getEffectiveNowMins(data) {
    if (serverNowMins >= 0) return serverNowMins;
    if (data && data.isToday && typeof data.nowMins === 'number' && data.nowMins >= 0) {
      return data.nowMins;
    }
    var now = getServerNow();
    return now.getHours() * 60 + now.getMinutes();
  }

  function computeCalFocusScrollTop(data) {
    var events = (data && data.events) ? data.events : ((data && data.today) ? data.today : []);
    var isToday = (data && typeof data.isToday === 'boolean') ? data.isToday : true;
    var sorted = [];
    var i;
    for (i = 0; i < events.length; i++) {
      var ev = events[i];
      if (!ev || ev.allDay) continue;
      sorted.push(ev);
    }
    sorted.sort(function (a, b) { return a.startMins - b.startMins; });

    var targetPx;
    if (isToday) {
      var nowMins = getEffectiveNowMins(data);
      var upcoming = null;
      for (i = 0; i < sorted.length; i++) {
        if (Number(sorted[i].endMins || 0) > nowMins) {
          upcoming = sorted[i];
          break;
        }
      }
      if (upcoming) {
        targetPx = Math.max(0, Math.round(((upcoming.startMins - 30) / 60) * HOUR_PX));
      } else {
        targetPx = Math.max(0, Math.round(((nowMins - 90) / 60) * HOUR_PX));
      }
    } else {
      var focusMins = sorted.length > 0 ? sorted[0].startMins : (8 * 60);
      targetPx = Math.max(0, Math.round(((focusMins - 30) / 60) * HOUR_PX));
    }
    var shell = byId('timeline-shell');
    var viewH = (shell && shell.clientHeight) ? shell.clientHeight : 820;
    var maxScroll = Math.max(0, (DAY_END_HR - DAY_START_HR) * HOUR_PX + 28 - viewH);
    return Math.min(maxScroll, targetPx);
  }

  function updateCalNextEvBtn() {
    var nextEvBtn = byId('btn-cal-next-ev');
    if (!nextEvBtn) return;
    var key = (calendarData && calendarData.dateKey) || calDateKey || getTodayKey();
    var locked = calIsToday && !calUserScrolledDates[key];
    setHtml(nextEvBtn, calIsToday ? 'Next Event' : 'Today');
    nextEvBtn.className = locked
      ? 'mini-nav-btn mini-nav-today cal-next-ev-btn'
      : 'mini-nav-btn mini-nav-today cal-next-ev-btn mini-nav-highlight';
  }

  var THAMES_LON_LAT = [
    [-0.295, 51.487], [-0.275, 51.471], [-0.246, 51.473], [-0.214, 51.466],
    [-0.194, 51.477], [-0.175, 51.482], [-0.151, 51.482], [-0.130, 51.487],
    [-0.124, 51.501], [-0.114, 51.509], [-0.101, 51.511], [-0.088, 51.508],
    [-0.075, 51.505], [-0.056, 51.505], [-0.043, 51.509], [-0.028, 51.503],
    [-0.022, 51.490], [-0.008, 51.485], [0.004, 51.503], [0.022, 51.504],
    [0.042, 51.500], [0.068, 51.495]
  ];

  var LONDON_REF_MARKS = [
    { name: 'UCL', lat: 51.5246, lon: -0.1340 },
    { name: 'WESTMINSTER', lat: 51.5010, lon: -0.1246 },
    { name: 'CITY', lat: 51.5155, lon: -0.0922 },
    { name: 'STRATFORD', lat: 51.5432, lon: -0.0080 },
    { name: "KING'S CROSS", lat: 51.5308, lon: -0.1238 }
  ];

  function shortenMapLabel(str, maxLen) {
    var s = String(str || '').replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
    if (s.length <= maxLen) return s;
    return s.slice(0, maxLen - 1) + '\u2026';
  }

  function renderCalendarMap(data) {
    var svgWrap = byId('cal-map-svg-wrap');
    var stopsListEl = byId('cal-map-stops-list');
    var totalKmEl = byId('cal-map-total-km');
    var unlocCard = byId('cal-map-unlocated-card');
    var unlocCountEl = byId('cal-map-unloc-count');
    var unlocListEl = byId('cal-map-unloc-list');
    if (!svgWrap || !stopsListEl) return;

    var stops = (data && data.stops && data.stops.length) ? data.stops : [];
    var unlocated = (data && data.unlocated && data.unlocated.length) ? data.unlocated : [];
    var totalKm = (data && typeof data.totalKm === 'number') ? data.totalKm : 0;
    var totalTransitMins = (data && typeof data.totalTransitMins === 'number') ? data.totalTransitMins : 0;
    calMapStopsList = stops;
    calMapUnlocList = unlocated;

    if (totalKmEl) {
      if (stops.length === 0) {
        setHtml(totalKmEl, '0 STOPS');
      } else if (stops.length === 1) {
        setHtml(totalKmEl, '1 STOP');
      } else if (totalTransitMins > 0) {
        setHtml(totalKmEl, totalTransitMins + 'm \u00B7 ' + totalKm.toFixed(1) + ' km');
      } else {
        setHtml(totalKmEl, totalKm.toFixed(1) + ' km');
      }
    }

    var W = 612;
    var H = 800;
    var PAD_X = 86;
    var PAD_Y = 96;
    var minLat = 51.47;
    var maxLat = 51.56;
    var minLon = -0.19;
    var maxLon = -0.01;
    var i;
    var j;
    var k;

    if (stops.length > 0) {
      minLat = stops[0].lat;
      maxLat = stops[0].lat;
      minLon = stops[0].lon;
      maxLon = stops[0].lon;
      for (i = 0; i < stops.length; i++) {
        if (stops[i].lat < minLat) minLat = stops[i].lat;
        if (stops[i].lat > maxLat) maxLat = stops[i].lat;
        if (stops[i].lon < minLon) minLon = stops[i].lon;
        if (stops[i].lon > maxLon) maxLon = stops[i].lon;
        if (stops[i].route && stops[i].route.segments && stops[i].route.segments.length) {
          for (j = 0; j < stops[i].route.segments.length; j++) {
            var segPts = stops[i].route.segments[j].points || [];
            for (k = 0; k < segPts.length; k++) {
              var sLon = segPts[k][0];
              var sLat = segPts[k][1];
              if (sLat < minLat) minLat = sLat;
              if (sLat > maxLat) maxLat = sLat;
              if (sLon < minLon) minLon = sLon;
              if (sLon > maxLon) maxLon = sLon;
            }
          }
        }
      }
    }

    var cLat = (minLat + maxLat) / 2;
    var cLon = (minLon + maxLon) / 2;
    var latSpan = Math.max(0.04, maxLat - minLat);
    var lonSpan = maxLon - minLon;
    var cosLat = Math.cos((cLat * Math.PI) / 180);
    if (cosLat < 0.2) cosLat = 0.2;

    var innerW = W - PAD_X * 2;
    var innerH = H - PAD_Y * 2;
    var kmH = latSpan * 111.0;
    var kmW = Math.max(0.04, lonSpan) * 111.0 * cosLat;
    var pxPerKm = Math.min(innerW / kmW, innerH / kmH);
    var viewKmW = W / pxPerKm;
    var viewKmH = H / pxPerKm;
    var viewLonSpan = viewKmW / (111.0 * cosLat);
    var viewLatSpan = viewKmH / 111.0;

    function projX(lon) {
      return Math.round(((lon - (cLon - viewLonSpan / 2)) / viewLonSpan) * W);
    }
    function projY(lat) {
      return Math.round((((cLat + viewLatSpan / 2) - lat) / viewLatSpan) * H);
    }

    var parts = [];
    parts.push('<svg class="cal-map-svg" width="612" height="800" viewBox="0 0 612 800" xmlns="http://www.w3.org/2000/svg">');
    parts.push('<rect x="0" y="0" width="612" height="800" fill="#FFFFFF"/>');

    // Architectural grid
    for (i = 1; i <= 3; i++) {
      var gx = Math.round((W / 4) * i);
      var gy = Math.round((H / 4) * i);
      parts.push('<line x1="' + gx + '" y1="0" x2="' + gx + '" y2="' + H + '" stroke="#E0E0E0" stroke-width="1"/>');
      parts.push('<line x1="0" y1="' + gy + '" x2="' + W + '" y2="' + gy + '" stroke="#E0E0E0" stroke-width="1"/>');
    }

    // River Thames ribbon
    var thPts = [];
    var thVisible = false;
    for (i = 0; i < THAMES_LON_LAT.length; i++) {
      var tx = projX(THAMES_LON_LAT[i][0]);
      var ty = projY(THAMES_LON_LAT[i][1]);
      if (tx >= -40 && tx <= W + 40 && ty >= -40 && ty <= H + 40) thVisible = true;
      thPts.push(tx + ',' + ty);
    }
    if (thVisible) {
      var thStr = thPts.join(' ');
      parts.push('<polyline points="' + thStr + '" fill="none" stroke="#E0E0E0" stroke-width="14" stroke-linejoin="round" stroke-linecap="round"/>');
      parts.push('<polyline points="' + thStr + '" fill="none" stroke="#000000" stroke-width="1" stroke-dasharray="4 4" stroke-linejoin="round"/>');
    }

    var pinCoords = [];
    for (i = 0; i < stops.length; i++) {
      pinCoords.push({ x: projX(stops[i].lon), y: projY(stops[i].lat) });
    }

    // Subtle reference landmarks
    for (i = 0; i < LONDON_REF_MARKS.length; i++) {
      var lm = LONDON_REF_MARKS[i];
      var lx = projX(lm.lon);
      var ly = projY(lm.lat);
      if (lx < 46 || lx > W - 56 || ly < 60 || ly > H - 60) continue;
      var tooClose = false;
      for (j = 0; j < pinCoords.length; j++) {
        var dxm = pinCoords[j].x - lx;
        var dym = pinCoords[j].y - ly;
        if (Math.sqrt(dxm * dxm + dym * dym) < 58) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;
      parts.push('<line x1="' + (lx - 4) + '" y1="' + ly + '" x2="' + (lx + 4) + '" y2="' + ly + '" stroke="#000000" stroke-width="1"/>');
      parts.push('<line x1="' + lx + '" y1="' + (ly - 4) + '" x2="' + lx + '" y2="' + (ly + 4) + '" stroke="#000000" stroke-width="1"/>');
      parts.push('<text x="' + (lx + 7) + '" y="' + (ly + 4) + '" font-family="Courier New, Courier, monospace" font-size="11" font-weight="700" fill="#000000">' + escapeHtml(lm.name) + '</text>');
    }

    // Transit route polylines (Rail solid bold, Bus dashed, Car dash-dot, Walk dotted) + leg pill
    var hasTransitSegs = false;
    var hasDriveSeg = false;
    if (pinCoords.length > 1) {
      for (i = 1; i < pinCoords.length; i++) {
        var stLeg = stops[i];
        var rt = stLeg && stLeg.route;
        var flatPts = [];
        if (rt && rt.segments && rt.segments.length > 0) {
          hasTransitSegs = true;
          for (j = 0; j < rt.segments.length; j++) {
            var seg = rt.segments[j];
            var rawPts = seg && seg.points ? seg.points : [];
            if (rawPts.length < 2) continue;
            var polyStrArr = [];
            for (k = 0; k < rawPts.length; k++) {
              var rx = projX(rawPts[k][0]);
              var ry = projY(rawPts[k][1]);
              polyStrArr.push(rx + ',' + ry);
              flatPts.push({ x: rx, y: ry });
            }
            var dashAttr = '';
            var sw = '3.5';
            if (seg.mode === 'drive') {
              hasDriveSeg = true;
              dashAttr = ' stroke-dasharray="10 4 2 4"';
              sw = '3';
            } else if (seg.mode === 'bus') {
              dashAttr = ' stroke-dasharray="9 5"';
              sw = '2.5';
            } else if (seg.mode === 'walk') {
              dashAttr = ' stroke-dasharray="2 4"';
              sw = '2';
            }
            parts.push('<polyline points="' + polyStrArr.join(' ') + '" fill="none" stroke="#000000" stroke-width="' + sw + '"' + dashAttr + ' stroke-linejoin="round" stroke-linecap="round"/>');
          }
        } else {
          var p1 = pinCoords[i - 1];
          var p2 = pinCoords[i];
          parts.push('<polyline points="' + p1.x + ',' + p1.y + ' ' + p2.x + ',' + p2.y + '" fill="none" stroke="#000000" stroke-width="2.5" stroke-dasharray="8 6" stroke-linejoin="round"/>');
          flatPts.push(p1);
          flatPts.push(p2);
        }

        var dTxt = '';
        if (rt && rt.durationMins > 0) {
          dTxt = rt.durationMins + 'm' + (rt.summary ? (' \u00B7 ' + shortenMapLabel(rt.summary, 18)) : '');
        } else if (stLeg.legKm > 0) {
          dTxt = stLeg.legKm.toFixed(1) + ' km';
        }
        if (dTxt && flatPts.length >= 2) {
          var fpA = flatPts[0];
          var fpB = flatPts[flatPts.length - 1];
          var segDist = Math.sqrt((fpB.x - fpA.x) * (fpB.x - fpA.x) + (fpB.y - fpA.y) * (fpB.y - fpA.y));
          if (segDist >= 55) {
            var mid = flatPts[Math.floor(flatPts.length / 2)];
            var mx = mid.x;
            var my = mid.y;
            if (flatPts.length === 2) {
              mx = Math.round((fpA.x + fpB.x) / 2);
              my = Math.round((fpA.y + fpB.y) / 2);
            }
            var dW = Math.round(dTxt.length * 8.3 + 18);
            var dX = Math.max(14, Math.min(W - 14 - dW, mx - Math.round(dW / 2)));
            parts.push('<rect x="' + dX + '" y="' + (my - 12) + '" width="' + dW + '" height="24" rx="4" ry="4" fill="#FFFFFF" stroke="#000000" stroke-width="1.5"/>');
            parts.push('<text x="' + (dX + Math.round(dW / 2)) + '" y="' + (my + 5) + '" text-anchor="middle" font-family="Courier New, Courier, monospace" font-size="12" font-weight="700" fill="#000000">' + escapeHtml(dTxt) + '</text>');
          }
        }
      }
    }

    // Numbered pins + collision-avoided label pills
    var placedBoxes = [];
    for (i = 0; i < stops.length; i++) {
      var st = stops[i];
      var px = pinCoords[i].x;
      var py = pinCoords[i].y;
      var isPast = Boolean(st.isPast);
      var isCur = Boolean(st.isActive || st.isNext);
      var isNowAnchor = Boolean(st.isCurrentLocation);
      var lblTxt = isNowAnchor
        ? ('NOW \u00B7 ' + shortenMapLabel(st.placeLabel || st.title, 20))
        : ((st.time || '--:--') + ' \u00B7 ' + shortenMapLabel(st.placeLabel || st.location || st.title, 20) + (st.inferred ? ' (EST)' : ''));
      var lblW = Math.min(268, Math.round(lblTxt.length * 8.3 + 22));
      var lblH = 26;
      var putLeft = px > 340;
      var bx = putLeft ? Math.round(px - 22 - lblW) : Math.round(px + 22);
      if (bx < 12) bx = 12;
      if (bx + lblW > W - 12) bx = Math.round(W - 12 - lblW);
      var by = Math.round(py - 13);
      for (j = 0; j < placedBoxes.length; j++) {
        var pb = placedBoxes[j];
        if (bx < pb.x + pb.w + 4 && bx + lblW + 4 > pb.x && by < pb.y + pb.h + 4 && by + lblH + 4 > pb.y) {
          by = pb.y + pb.h + 6;
        }
      }
      if (by + lblH > H - 48) by = Math.max(54, Math.round(py - 44));
      placedBoxes.push({ x: bx, y: by, w: lblW, h: lblH });

      parts.push('<g data-map-stop-idx="' + i + '" style="cursor:pointer;">');
      parts.push('<rect x="' + bx + '" y="' + by + '" width="' + lblW + '" height="' + lblH + '" rx="4" ry="4" fill="#FFFFFF" stroke="#000000" stroke-width="1.5"/>');
      parts.push('<text x="' + (bx + 10) + '" y="' + (by + 17) + '" font-family="Courier New, Courier, monospace" font-size="12" font-weight="700" fill="#000000">' + escapeHtml(lblTxt) + '</text>');
      if (isNowAnchor) {
        parts.push('<rect x="' + (px - 21) + '" y="' + (py - 21) + '" width="42" height="42" rx="6" ry="6" fill="none" stroke="#000000" stroke-width="2" stroke-dasharray="4 3"/>');
        parts.push('<rect x="' + (px - 16) + '" y="' + (py - 16) + '" width="32" height="32" rx="4" ry="4" fill="#000000" stroke="#000000" stroke-width="3"/>');
        parts.push('<text x="' + px + '" y="' + (py + 4) + '" text-anchor="middle" font-family="Courier New, Courier, monospace" font-size="11" font-weight="700" fill="#FFFFFF">NOW</text>');
      } else {
        if (isCur) {
          parts.push('<circle cx="' + px + '" cy="' + py + '" r="22" fill="none" stroke="#000000" stroke-width="2" stroke-dasharray="4 3"/>');
        }
        parts.push('<circle cx="' + px + '" cy="' + py + '" r="16" fill="' + (isPast ? '#FFFFFF' : '#000000') + '" stroke="#000000" stroke-width="3"/>');
        parts.push('<text x="' + px + '" y="' + (py + 6) + '" text-anchor="middle" font-family="Courier New, Courier, monospace" font-size="16" font-weight="700" fill="' + (isPast ? '#000000' : '#FFFFFF') + '">' + escapeHtml(String(st.num)) + '</text>');
      }
      parts.push('</g>');
    }

    // Top-left header badge
    var badgeTxt = stops.length > 0
      ? ('DAY ROUTE \u00B7 ' + stops.length + (stops.length === 1 ? ' STOP' : ' STOPS'))
      : (String((data && data.city) || 'LONDON').toUpperCase() + ' \u00B7 NO STOPS');
    var badgeW = Math.round(badgeTxt.length * 8.4 + 22);
    parts.push('<rect x="14" y="14" width="' + badgeW + '" height="30" rx="4" ry="4" fill="#FFFFFF" stroke="#000000" stroke-width="2"/>');
    parts.push('<text x="25" y="34" font-family="Courier New, Courier, monospace" font-size="13" font-weight="700" fill="#000000">' + escapeHtml(badgeTxt) + '</text>');

    // Top-right geometric North compass
    parts.push('<rect x="556" y="14" width="42" height="52" rx="4" ry="4" fill="#FFFFFF" stroke="#000000" stroke-width="2"/>');
    parts.push('<polygon points="577,21 584,38 577,34 570,38" fill="#000000"/>');
    parts.push('<text x="577" y="57" text-anchor="middle" font-family="Courier New, Courier, monospace" font-size="15" font-weight="700" fill="#000000">N</text>');

    // Bottom-left dynamic metric scale bar
    var scaleChoices = [0.5, 1, 2, 5, 10];
    var bestKm = 2;
    for (i = 0; i < scaleChoices.length; i++) {
      var candPx = scaleChoices[i] * pxPerKm;
      if (candPx >= 55 && candPx <= 170) {
        bestKm = scaleChoices[i];
        break;
      }
      if (candPx < 55) bestKm = scaleChoices[i];
    }
    var barPx = Math.max(40, Math.min(180, Math.round(bestKm * pxPerKm)));
    var scaleLbl = bestKm < 1 ? (Math.round(bestKm * 1000) + ' m') : (bestKm + ' km');
    parts.push('<rect x="14" y="748" width="' + (barPx + 24) + '" height="38" rx="4" ry="4" fill="#FFFFFF" stroke="#000000" stroke-width="1.5"/>');
    parts.push('<polyline points="26,772 26,778 ' + (26 + barPx) + ',778 ' + (26 + barPx) + ',772" fill="none" stroke="#000000" stroke-width="2.5"/>');
    parts.push('<text x="26" y="766" font-family="Courier New, Courier, monospace" font-size="12" font-weight="700" fill="#000000">' + escapeHtml(scaleLbl) + '</text>');

    // Bottom-right monochrome transit legend
    if (hasTransitSegs) {
      if (hasDriveSeg) {
        parts.push('<rect x="324" y="756" width="274" height="30" rx="4" ry="4" fill="#FFFFFF" stroke="#000000" stroke-width="1.5"/>');
        parts.push('<line x1="334" y1="771" x2="354" y2="771" stroke="#000000" stroke-width="3.5" stroke-linecap="round"/>');
        parts.push('<text x="359" y="775" font-family="Courier New, Courier, monospace" font-size="11" font-weight="700" fill="#000000">RAIL</text>');
        parts.push('<line x1="400" y1="771" x2="420" y2="771" stroke="#000000" stroke-width="2.5" stroke-dasharray="7 4"/>');
        parts.push('<text x="425" y="775" font-family="Courier New, Courier, monospace" font-size="11" font-weight="700" fill="#000000">BUS</text>');
        parts.push('<line x1="460" y1="771" x2="480" y2="771" stroke="#000000" stroke-width="3" stroke-dasharray="10 4 2 4" stroke-linecap="round"/>');
        parts.push('<text x="485" y="775" font-family="Courier New, Courier, monospace" font-size="11" font-weight="700" fill="#000000">CAR</text>');
        parts.push('<line x1="522" y1="771" x2="542" y2="771" stroke="#000000" stroke-width="2" stroke-dasharray="2 4" stroke-linecap="round"/>');
        parts.push('<text x="547" y="775" font-family="Courier New, Courier, monospace" font-size="11" font-weight="700" fill="#000000">WALK</text>');
      } else {
        parts.push('<rect x="378" y="756" width="220" height="30" rx="4" ry="4" fill="#FFFFFF" stroke="#000000" stroke-width="1.5"/>');
        parts.push('<line x1="390" y1="771" x2="410" y2="771" stroke="#000000" stroke-width="3.5" stroke-linecap="round"/>');
        parts.push('<text x="415" y="775" font-family="Courier New, Courier, monospace" font-size="11" font-weight="700" fill="#000000">RAIL</text>');
        parts.push('<line x1="454" y1="771" x2="474" y2="771" stroke="#000000" stroke-width="2.5" stroke-dasharray="7 4"/>');
        parts.push('<text x="479" y="775" font-family="Courier New, Courier, monospace" font-size="11" font-weight="700" fill="#000000">BUS</text>');
        parts.push('<line x1="514" y1="771" x2="534" y2="771" stroke="#000000" stroke-width="2" stroke-dasharray="2 4" stroke-linecap="round"/>');
        parts.push('<text x="539" y="775" font-family="Courier New, Courier, monospace" font-size="11" font-weight="700" fill="#000000">WALK</text>');
      }
    }

    // Empty-day card inside SVG
    if (stops.length === 0) {
      parts.push('<rect x="96" y="338" width="420" height="124" rx="6" ry="6" fill="#FFFFFF" stroke="#000000" stroke-width="2.5"/>');
      parts.push('<text x="306" y="388" text-anchor="middle" font-family="Georgia, Times New Roman, serif" font-size="25" font-weight="700" fill="#000000">No mapped locations</text>');
      parts.push('<text x="306" y="422" text-anchor="middle" font-family="sans-serif" font-size="16" font-weight="600" fill="#000000">Add a location to an event to plot your route.</text>');
    }

    parts.push('</svg>');
    svgWrap.innerHTML = parts.join('');

    // Stops list on the right
    if (stops.length === 0) {
      stopsListEl.innerHTML = '<div class="cal-map-empty-row">No physical stops found for this day.</div>';
    } else {
      var sHtml = '';
      for (i = 0; i < stops.length; i++) {
        var s = stops[i];
        var rowCls = (i === stops.length - 1) ? 'cal-map-row cal-map-row-last' : 'cal-map-row';
        var isNowRow = Boolean(s.isCurrentLocation);
        var numCls = isNowRow ? 'cal-map-num cal-map-num-now' : (s.isPast ? 'cal-map-num cal-map-num-past' : 'cal-map-num');
        var badgeTxtRow = isNowRow ? 'NOW' : String(s.num);
        var rowTimeTxt = isNowRow ? 'CURRENT' : (s.time + (s.endTime ? ('\u2013' + s.endTime) : ''));
        var kmTxt = '';
        if (i > 0) {
          if (s.route && s.route.durationMins > 0) {
            kmTxt = s.route.durationMins + 'm' + (s.route.summary ? (' \u00B7 ' + shortenMapLabel(s.route.summary, 14)) : '');
          } else if (s.legKm > 0) {
            kmTxt = '+' + s.legKm.toFixed(1) + ' km';
          }
        }
        var estBadge = s.inferred ? '<span class="cal-map-est-pill">EST</span>' : '';
        sHtml += '<div class="' + rowCls + '" data-map-stop-idx="' + i + '">' +
          '<div class="cal-map-row-num-col"><span class="' + numCls + '">' + escapeHtml(badgeTxtRow) + '</span></div>' +
          '<div class="cal-map-row-body">' +
            '<div class="cal-map-row-top">' +
              '<span class="cal-map-row-time">' + escapeHtml(rowTimeTxt) + estBadge + '</span>' +
              '<span class="cal-map-row-km">' + escapeHtml(kmTxt) + '</span>' +
            '</div>' +
            '<div class="cal-map-row-title">' + escapeHtml(s.title) + '</div>' +
            '<div class="cal-map-row-place">' + escapeHtml(s.placeLabel || s.location) + '</div>' +
          '</div>' +
        '</div>';
      }
      stopsListEl.innerHTML = sHtml;
    }

    // Unlocated events card
    if (unlocCard && unlocListEl && unlocCountEl) {
      if (unlocated.length === 0) {
        unlocCard.className = 'cal-map-card cal-map-card-unloc hidden';
        unlocListEl.innerHTML = '';
      } else {
        setHtml(unlocCountEl, String(unlocated.length));
        var uHtml = '';
        for (i = 0; i < unlocated.length; i++) {
          var u = unlocated[i];
          var uCls = (i === unlocated.length - 1) ? 'cal-map-row cal-map-row-last' : 'cal-map-row';
          uHtml += '<div class="' + uCls + '" data-map-unloc-idx="' + i + '">' +
            '<div class="cal-map-row-body">' +
              '<div class="cal-map-row-top">' +
                '<span class="cal-map-row-time">' + escapeHtml(u.time + (u.endTime ? ('\u2013' + u.endTime) : '')) + '</span>' +
              '</div>' +
              '<div class="cal-map-row-title">' + escapeHtml(u.title) + '</div>' +
              (u.location ? ('<div class="cal-map-row-place">' + escapeHtml(u.location) + '</div>') : '') +
            '</div>' +
          '</div>';
        }
        unlocListEl.innerHTML = uHtml;
        unlocCard.className = 'cal-map-card cal-map-card-unloc';
      }
    }
  }

  function updateMapModeButtons() {
    var autoBtn = byId('btn-map-mode-auto');
    var transitBtn = byId('btn-map-mode-transit');
    var driveBtn = byId('btn-map-mode-drive');
    if (autoBtn) {
      autoBtn.className = (calMapTravelMode === 'auto')
        ? 'cal-map-mode-btn cal-map-mode-btn-active'
        : 'cal-map-mode-btn';
    }
    if (transitBtn) {
      transitBtn.className = (calMapTravelMode === 'transit')
        ? 'cal-map-mode-btn cal-map-mode-btn-active'
        : 'cal-map-mode-btn';
    }
    if (driveBtn) {
      driveBtn.className = (calMapTravelMode === 'drive')
        ? 'cal-map-mode-btn cal-map-mode-btn-active'
        : 'cal-map-mode-btn';
    }
  }

  function setMapTravelMode(mode) {
    var nextMode = (mode === 'transit' || mode === 'drive') ? mode : 'auto';
    var key = calDateKey || getTodayKey();
    var nextCacheKey = key + '|' + nextMode;
    calMapTravelMode = nextMode;
    updateMapModeButtons();
    if (calMapLoadedKey === nextCacheKey && calMapData) {
      renderCalendarMap(calMapData);
      return;
    }
    loadCalendarMap(false);
  }

  function loadCalendarMap(forceRefresh) {
    var key = calDateKey || getTodayKey();
    var mode = calMapTravelMode || 'auto';
    var cacheKey = key + '|' + mode;
    var reqSeq = ++calMapReqSeq;
    var stopsListEl = byId('cal-map-stops-list');
    if (stopsListEl && (forceRefresh || calMapLoadedKey !== cacheKey)) {
      stopsListEl.innerHTML = '<div class="cal-map-empty-row">Loading route map...</div>';
    }
    var q = '/api/calendar/map?date=' + encodeURIComponent(key) +
      (mode !== 'auto' ? ('&mode=' + encodeURIComponent(mode)) : '') +
      (forceRefresh ? '&refresh=1' : '');
    apiGet(q, function (err, data) {
      if (reqSeq !== calMapReqSeq) return;
      if (!err && data) {
        calMapData = data;
        calMapLoadedKey = (data.dateKey || key) + '|' + mode;
        renderCalendarMap(data);
      } else if (stopsListEl) {
        stopsListEl.innerHTML = '<div class="cal-map-empty-row">Unable to load route map. Tap Refresh to retry.</div>';
      }
    });
  }

  function setCalendarViewMode(mode) {
    calViewMode = (mode === 'map') ? 'map' : 'timeline';
    var tBtn = byId('btn-cal-view-timeline');
    var mBtn = byId('btn-cal-view-map');
    var stripEl = byId('cal-allday-strip');
    var tlShell = byId('timeline-shell');
    var mapShell = byId('cal-map-shell');
    if (tBtn) {
      tBtn.className = (calViewMode === 'timeline')
        ? 'mini-nav-btn mini-nav-today mini-nav-sm mini-nav-highlight'
        : 'mini-nav-btn mini-nav-today mini-nav-sm';
    }
    if (mBtn) {
      mBtn.className = (calViewMode === 'map')
        ? 'mini-nav-btn mini-nav-today mini-nav-sm mini-nav-highlight'
        : 'mini-nav-btn mini-nav-today mini-nav-sm';
    }
    if (calViewMode === 'map') {
      if (stripEl) stripEl.className = 'cal-allday-strip hidden';
      if (tlShell) tlShell.className = 'timeline-shell hidden';
      if (mapShell) mapShell.className = 'cal-map-shell';
      updateMapModeButtons();
      var key = calDateKey || getTodayKey();
      var cacheKey = key + '|' + (calMapTravelMode || 'auto');
      if (calMapLoadedKey !== cacheKey || !calMapData) {
        loadCalendarMap(false);
      } else {
        renderCalendarMap(calMapData);
      }
    } else {
      if (mapShell) mapShell.className = 'cal-map-shell hidden';
      if (tlShell) tlShell.className = 'timeline-shell';
      if (stripEl) {
        stripEl.className = calAllDayItems.length > 0 ? 'cal-allday-strip' : 'cal-allday-strip hidden';
      }
      syncCalendarShellHeight();
      if (calendarData) {
        autoScrollCalendar(calendarData, false);
      }
    }
  }

  function autoScrollCalendar(data, force) {
    if (activeTab !== 'calendar') return;
    var shell = byId('timeline-shell');
    if (!shell || !data) return;
    var key = data.dateKey || calDateKey || getTodayKey();
    if (!force && calUserScrolledDates[key]) {
      updateCalNextEvBtn();
      return;
    }

    syncCalendarShellHeight();
    var targetTop = computeCalFocusScrollTop(data);
    isAutoScrollingCal = true;
    lastCalAutoTop = targetTop;
    shell.scrollTop = targetTop;
    calAutoScrolledDate = key;
    if (calScrollReflowTimer) {
      clearTimeout(calScrollReflowTimer);
      calScrollReflowTimer = null;
    }
    if (calScrollReleaseTimer) {
      clearTimeout(calScrollReleaseTimer);
      calScrollReleaseTimer = null;
    }
    calScrollReflowTimer = setTimeout(function () {
      calScrollReflowTimer = null;
      if (activeTab === 'calendar' && shell) {
        shell.scrollTop = targetTop;
      }
    }, 50);
    calScrollReleaseTimer = setTimeout(function () {
      calScrollReleaseTimer = null;
      isAutoScrollingCal = false;
    }, 250);
    updateCalNextEvBtn();
  }

  function updateCalHeaderControls(data) {
    var titleEl = byId('cal-title');
    var isToday = (data && typeof data.isToday === 'boolean') ? data.isToday : true;
    calIsToday = isToday;
    if (titleEl) {
      var staleChip = (data && data.stale && data.staleAt) ? (' &middot; STALE ' + escapeHtml(data.staleAt)) : ((data && data.stale) ? ' &middot; STALE' : '');
      if (isToday) {
        setHtml(titleEl, 'Today&rsquo;s Schedule' + staleChip);
      } else {
        setHtml(titleEl, escapeHtml((data.dateLabel || data.dateKey || calDateKey) + ' Schedule') + staleChip);
      }
    }
    updateCalNextEvBtn();
  }

  function syncCalendarShellHeight() {
    var shell = byId('timeline-shell');
    var stripEl = byId('cal-allday-strip');
    if (!shell) return;
    var hPx;
    if (!stripEl || calAllDayItems.length === 0) {
      hPx = '820px';
    } else {
      var h = stripEl.offsetHeight || 56;
      hPx = Math.max(640, 820 - h - 10) + 'px';
    }
    shell.style.height = hPx;
  }

  function formatDayBriefBulletsHtml(rawText) {
    var src = String(rawText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    var rawLines = src.split('\n');
    var items = [];
    var i;
    var j;
    for (i = 0; i < rawLines.length; i++) {
      var ln = rawLines[i].replace(/^\s+|\s+$/g, '');
      if (!ln) continue;
      if (rawLines.length === 1) {
        var splitSent = ln.replace(/([.!?])\s+(?=[A-Z0-9])/g, '$1\n').split('\n');
        for (j = 0; j < splitSent.length; j++) {
          var part = splitSent[j].replace(/^[-*\u2022]\s*/, '').replace(/^\s+|\s+$/g, '');
          if (part) items.push(part);
        }
      } else {
        var clean = ln.replace(/^[-*\u2022]\s*/, '').replace(/^\s+|\s+$/g, '');
        if (clean) items.push(clean);
      }
    }
    if (items.length === 0) return '';
    var filtered = [];
    for (i = 0; i < items.length; i++) {
      var cand = items[i];
      if (/^no\s+(?:other\s+)?(?:timed\s+|calendar\s+)?events(?:\s+(?:on\s+calendar|scheduled|listed|today|tomorrow))?\.?$/i.test(cand)) continue;
      if (/^nothing\s+else\s+(?:scheduled|on\s+calendar)\.?$/i.test(cand)) continue;
      filtered.push(cand);
    }
    if (filtered.length === 0) {
      filtered.push('Clear schedule');
    }
    var untimedEntries = [];
    var timedEntries = [];
    for (i = 0; i < filtered.length; i++) {
      var itemStr = filtered[i];
      var tm = /^(\d{1,2}:\d{2})(?:\s*[-\u2013\u2014]\s*\d{1,2}:\d{2})?(?:\s*[:\-\u2013\u2014]?\s+)(.+)$/.exec(itemStr);
      var entryTime = '';
      var bodyText = itemStr;
      if (tm) {
        entryTime = tm[1].length === 4 ? ('0' + tm[1]) : tm[1];
        bodyText = tm[2];
      }
      var sepMatch = /^(.*?)\s+(?:[\u2014\u2013\-|])\s+(.+)$/.exec(bodyText);
      var entryTitle = sepMatch ? sepMatch[1].replace(/^\s+|\s+$/g, '') : bodyText;
      var entrySub = sepMatch ? sepMatch[2].replace(/^\s+|\s+$/g, '') : '';
      var parsed = { time: entryTime, title: entryTitle, sub: entrySub };
      if (entryTime) timedEntries.push(parsed);
      else untimedEntries.push(parsed);
    }
    var ordered = untimedEntries.concat(timedEntries);
    var cap = ordered.length > 6 ? 6 : ordered.length;
    var html = '';
    for (i = 0; i < cap; i++) {
      var entry = ordered[i];
      var cls = 'daybrief-item';
      if (i === 0) cls += ' daybrief-item-first';
      if (i === cap - 1) cls += ' daybrief-item-last';
      if (entry.time) {
        html += '<div class="' + cls + '">' +
          '<div class="daybrief-row-head"><span class="daybrief-time-tag">' + escapeHtml(entry.time) + '</span><span>' + escapeHtml(entry.title) + '</span></div>' +
          (entry.sub ? ('<div class="daybrief-ev-sub">' + escapeHtml(entry.sub) + '</div>') : '') +
        '</div>';
      } else {
        html += '<div class="' + cls + '">' +
          '<div class="daybrief-note">' + escapeHtml(entry.title) + '</div>' +
          (entry.sub ? ('<div class="daybrief-ev-sub">' + escapeHtml(entry.sub) + '</div>') : '') +
        '</div>';
      }
    }
    return html;
  }

  function renderLeftDaySummary(ds) {
    var labelEl = byId('left-daybrief-label');
    var iconEl = byId('left-daybrief-muse-icon');
    var metaEl = byId('left-daybrief-meta');
    var bodyEl = byId('left-daybrief-body');
    if (!labelEl || !bodyEl) return;
    if (!ds || !ds.text) {
      if (lastLeftDaySummarySig === 'EMPTY') return;
      lastLeftDaySummarySig = 'EMPTY';
      setHtml(labelEl, 'DAY BRIEF');
      if (iconEl) iconEl.setAttribute('class', 'daybrief-muse-icon hidden');
      if (metaEl) setHtml(metaEl, '--');
      setHtml(bodyEl, 'No schedule summary yet.');
      leftDaySummaryItem = null;
      return;
    }
    var sig = (ds.dateKey || '') + '|' + (ds.dateLabel || '') + '|' + (ds.label || '') + '|' + (ds.source || '') + '|' + (ds.updatedAt || '') + '|' + ds.text;
    if (sig === lastLeftDaySummarySig) return;
    lastLeftDaySummarySig = sig;

    var isMuseBrief = ds.source === 'MUSE';
    var headLabel = String(ds.label || (ds.isTomorrowPreview ? 'TOMORROW' : 'TODAY')).toUpperCase();
    if (ds.dateLabel) {
      headLabel += ' \u00B7 ' + String(ds.dateLabel).toUpperCase();
    }
    setHtml(labelEl, escapeHtml(headLabel));
    if (iconEl) {
      iconEl.setAttribute('class', isMuseBrief ? 'daybrief-muse-icon' : 'daybrief-muse-icon hidden');
    }
    if (metaEl) {
      setHtml(metaEl, escapeHtml(isMuseBrief ? (ds.updatedAt || 'MUSE') : 'CAL'));
    }
    bodyEl.innerHTML = formatDayBriefBulletsHtml(ds.text);
    leftDaySummaryItem = {
      kind: isMuseBrief ? 'muse' : 'calendar',
      source: isMuseBrief ? (ds.isTomorrowPreview ? 'TOMORROW BRIEF' : 'MUSE BRIEF') : 'DAY SUMMARY',
      headline: ds.dateLabel ? (String(ds.label || 'Day') + ' \u00B7 ' + ds.dateLabel) : (ds.dateKey || 'Day Summary'),
      body: String(ds.text),
      message: String(ds.text),
      time: ds.updatedAt ? ('Updated ' + ds.updatedAt) : (isMuseBrief ? 'MUSE' : 'LOCAL'),
      id: '',
      tag: ''
    };
  }

  function renderCalendar(data, forceDraw, forceScroll) {
    if (!data) return;
    var dsSig = data.daySummary ? (data.daySummary.dateKey + '|' + data.daySummary.label + '|' + data.daySummary.source + '|' + data.daySummary.text) : '';
    var calSig = (data.dateKey || '') + '|' + (data.stale ? (data.staleAt || 'S') : '') + '|' + (data.freeGapMins || 0) + '|' + dsSig + '|' + JSON.stringify(data.events || data.today || []);
    if (!forceDraw && calSig === lastCalRenderSig) {
      if (forceScroll) autoScrollCalendar(data, true);
      return;
    }
    lastCalRenderSig = calSig;
    calendarData = data;
    if (data && data.dateKey) {
      calDateKey = data.dateKey;
    }
    updateCalHeaderControls(data);

    var isTodayView = (data && typeof data.isToday === 'boolean') ? data.isToday : true;
    if (isTodayView && data.daySummary) {
      liveDaySummary = data.daySummary;
    }
    if (liveDaySummary) {
      renderLeftDaySummary(liveDaySummary);
    }

    var gapsEl = byId('timeline-gaps');
    var prayersEl = byId('timeline-prayers');
    var eventsEl = byId('timeline-events');
    var freeValEl = byId('cal-free-val');
    var stripEl = byId('cal-allday-strip');
    var allDayListEl = byId('cal-allday-list');
    if (!gapsEl || !prayersEl || !eventsEl) return;

    var startBound = DAY_START_HR * 60;
    var endBound = DAY_END_HR * 60;
    var events = (data && data.events) ? data.events : ((data && data.today) ? data.today : []);
    var isToday = (data && typeof data.isToday === 'boolean') ? data.isToday : true;

    var allDayEvents = [];
    var timedEvents = [];
    var i;
    for (i = 0; i < events.length; i++) {
      if (events[i] && events[i].allDay) {
        allDayEvents.push(events[i]);
      } else if (events[i]) {
        timedEvents.push(events[i]);
      }
    }
    calAllDayItems = allDayEvents;
    calTimedItems = [];

    if (stripEl && allDayListEl) {
      if (allDayEvents.length > 0) {
        var adHtml = '';
        for (i = 0; i < allDayEvents.length; i++) {
          adHtml += '<span class="cal-allday-chip" data-allday-idx="' + i + '">' +
            escapeHtml(allDayEvents[i].title || 'Untitled Event') +
          '</span>';
        }
        allDayListEl.innerHTML = adHtml;
        stripEl.className = (calViewMode === 'map') ? 'cal-allday-strip hidden' : 'cal-allday-strip';
      } else {
        allDayListEl.innerHTML = '';
        stripEl.className = 'cal-allday-strip hidden';
      }
    }
    syncCalendarShellHeight();

    var gaps = computeWindowFreeGaps(timedEvents, startBound, endBound);
    var freeStart = 8 * 60;
    var freeEnd = 23 * 60;
    if (isToday) {
      var nowFree = getServerNow();
      var nowFreeMins = nowFree.getHours() * 60 + nowFree.getMinutes();
      if (nowFreeMins > freeStart) freeStart = Math.min(freeEnd, nowFreeMins);
    }
    var freeLeftGaps = computeWindowFreeGaps(timedEvents, freeStart, freeEnd);
    var totalFree = 0;
    for (i = 0; i < freeLeftGaps.length; i++) {
      if (freeLeftGaps[i].mins >= 15) totalFree += freeLeftGaps[i].mins;
    }
    if (freeValEl) {
      setHtml(freeValEl, formatDurationShort(totalFree));
    }

    var prayerHtml = '';
    var nowP = getServerNow();
    var nextInfo = isToday ? findNextPrayerInfo(nowP) : null;
    var curInfo = isToday ? findCurrentPrayerInfo(nowP) : null;
    var nextPName = nextInfo && nextInfo.prayer ? nextInfo.prayer.name : '';
    var curPName = (curInfo && curInfo.isCurrent && curInfo.prayer) ? curInfo.prayer.name : '';
    if (prayerData && prayerData.prayers) {
      for (i = 0; i < prayerData.prayers.length; i++) {
        var pr = prayerData.prayers[i];
        if (!pr || !pr.obligatory) continue;
        var pm = parseHHMMToMins(pr.athan);
        if (pm < startBound || pm > endBound) continue;
        var py = Math.round(((pm - startBound) / 60) * HOUR_PX);
        var isCurP = isToday && curPName && pr.name === curPName;
        var isNextP = isToday && !isCurP && nextPName && pr.name === nextPName;
        var tagCls = isCurP ? 'pm-tag pm-tag-current' : (isNextP ? 'pm-tag pm-tag-next' : 'pm-tag');
        var tagText = escapeHtml(pr.name.toUpperCase() + ' ' + pr.athan);
        prayerHtml += '<div class="prayer-marker" style="top: ' + py + 'px;">' +
          '<div class="pm-dash"></div>' +
          '<span class="' + tagCls + '">' + tagText + '</span>' +
        '</div>';
      }
    }
    prayersEl.innerHTML = prayerHtml;

    if (timedEvents.length === 0) {
      var nextTxt = allDayEvents.length > 0
        ? (isToday ? 'No timed events today \u2014 full timeline open for deep work.' : ('No timed events on ' + escapeHtml((data && (data.dateLabel || data.dateKey)) || 'this day') + '.'))
        : 'All day open for focused study and deep work.';
      if (isToday && data && data.nextUpcoming && data.nextUpcoming.title) {
        nextTxt = 'Next: ' + escapeHtml(data.nextUpcoming.dateLabel) + ' \u00B7 ' +
          escapeHtml(data.nextUpcoming.time || '') + ' ' + escapeHtml(data.nextUpcoming.title);
      }
      var maxQuietTop = (DAY_END_HR - DAY_START_HR) * HOUR_PX - 150;
      var quietTop;
      if (isToday) {
        var nowQ = getServerNow();
        var nowYM = nowQ.getHours() * 60 + nowQ.getMinutes();
        var nowYPx = Math.round(((nowYM - startBound) / 60) * HOUR_PX);
        quietTop = nowYPx + 34;
        if (quietTop > maxQuietTop) {
          quietTop = Math.max(20, nowYPx - 140);
        }
      } else {
        quietTop = Math.min(maxQuietTop, computeCalFocusScrollTop(data) + 28);
      }
      var quietTitle = allDayEvents.length > 0
        ? 'All-day schedule above'
        : (isToday ? 'No events scheduled today' : ('No events on ' + escapeHtml((data && (data.dateLabel || data.dateKey)) || 'this day')));
      gapsEl.innerHTML = '';
      eventsEl.innerHTML = '<div class="quiet-day-card" style="top: ' + quietTop + 'px;">' +
        '<div class="quiet-day-title">' + quietTitle + '</div>' +
        '<div class="quiet-day-sub">' + nextTxt + '</div>' +
      '</div>';
      updateTimelineNow();
      autoScrollCalendar(data, Boolean(forceScroll));
      return;
    }

    gapsEl.innerHTML = '';

    var laid = layoutOverlappingEvents(timedEvents, startBound, endBound);
    var evHtml = '';
    for (i = 0; i < laid.length; i++) {
      var it = laid[i];
      var ev = it.ev;
      calTimedItems.push(ev);
      var topPx = Math.round(((it.s - startBound) / 60) * HOUR_PX);
      var heightPx = Math.max(38, Math.round(((it.e - it.s) / 60) * HOUR_PX));
      var laneW = Math.floor((CAL_TOTAL_WIDTH - (it.laneCount - 1) * CAL_LANE_GAP) / it.laneCount);
      var leftPx = CAL_BASE_LEFT + it.lane * (laneW + CAL_LANE_GAP);

      var evCls = 'cal-event';
      if (isToday && ev.isActive) {
        evCls += ' cal-event-active';
      } else if (/break|lunch|rest/i.test(String(ev.title || ''))) {
        evCls += ' cal-event-muted';
      } else if (it.laneCount >= 2 && it.lane % 2 === 1) {
        evCls += ' cal-event-overlap-alt';
      }
      if (heightPx < 58) evCls += ' cal-event-compact';
      if (it.laneCount >= 2) evCls += ' cal-event-narrow';

      var metaParts = [ev.time + (ev.endTime ? ' \u2013 ' + ev.endTime : '')];
      if (ev.location) metaParts.push(ev.location);
      var metaHtml = heightPx >= 64 ? ('<div class="ev-meta">' + escapeHtml(metaParts.join(' \u00B7 ')) + '</div>') : '';
      var durText = ev.durationMins ? (ev.durationMins + 'm') : '';

      evHtml += '<div class="' + evCls + '" data-timed-idx="' + i + '" style="top: ' + topPx + 'px; height: ' + heightPx + 'px; left: ' + leftPx + 'px; width: ' + laneW + 'px;">' +
        '<div class="ev-table">' +
          '<div class="ev-left">' +
            '<div class="ev-title">' + escapeHtml(ev.title) + '</div>' +
            metaHtml +
          '</div>' +
          '<div class="ev-right">' + escapeHtml(durText) + '</div>' +
        '</div>' +
      '</div>';
    }
    eventsEl.innerHTML = evHtml;
    updateTimelineNow();
    autoScrollCalendar(data, Boolean(forceScroll));
  }

  function updateTimelineNow() {
    var nowEl = byId('timeline-now');
    var labelEl = byId('timeline-now-label');
    if (!nowEl || !labelEl) return;
    if (!calIsToday) {
      nowEl.className = 'timeline-now hidden';
      return;
    }
    var now = getServerNow();
    var nowMins = now.getHours() * 60 + now.getMinutes();
    var startBound = DAY_START_HR * 60;
    var endBound = DAY_END_HR * 60;
    if (nowMins < startBound || nowMins > endBound) {
      nowEl.className = 'timeline-now hidden';
      return;
    }
    var y = Math.round(((nowMins - startBound) / 60) * HOUR_PX);
    var maxNowY = (DAY_END_HR - DAY_START_HR) * HOUR_PX - 16;
    if (y > maxNowY) y = maxNowY;
    nowEl.style.top = y + 'px';
    labelEl.innerHTML = 'NOW ' + pad2(now.getHours()) + ':' + pad2(now.getMinutes());
    nowEl.className = 'timeline-now';
  }

  /* --- SCREEN 4: Full 24-Hour Screen Time Graph (No Limits) --- */
  function buildAllTwentyFourHours(rawGraph) {
    var map = {};
    var i;
    if (rawGraph && rawGraph.length) {
      for (i = 0; i < rawGraph.length; i++) {
        var b = rawGraph[i];
        var hNum = parseInt(String(b.hour || '').slice(0, 2), 10);
        if (isNaN(hNum) || hNum < 0 || hNum > 23) continue;
        map[hNum] = b;
      }
    }
    var out = [];
    for (i = 0; i < 24; i++) {
      var found = map[i];
      out.push({
        hour: i,
        label: pad2(i),
        laptopMinutes: found ? (found.laptopMinutes || 0) : 0,
        phoneMinutes: found ? (found.phoneMinutes || 0) : 0
      });
    }
    return out;
  }

  function renderHorizontalBars(containerId, items, totalMins, isPhone, isToday) {
    var el = byId(containerId);
    if (!el) return;
    if (!items || items.length === 0) {
      var emptyMsg;
      if (isPhone) {
        emptyMsg = isToday ? 'No phone or tablet usage synced today.' : 'No phone or tablet usage recorded.';
      } else {
        emptyMsg = isToday ? 'No laptop data yet.' : 'No laptop usage recorded.';
      }
      el.innerHTML = '<div class="st-empty-note">' + emptyMsg + '</div>';
      return;
    }
    var denom = totalMins > 0 ? totalMins : 0;
    var i;
    for (i = 0; i < items.length; i++) {
      var m = items[i].minutes || 0;
      if (m > denom) denom = m;
    }
    if (denom <= 0) denom = 1;

    var html = '';
    var fillCls = isPhone ? 'st-hbar-fill-phone' : 'st-hbar-fill-laptop';
    var count = items.length > 5 ? 5 : items.length;
    for (i = 0; i < count; i++) {
      var item = items[i];
      var mins = (typeof item.minutes === 'number') ? item.minutes : 0;
      var pct = Math.max(mins > 0 ? 4 : 0, Math.min(100, Math.round((mins / denom) * 100)));
      var valTxt = (typeof item.minutes === 'number') ? formatDurationCompact(mins) : '--';
      var rowCls = (i === count - 1) ? 'st-hbar-row st-hbar-row-last' : 'st-hbar-row';
      html += '<div class="' + rowCls + '">' +
        '<div class="st-hbar-name">' + escapeHtml(item.name || item.label || 'App') + '</div>' +
        '<div class="st-hbar-track-cell">' +
          '<div class="st-hbar-track">' +
            '<div class="' + fillCls + '" style="width: ' + pct + '%;"></div>' +
          '</div>' +
        '</div>' +
        '<div class="st-hbar-val">' + escapeHtml(valTxt) + '</div>' +
      '</div>';
    }
    el.innerHTML = html;
  }

  function updateStHeaderControls(data) {
    var todayBtn = byId('btn-st-today');
    var nextBtn = byId('btn-st-next');
    var totalLabel = byId('st-total-label');
    var isToday = (data && typeof data.isToday === 'boolean') ? data.isToday : true;
    stIsToday = isToday;
    if (data && data.dateKey) {
      stDateKey = data.dateKey;
    }
    if (todayBtn) {
      todayBtn.className = isToday
        ? 'mini-nav-btn mini-nav-today mini-nav-sm'
        : 'mini-nav-btn mini-nav-today mini-nav-sm mini-nav-highlight';
    }
    if (nextBtn) {
      nextBtn.disabled = isToday || (stDateKey >= getTodayKey());
    }
    if (totalLabel) {
      if (isToday) {
        totalLabel.innerHTML = 'TOTAL TODAY';
      } else {
        totalLabel.innerHTML = escapeHtml('TOTAL \u00B7 ' + String(data.dateLabel || data.dateKey || '').toUpperCase());
      }
    }
  }

  function renderScreenTimeNote(note, data) {
    var labelEl = byId('st-note-label');
    var iconEl = byId('st-note-muse-icon');
    var metaEl = byId('st-note-meta');
    var bodyEl = byId('st-note-body');
    if (!labelEl || !bodyEl) return;
    if (!note || !note.text) {
      setHtml(labelEl, 'SCREEN TIME SUMMARY');
      if (iconEl) iconEl.setAttribute('class', 'st-note-muse-icon hidden');
      if (metaEl) setHtml(metaEl, '--');
      setHtml(bodyEl, 'No screen time summary yet.');
      stNoteModalItem = null;
      return;
    }
    var isMuseNote = note.source === 'MUSE';
    setHtml(labelEl, isMuseNote ? 'MUSE \u00B7 SCREEN TIME' : 'SCREEN TIME SUMMARY');
    if (iconEl) {
      iconEl.setAttribute('class', isMuseNote ? 'st-note-muse-icon' : 'st-note-muse-icon hidden');
    }
    if (metaEl) {
      setHtml(metaEl, escapeHtml(isMuseNote ? (note.updatedAt || 'MUSE') : 'LOCAL'));
    }
    bodyEl.innerHTML = escapeHtml(String(note.text), true).replace(/\r?\n/g, '<br>');
    stNoteModalItem = {
      kind: isMuseNote ? 'muse' : 'calendar',
      source: isMuseNote ? 'MUSE \u00B7 SCREEN TIME' : 'SCREEN TIME SUMMARY',
      headline: (data && data.dateLabel ? data.dateLabel : (data && data.dateKey ? data.dateKey : 'Today')) + ' Screen Time',
      body: String(note.text),
      message: String(note.text),
      time: note.updatedAt ? ('Updated ' + note.updatedAt) : (isMuseNote ? 'MUSE' : 'LOCAL'),
      id: '',
      tag: ''
    };
  }

  function renderScreenTime(data) {
    if (!data) return;
    var wb = data.weekBaseline || null;
    var wbSig = wb ? (wb.daysCount + '|' + wb.avgTotalMinutes + '|' + wb.deltaPct) : '';
    var noteSig = data.screenTimeNote ? (data.screenTimeNote.source + '|' + data.screenTimeNote.updatedAt + '|' + data.screenTimeNote.text) : '';
    var stSig = (data.dateKey || '') + '|' + (data.laptop ? data.laptop.todayFocusMinutes : 0) + '|' + (data.phone ? data.phone.totalMinutes : -1) + '|' + wbSig + '|' + noteSig + '|' + JSON.stringify(data.hourlyGraph || []);
    if (stSig === lastStRenderSig) return;
    lastStRenderSig = stSig;
    updateStHeaderControls(data);

    var aw = data.activityWatch || {};
    var lap = data.laptop || {};
    var phone = data.mobile || data.phone || data.phoneScreenTime || null;
    var isToday = stIsToday;

    var laptopMins = (lap.source === 'StayFree' && typeof lap.todayFocusMinutes === 'number')
      ? lap.todayFocusMinutes
      : ((aw.available && typeof aw.totalMinutes === 'number')
        ? aw.totalMinutes
        : (lap.todayFocusMinutes || 0));
    var phoneMins = (phone && typeof phone.totalMinutes === 'number') ? phone.totalMinutes : 0;
    var totalMins = laptopMins + phoneMins;

    var totalEl = byId('st-total-val');
    var avgEl = byId('st-total-avg');
    var lapEl = byId('st-laptop-val');
    var phEl = byId('st-phone-val');
    if (totalEl) totalEl.innerHTML = escapeHtml(formatDurationCompact(totalMins));
    if (avgEl) {
      if (wb && wb.daysCount > 0 && typeof wb.avgTotalMinutes === 'number') {
        var sign = (typeof wb.deltaPct === 'number') ? (' (' + (wb.deltaPct > 0 ? '+' : '') + wb.deltaPct + '%)') : '';
        setHtml(avgEl, escapeHtml(wb.daysCount + 'd avg: ' + formatDurationCompact(wb.avgTotalMinutes) + sign));
        setClass(avgEl, 'st-card-sub');
      } else {
        setHtml(avgEl, '');
        setClass(avgEl, 'st-card-sub hidden');
      }
    }
    if (lapEl) lapEl.innerHTML = escapeHtml(formatDurationCompact(laptopMins));
    if (phEl) phEl.innerHTML = phone ? escapeHtml(formatDurationCompact(phoneMins)) : '--';

    var cols = buildAllTwentyFourHours(data.hourlyGraph || []);
    var colW = 35;
    var barOffset = 5;
    var barsHtml = '';
    var axisHtml = '';
    var i;
    for (i = 0; i < cols.length; i++) {
      var c = cols[i];
      var lMin = Math.max(0, c.laptopMinutes || 0);
      var pMin = Math.max(0, c.phoneMinutes || 0);
      var lPx = Math.round((lMin / 60) * ST_CHART_HEIGHT_PX);
      var pPx = Math.round((pMin / 60) * ST_CHART_HEIGHT_PX);
      if (lMin > 0 && lPx < 5) lPx = 5;
      if (pMin > 0 && pPx < 5) pPx = 5;
      if (lPx + pPx > ST_CHART_HEIGHT_PX) {
        var scale = ST_CHART_HEIGHT_PX / (lPx + pPx);
        lPx = Math.floor(lPx * scale);
        pPx = Math.floor(pPx * scale);
      }
      var leftPx = i * colW + barOffset;
      if (lPx > 0) {
        barsHtml += '<div class="st-seg-laptop" style="left: ' + leftPx + 'px; bottom: 0px; height: ' + lPx + 'px;"></div>';
      }
      if (pPx > 0) {
        barsHtml += '<div class="st-seg-phone" style="left: ' + leftPx + 'px; bottom: ' + lPx + 'px; height: ' + pPx + 'px;"></div>';
      }
      if (i % 2 === 0) {
        var tickLeft = i * colW + 1;
        axisHtml += '<span class="st-axis-tick" style="left: ' + tickLeft + 'px;">' + escapeHtml(c.label) + '</span>';
      }
    }

    var barsEl = byId('st-chart-bars');
    var axisEl = byId('st-chart-axis');
    if (barsEl) barsEl.innerHTML = barsHtml;
    if (axisEl) axisEl.innerHTML = axisHtml;

    var lapItems = (lap.topApps && lap.topApps.length > 0)
      ? lap.topApps
      : ((aw.available && aw.topApps && aw.topApps.length > 0) ? aw.topApps : (lap.todayBreakdown || []));
    var phItems = (phone && phone.topApps) ? phone.topApps : [];

    var lapTotEl = byId('st-laptop-cat-total');
    var phTotEl = byId('st-phone-app-total');
    if (lapTotEl) lapTotEl.innerHTML = escapeHtml(formatDurationCompact(laptopMins));
    if (phTotEl) phTotEl.innerHTML = phone ? escapeHtml(formatDurationCompact(phoneMins)) : '--';

    renderHorizontalBars('st-laptop-bars', lapItems, laptopMins, false, isToday);
    renderHorizontalBars('st-phone-bars', phItems, phoneMins, true, isToday);
    renderScreenTimeNote(data.screenTimeNote || null, data);
  }

  function loadCalendar(forceRefresh, forceScroll) {
    var key = calDateKey || getTodayKey();
    var reqSeq = ++calReqSeq;
    var q = '/api/calendar?date=' + encodeURIComponent(key) + (forceRefresh ? '&refresh=1' : '');
    var btn = byId('btn-cal-refresh');
    if (forceRefresh && btn) btn.innerHTML = 'Syncing...';
    apiGet(q, function (err, data) {
      if (reqSeq !== calReqSeq) return;
      if (calRefreshErrTimer) {
        clearTimeout(calRefreshErrTimer);
        calRefreshErrTimer = null;
      }
      if (!err && data) {
        if (forceRefresh && btn) btn.innerHTML = '&#8635; Refresh';
        renderCalendar(data, Boolean(forceRefresh || forceScroll), Boolean(forceScroll));
      } else {
        calDateKey = (calendarData && calendarData.dateKey) || getTodayKey();
        updateCalNextEvBtn();
        if (btn) {
          btn.innerHTML = '&#8635; Retry';
          calRefreshErrTimer = setTimeout(function () {
            calRefreshErrTimer = null;
            var curBtn = byId('btn-cal-refresh');
            if (curBtn) curBtn.innerHTML = '&#8635; Refresh';
          }, 3000);
        }
      }
    });
  }

  function loadPrayers() {
    apiGet('/api/prayer-times', function (err, data) {
      if (!err && data) renderPrayers(data);
    });
  }

  function loadWeather() {
    apiGet('/api/weather', function (err, data) {
      if (!err && data) renderWeather(data);
    });
  }

  function loadActivity() {
    apiGet('/api/activity', function (err, data) {
      if (!err && data) renderActivity(data);
    });
  }

  function loadBrief(query) {
    apiGet('/api/brief' + (query || ''), function (err, data) {
      if (!err && data) renderBriefFeed(data);
    });
  }

  function loadScreenTime() {
    var key = stDateKey || getTodayKey();
    var reqSeq = ++stReqSeq;
    apiGet('/api/screentime?date=' + encodeURIComponent(key), function (err, data) {
      if (reqSeq !== stReqSeq) return;
      if (!err && data) renderScreenTime(data);
    });
  }

  function bindEvents() {
    var tabIds = ['agent', 'calendar', 'prayer', 'screentime'];
    var i;
    for (i = 0; i < tabIds.length; i++) {
      (function (name) {
        var el = byId('tab-' + name);
        if (el) {
          el.addEventListener('click', function () {
            switchTab(name);
          });
        }
      })(tabIds[i]);
    }

    var homeBtn = byId('btn-home');
    if (homeBtn) {
      homeBtn.addEventListener('click', function () {
        if (window.parent && window.parent !== window) {
          try { window.parent.postMessage('EXIT_TO_HOME', '*'); } catch (e) {}
        } else {
          switchTab('agent');
        }
      });
    }

    var ioLedsBtn = byId('io-leds');
    if (ioLedsBtn) {
      ioLedsBtn.addEventListener('click', function () {
        loadActivity();
        openHealthModal();
      });
    }

    var healthBtn = byId('btn-health');
    if (healthBtn) {
      healthBtn.addEventListener('click', function () {
        loadActivity();
        openHealthModal();
      });
    }

    var boardPrev = byId('btn-board-prev');
    if (boardPrev) {
      boardPrev.addEventListener('click', function () {
        if (boardPage > 0) {
          boardPage -= 1;
          renderBoardPage();
        }
      });
    }

    var boardNext = byId('btn-board-next');
    if (boardNext) {
      boardNext.addEventListener('click', function () {
        var totalPages = boardItems.length > 0 ? Math.ceil(boardItems.length / PAGE_SIZE) : 1;
        if (boardPage < totalPages - 1) {
          boardPage += 1;
          renderBoardPage();
        }
      });
    }

    function handleBoardContainerClick(container) {
      if (!container) return;
      container.addEventListener('click', function (evt) {
        var e = evt || window.event;
        var node = e.target || e.srcElement;
        var foundId = '';
        while (node && node !== container) {
          if (node.getAttribute) {
            if (node.getAttribute('data-open-waiting-agents') === '1') {
              openWaitingAgentsModal();
              return;
            }
            var dismissId = node.getAttribute('data-dismiss-id');
            if (dismissId) {
              dismissBoardItem(dismissId);
              return;
            }
            if (!foundId) {
              foundId = node.getAttribute('data-item-id') || '';
            }
          }
          node = node.parentNode;
        }
        if (foundId && boardItemsById[foundId]) {
          openAlertModal(boardItemsById[foundId]);
        }
      });
    }
    handleBoardContainerClick(byId('ab-agent-banner'));
    handleBoardContainerClick(byId('ab-sections-wrap'));

    var filteredBtn = byId('btn-board-filtered');
    if (filteredBtn) {
      filteredBtn.addEventListener('click', openFilteredModal);
    }

    var focusRow = byId('work-focus-row');
    if (focusRow) {
      focusRow.addEventListener('click', function () {
        if (lastFocusBriefItem && lastFocusBriefItem.body) {
          openAlertModal(lastFocusBriefItem);
        }
      });
    }

    var amBody = byId('am-body');
    if (amBody) {
      amBody.addEventListener('click', function (evt) {
        var e = evt || window.event;
        var node = e.target || e.srcElement;
        while (node && node !== amBody) {
          if (node.getAttribute) {
            var dismissId = node.getAttribute('data-dismiss-id');
            if (dismissId) {
              dismissBoardItem(dismissId);
              if (expandedAlertItem && expandedAlertItem.source === 'ANTIGRAVITY \u00B7 WAITING') {
                openWaitingAgentsModal();
              }
              return;
            }
            var restoreId = node.getAttribute('data-restore-id');
            if (restoreId) {
              var keepFlag = node.getAttribute('data-always-keep') === '1';
              restoreFilteredItem(restoreId, keepFlag);
              return;
            }
            var dismissFilteredId = node.getAttribute('data-dismiss-filtered-id');
            if (dismissFilteredId) {
              dismissFilteredItem(dismissFilteredId);
              return;
            }
            if (node.getAttribute('data-clear-filtered') === '1') {
              clearAllFilteredItems();
              return;
            }
          }
          node = node.parentNode;
        }
      });
    }

    var amClearFiltered = byId('btn-am-clear-filtered');
    if (amClearFiltered) {
      amClearFiltered.addEventListener('click', clearAllFilteredItems);
    }

    var amCloseTop = byId('btn-am-close');
    if (amCloseTop) {
      amCloseTop.addEventListener('click', closeAlertModal);
    }

    var amMuteGc = byId('btn-am-mute-gc');
    if (amMuteGc) {
      amMuteGc.addEventListener('click', function () {
        var target = expandedAlertItem;
        closeAlertModal();
        if (target) {
          var gcJid = extractGroupJid(target);
          var dismissId = String(target.id || target.tag || '');
          if (gcJid) muteGroupChat(gcJid, dismissId);
        }
      });
    }

    var amDone = byId('btn-am-done');
    if (amDone) {
      amDone.addEventListener('click', function () {
        var target = expandedAlertItem;
        closeAlertModal();
        if (target) {
          var dismissId = String(target.id || target.tag || '');
          if (dismissId) dismissBoardItem(dismissId);
        }
      });
    }

    var amBackdrop = byId('alert-modal');
    if (amBackdrop) {
      amBackdrop.addEventListener('click', function (evt) {
        var e = evt || window.event;
        var target = e.target || e.srcElement;
        if (target === amBackdrop) {
          closeAlertModal();
        }
      });
    }

    var refreshBtn = byId('btn-brief-refresh');
    if (refreshBtn) {
      refreshBtn.addEventListener('click', function () {
        resetClearConfirm();
        if (refreshCooldownTimer) {
          clearTimeout(refreshCooldownTimer);
          refreshCooldownTimer = null;
        }
        var labelSpan = refreshBtn.getElementsByTagName('span')[0];
        if (labelSpan) labelSpan.innerHTML = 'Syncing...';
        refreshBtn.disabled = true;
        boardPage = 0;
        boostLivePolling();
        apiPost('/api/brief', { action: 'refresh_wa' }, function (err, data) {
          refreshBtn.disabled = false;
          if (labelSpan) {
            var cdSec = (!err && data && data.cooldownSec) ? Math.max(0, Math.round(Number(data.cooldownSec) || 0)) : 0;
            labelSpan.innerHTML = cdSec > 0 ? escapeHtml('Wait ' + cdSec + 's') : 'Refresh';
            if (cdSec > 0) {
              refreshCooldownTimer = setTimeout(function () {
                refreshCooldownTimer = null;
                if (labelSpan) labelSpan.innerHTML = 'Refresh';
              }, 2500);
            }
          }
          if (!err && data) {
            renderBriefFeed(data);
          }
        });
      });
    }

    var clearBtn = byId('btn-brief-clear');
    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        if (!boardItems || boardItems.length === 0) {
          resetClearConfirm();
          return;
        }
        if (!clearConfirmActive) {
          clearConfirmActive = true;
          clearConfirmArmedAtMs = new Date().getTime();
          clearBtn.innerHTML = 'Confirm?';
          clearConfirmTimer = setTimeout(resetClearConfirm, 4000);
          return;
        }
        if ((new Date().getTime() - clearConfirmArmedAtMs) < 400) {
          return;
        }
        resetClearConfirm();
        clearedAtMs = new Date().getTime();
        boardItems = [];
        boardPage = 0;
        boostLivePolling();
        renderBoardPage();
        apiPost('/api/brief', { action: 'clear' }, function (err, data) {
          if (!err && data) {
            renderBriefFeed(data);
          }
        });
      });
    }

    var calAllDayList = byId('cal-allday-list');
    if (calAllDayList) {
      calAllDayList.addEventListener('click', function (evt) {
        var e = evt || window.event;
        var node = e.target || e.srcElement;
        while (node && node !== calAllDayList) {
          if (node.getAttribute) {
            var idxStr = node.getAttribute('data-allday-idx');
            if (idxStr !== null && idxStr !== '') {
              var idx = parseInt(idxStr, 10);
              var ev = (!isNaN(idx) && calAllDayItems[idx]) ? calAllDayItems[idx] : null;
              if (ev) {
                var loc = ev.location ? String(ev.location) : '';
                openAlertModal({
                  kind: 'calendar',
                  source: 'ALL DAY',
                  headline: ev.title || 'All-day event',
                  body: loc,
                  message: ev.title || 'All-day event',
                  time: 'ALL DAY',
                  id: '',
                  tag: ''
                });
              }
              return;
            }
          }
          node = node.parentNode;
        }
      });
    }

    var calTimelineEvents = byId('timeline-events');
    if (calTimelineEvents) {
      calTimelineEvents.addEventListener('click', function (evt) {
        var e = evt || window.event;
        var node = e.target || e.srcElement;
        while (node && node !== calTimelineEvents) {
          if (node.getAttribute) {
            var tidxStr = node.getAttribute('data-timed-idx');
            if (tidxStr !== null && tidxStr !== '') {
              var tidx = parseInt(tidxStr, 10);
              var tev = (!isNaN(tidx) && calTimedItems[tidx]) ? calTimedItems[tidx] : null;
              if (tev) {
                var tRange = String(tev.time || '--:--') + (tev.endTime ? (' \u2013 ' + tev.endTime) : '');
                var dLabel = (calendarData && calendarData.dateLabel) ? (' \u00B7 ' + calendarData.dateLabel) : '';
                var rows = [
                  ['Time', tRange + dLabel],
                  ['Duration', tev.durationMins ? formatDurationCompact(tev.durationMins) : '--']
                ];
                if (tev.location) rows.push(['Location', String(tev.location)]);
                var rHtml = '';
                var ri;
                for (ri = 0; ri < rows.length; ri++) {
                  var rCls = (ri === rows.length - 1) ? 'health-row health-row-last' : 'health-row';
                  rHtml += '<div class="' + rCls + '">' +
                    '<div class="health-key">' + escapeHtml(rows[ri][0]) + '</div>' +
                    '<div class="health-val">' + escapeHtml(rows[ri][1]) + '</div>' +
                  '</div>';
                }
                openAlertModal({
                  kind: 'calendar',
                  source: 'EVENT',
                  headline: tev.title || 'Scheduled event',
                  body: '',
                  message: '',
                  time: tRange,
                  id: '',
                  tag: ''
                }, rHtml);
              }
              return;
            }
          }
          node = node.parentNode;
        }
      });
    }

    var leftDayBriefCard = byId('left-daybrief-card');
    if (leftDayBriefCard) {
      leftDayBriefCard.addEventListener('click', function () {
        if (leftDaySummaryItem) openAlertModal(leftDaySummaryItem);
      });
    }

    function openMapStopModal(st) {
      if (!st) return;
      var tRange = String(st.time || '--:--') + (st.endTime ? (' \u2013 ' + st.endTime) : '');
      var dLabel = (calMapData && calMapData.dateLabel) ? (' \u00B7 ' + calMapData.dateLabel) : '';
      var rows = [
        ['Time', tRange + dLabel],
        ['Duration', st.durationMins ? formatDurationCompact(st.durationMins) : '--']
      ];
      if (st.placeLabel) rows.push(['Place', String(st.placeLabel)]);
      if (st.location && String(st.location) !== String(st.placeLabel || '')) {
        rows.push(['Location', String(st.location)]);
      }
      if (st.route && st.route.durationMins > 0) {
        var rLbl = st.route.durationMins + 'm' + (st.route.summary ? (' \u00B7 ' + st.route.summary) : '') +
          (st.route.distanceKm ? (' (' + st.route.distanceKm.toFixed(1) + ' km)') : '');
        rows.push(['Transit', rLbl]);
      } else if (st.legKm && st.legKm > 0) {
        rows.push(['Leg', st.legKm.toFixed(1) + ' km from previous stop']);
      }
      if (st.isCurrentLocation) {
        rows.push(['Source', 'Muse live location']);
      } else if (st.source === 'gemini' || st.inferred) {
        rows.push(['Source', 'Gemini estimate (verify venue)']);
      } else if (st.source === 'muse') {
        rows.push(['Source', 'Muse override']);
      } else if (st.source === 'saved') {
        rows.push(['Source', 'Saved place']);
      }
      var rHtml = '';
      var ri;
      for (ri = 0; ri < rows.length; ri++) {
        var rCls = (ri === rows.length - 1) ? 'health-row health-row-last' : 'health-row';
        rHtml += '<div class="' + rCls + '">' +
          '<div class="health-key">' + escapeHtml(rows[ri][0]) + '</div>' +
          '<div class="health-val">' + escapeHtml(rows[ri][1]) + '</div>' +
        '</div>';
      }
      openAlertModal({
        kind: 'calendar',
        source: st.isCurrentLocation ? 'CURRENT LOCATION' : (st.num ? ('STOP ' + st.num) : 'EVENT'),
        headline: st.title || 'Scheduled event',
        body: '',
        message: '',
        time: tRange,
        id: '',
        tag: ''
      }, rHtml);
    }

    function handleMapStopClick(container) {
      if (!container) return;
      container.addEventListener('click', function (evt) {
        var e = evt || window.event;
        var node = e.target || e.srcElement;
        while (node && node !== container) {
          if (node.getAttribute) {
            var sIdxStr = node.getAttribute('data-map-stop-idx');
            if (sIdxStr !== null && sIdxStr !== '') {
              var sIdx = parseInt(sIdxStr, 10);
              if (!isNaN(sIdx) && calMapStopsList[sIdx]) openMapStopModal(calMapStopsList[sIdx]);
              return;
            }
            var uIdxStr = node.getAttribute('data-map-unloc-idx');
            if (uIdxStr !== null && uIdxStr !== '') {
              var uIdx = parseInt(uIdxStr, 10);
              if (!isNaN(uIdx) && calMapUnlocList[uIdx]) openMapStopModal(calMapUnlocList[uIdx]);
              return;
            }
          }
          node = node.parentNode;
        }
      });
    }
    handleMapStopClick(byId('cal-map-svg-wrap'));
    handleMapStopClick(byId('cal-map-stops-list'));
    handleMapStopClick(byId('cal-map-unloc-list'));

    var calViewTlBtn = byId('btn-cal-view-timeline');
    if (calViewTlBtn) {
      calViewTlBtn.addEventListener('click', function () {
        setCalendarViewMode('timeline');
      });
    }

    var calViewMapBtn = byId('btn-cal-view-map');
    if (calViewMapBtn) {
      calViewMapBtn.addEventListener('click', function () {
        setCalendarViewMode('map');
      });
    }

    var mapModeAutoBtn = byId('btn-map-mode-auto');
    if (mapModeAutoBtn) {
      mapModeAutoBtn.addEventListener('click', function () {
        setMapTravelMode('auto');
      });
    }

    var mapModeTransitBtn = byId('btn-map-mode-transit');
    if (mapModeTransitBtn) {
      mapModeTransitBtn.addEventListener('click', function () {
        setMapTravelMode('transit');
      });
    }

    var mapModeDriveBtn = byId('btn-map-mode-drive');
    if (mapModeDriveBtn) {
      mapModeDriveBtn.addEventListener('click', function () {
        setMapTravelMode('drive');
      });
    }

    function shiftCalendarDay(deltaDays) {
      var target = shiftDateKey(calDateKey || getTodayKey(), deltaDays);
      delete calUserScrolledDates[target];
      calDateKey = target;
      calAutoScrolledDate = '';
      loadCalendar(false, true);
      if (calViewMode === 'map') loadCalendarMap(false);
    }

    var calPrevBtn = byId('btn-cal-prev');
    if (calPrevBtn) {
      calPrevBtn.addEventListener('click', function () {
        shiftCalendarDay(-1);
      });
    }

    var calNextBtn = byId('btn-cal-next');
    if (calNextBtn) {
      calNextBtn.addEventListener('click', function () {
        shiftCalendarDay(1);
      });
    }

    var calNextEv = byId('btn-cal-next-ev');
    if (calNextEv) {
      calNextEv.addEventListener('click', function () {
        var today = getTodayKey();
        delete calUserScrolledDates[today];
        calAutoScrolledDate = '';
        if (calDateKey !== today || !calIsToday) {
          calDateKey = today;
          loadCalendar(false, true);
          if (calViewMode === 'map') loadCalendarMap(false);
          updateCalNextEvBtn();
          return;
        }
        var nowMins = getEffectiveNowMins(calendarData);
        var evs = (calendarData && (calendarData.events || calendarData.today)) || [];
        var hasRemainingToday = false;
        var k;
        for (k = 0; k < evs.length; k++) {
          if (evs[k] && !evs[k].allDay && Number(evs[k].endMins || 0) > nowMins) {
            hasRemainingToday = true;
            break;
          }
        }
        if (!hasRemainingToday && calendarData && calendarData.nextUpcoming && calendarData.nextUpcoming.dateKey) {
          var nextKey = String(calendarData.nextUpcoming.dateKey);
          delete calUserScrolledDates[nextKey];
          calDateKey = nextKey;
          loadCalendar(false, true);
          if (calViewMode === 'map') loadCalendarMap(false);
        } else if (calendarData) {
          autoScrollCalendar(calendarData, true);
        } else {
          loadCalendar(false, true);
        }
        updateCalNextEvBtn();
      });
    }

    var calRefresh = byId('btn-cal-refresh');
    if (calRefresh) {
      calRefresh.addEventListener('click', function () {
        loadCalendar(true);
        if (calViewMode === 'map') loadCalendarMap(true);
      });
    }

    var calShell = byId('timeline-shell');
    if (calShell) {
      calShell.addEventListener('scroll', function () {
        if (isAutoScrollingCal) return;
        if (Math.abs((calShell.scrollTop || 0) - lastCalAutoTop) <= 4) return;
        var key = (calendarData && calendarData.dateKey) || calDateKey || getTodayKey();
        calUserScrolledDates[key] = true;
        updateCalNextEvBtn();
      });
    }

    var stPrev = byId('btn-st-prev');
    if (stPrev) {
      stPrev.addEventListener('click', function () {
        stDateKey = shiftDateKey(stDateKey || getTodayKey(), -1);
        loadScreenTime();
      });
    }

    var stToday = byId('btn-st-today');
    if (stToday) {
      stToday.addEventListener('click', function () {
        stDateKey = getTodayKey();
        loadScreenTime();
      });
    }

    var stNext = byId('btn-st-next');
    if (stNext) {
      stNext.addEventListener('click', function () {
        var today = getTodayKey();
        var nextKey = shiftDateKey(stDateKey || today, 1);
        if (nextKey > today) return;
        stDateKey = nextKey;
        loadScreenTime();
      });
    }

    var wx24Btn = byId('btn-wx-24h');
    if (wx24Btn) {
      wx24Btn.addEventListener('click', function () {
        if (weatherViewMode === '24h') return;
        weatherViewMode = '24h';
        updateWeatherModeButtons();
        if (weatherData) renderWeather(weatherData);
      });
    }

    var wx5dBtn = byId('btn-wx-5d');
    if (wx5dBtn) {
      wx5dBtn.addEventListener('click', function () {
        if (weatherViewMode === '5d') return;
        weatherViewMode = '5d';
        updateWeatherModeButtons();
        if (weatherData) renderWeather(weatherData);
      });
    }

    var stNoteCard = byId('st-note-card');
    if (stNoteCard) {
      stNoteCard.addEventListener('click', function () {
        if (stNoteModalItem) openAlertModal(stNoteModalItem);
      });
    }

    var dismissBtn = byId('btn-dismiss-prayer');
    if (dismissBtn) {
      dismissBtn.addEventListener('click', function () {
        var info = findNextPrayerInfo(getServerNow());
        if (info && info.prayer) {
          dismissedPrayerKey = (prayerData && prayerData.dateKey ? prayerData.dateKey : '') + '|' + info.prayer.name;
        }
        var banner = byId('prayer-reminder');
        if (banner) banner.className = 'prayer-alert hidden';
      });
    }

    var npViewBtn = byId('btn-np-view');
    if (npViewBtn) {
      npViewBtn.addEventListener('click', function () {
        var target = lastPingItem;
        hideNotifPing();
        switchTab('agent');
        if (target) {
          openAlertModal(target);
        }
      });
    }

    var npDismissBtn = byId('btn-np-dismiss');
    if (npDismissBtn) {
      npDismissBtn.addEventListener('click', function () {
        var target = lastPingItem;
        hideNotifPing();
        if (target) {
          var dismissId = String(target.id || target.tag || '');
          if (dismissId) dismissBoardItem(dismissId);
        }
      });
    }

    var workAgentsPill = byId('work-agents-pill');
    if (workAgentsPill) {
      workAgentsPill.addEventListener('click', function () {
        if (runningAgentsList && runningAgentsList.length > 0) {
          openRunningAgentsModal();
        }
      });
    }

    window.addEventListener('focus', function () {
      loadActivity();
    });

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) {
        loadActivity();
      }
    });
  }

  function formatElapsedShort(startedAtMs) {
    var s = Math.max(0, Math.floor((getServerNow().getTime() - (Number(startedAtMs) || 0)) / 1000));
    if (s < 60) return s + 's';
    var m = Math.floor(s / 60);
    if (m < 60) return m + 'm';
    var h = Math.floor(m / 60);
    var rm = m % 60;
    return h + 'h ' + rm + 'm';
  }

  function renderRunningAgents(list) {
    runningAgentsList = (list && list.length) ? list : [];
    var total = runningAgentsList.length;

    var pillEl = byId('work-agents-pill');
    var pillText = byId('work-agents-pill-text');
    if (!pillEl || !pillText) return;

    if (total > 0) {
      setClass(pillEl, 'work-agents-pill work-agents-pill-active');
      setHtml(pillText, total + (total === 1 ? ' AGENT' : ' AGENTS'));
    } else {
      setClass(pillEl, 'work-agents-pill work-agents-pill-active hidden');
    }
  }

  function openRunningAgentsModal() {
    if (!runningAgentsList || runningAgentsList.length === 0) return;
    var rowsHtml = '';
    var nowMs = getServerNow().getTime();
    var i;
    for (i = 0; i < runningAgentsList.length; i++) {
      var a = runningAgentsList[i];
      if (!a) continue;
      var cls = (i === runningAgentsList.length - 1) ? 'agents-modal-row agents-modal-row-last' : 'agents-modal-row';
      var titleTxt = (a.project || 'workspace') +
        (a.isSubagent ? ' [subagent]' : '') +
        ' \u00B7 ' + formatElapsedShort(a.startedAtMs);
      var focusTxt = (a.focus && String(a.focus).replace(/^\s+|\s+$/g, '')) || 'Active \u2014 thinking or running tools';
      var metaParts = [];
      if (a.source) metaParts.push(String(a.source));
      if (a.updatedAtMs && Number(a.updatedAtMs) > 0) {
        metaParts.push('Updated ' + formatHealthAge(Math.max(0, Math.round((nowMs - Number(a.updatedAtMs)) / 1000))));
      }
      var metaHtml = metaParts.length > 0
        ? ('<div class="agents-modal-meta">' + escapeHtml(metaParts.join(' \u00B7 ')) + '</div>')
        : '';
      rowsHtml += '<div class="' + cls + '">' +
        '<div class="agents-modal-title">' + escapeHtml(titleTxt) + '</div>' +
        '<div class="agents-modal-focus">' + escapeHtml(focusTxt) + '</div>' +
        metaHtml +
      '</div>';
    }
    openAlertModal({
      kind: 'agent',
      source: 'ANTIGRAVITY \u00B7 RUNNING',
      headline: runningAgentsList.length + (runningAgentsList.length === 1 ? ' agent currently running' : ' agents currently running'),
      body: '',
      message: '',
      time: 'LIVE',
      id: '',
      tag: ''
    }, rowsHtml);
  }

  function updateKindleBatteryBadge(kb) {
    var btn = byId('btn-health');
    var txt = byId('health-btn-text');
    if (!btn || !txt) return;
    if (kb && typeof kb.level === 'number' && kb.level <= 20 && !kb.charging) {
      setClass(btn, 'home-btn home-btn-warn');
      setHtml(txt, 'Low ' + Math.round(kb.level) + '%');
    } else {
      setClass(btn, 'home-btn');
      setHtml(txt, 'Health');
    }
  }

  function loadLive() {
    if (liveInFlight) return;
    liveInFlight = true;
    var q = initialUiVersion ? ('?ver=' + encodeURIComponent(initialUiVersion)) : '';
    apiGet('/api/live' + q, function (err, data) {
      liveInFlight = false;
      if (!err && data) {
        liveFailCount = 0;
        setClass(byId('io-leds'), 'io-leds');
        if (typeof data.serverNowMs === 'number' && data.serverNowMs > 0) {
          serverTimeOffsetMs = data.serverNowMs - (new Date().getTime());
        }
        if (typeof data.nowMins === 'number' && data.nowMins >= 0) {
          serverNowMins = data.nowMins;
        }
        if (data.dateKey && /^\d{4}-\d{2}-\d{2}$/.test(String(data.dateKey))) {
          serverDateKey = String(data.dateKey);
        }
        if (data.syncSchedule) {
          var schedSig = JSON.stringify(data.syncSchedule);
          if (schedSig !== lastSyncScheduleSig) {
            lastSyncScheduleSig = schedSig;
            syncSchedule = data.syncSchedule;
            renderBoardPage();
          }
        }
        if (data.uiVersion) {
          var nextVer = String(data.uiVersion);
          if (!initialUiVersion) {
            initialUiVersion = nextVer;
          } else if (nextVer !== initialUiVersion) {
            trySafeReload(nextVer);
            scheduleNextLivePoll();
            return;
          }
        }
        if (data.activity) renderActivity(data.activity);
        if (data.brief) renderBriefFeed(data.brief);
        renderRunningAgents(data.runningAgents || []);
        updateKindleBatteryBadge(data.kindleBattery || null);
        if (data.daySummary) {
          liveDaySummary = data.daySummary;
          renderLeftDaySummary(liveDaySummary);
        }
        if (data.snapCmd && data.snapCmd.id && String(data.snapCmd.id) !== lastSnapCmdId) {
          var cmdId = String(data.snapCmd.id);
          var cmdTab = String(data.snapCmd.tab || '');
          lastSnapCmdId = cmdId;
          if (cmdTab === 'prayer24h') {
            closeAlertModal();
            weatherViewMode = '24h';
            updateWeatherModeButtons();
            if (weatherData) renderWeather(weatherData);
            switchTab('prayer');
          } else if (cmdTab === 'prayer5d') {
            closeAlertModal();
            weatherViewMode = '5d';
            updateWeatherModeButtons();
            if (weatherData) renderWeather(weatherData);
            switchTab('prayer');
          } else if (cmdTab === 'filtered') {
            switchTab('agent');
            openFilteredModal();
          } else if (cmdTab === 'health') {
            openHealthModal();
          } else if (cmdTab === 'agents') {
            switchTab('agent');
            openRunningAgentsModal();
          } else if (cmdTab === 'daybrief') {
            if (leftDaySummaryItem) openAlertModal(leftDaySummaryItem);
          } else if (cmdTab === 'map') {
            closeAlertModal();
            switchTab('calendar');
            setCalendarViewMode('map');
          } else if (cmdTab === 'agent' || cmdTab === 'calendar' || cmdTab === 'prayer' || cmdTab === 'screentime') {
            closeAlertModal();
            switchTab(cmdTab);
          }
          setTimeout(function () {
            try {
              var sxhr = new XMLHttpRequest();
              sxhr.open('POST', '/api/kindle/snap/ready', true);
              sxhr.setRequestHeader('Content-Type', 'application/json');
              sxhr.timeout = 6000;
              sxhr.send(JSON.stringify({ id: cmdId }));
            } catch (se) {}
          }, 1500);
        }
      } else {
        liveFailCount += 1;
        if (liveFailCount >= 3) {
          setClass(byId('io-leds'), 'io-leds io-leds-stale');
        }
      }
      scheduleNextLivePoll();
    });
  }

  function dismissSoftKeyboard() {
    try {
      if (document.activeElement && document.activeElement.blur) {
        document.activeElement.blur();
      }
    } catch (e) {}
  }

  lastBootDateKey = getTodayKey();
  calDateKey = lastBootDateKey;
  stDateKey = lastBootDateKey;
  renderTimelineSkeleton();
  bindEvents();
  document.addEventListener('click', boostLivePolling, true);
  document.addEventListener('touchstart', boostLivePolling, true);
  switchTab('agent');
  updateClock();
  dismissSoftKeyboard();
  setTimeout(dismissSoftKeyboard, 150);

  if (window.parent && window.parent !== window) {
    try {
      window.parent.postMessage('DESK_BUDDY_READY', '*');
    } catch (e) {}
  }

  loadPrayers();
  loadWeather();
  loadCalendar();
  loadLive();
  loadScreenTime();

  setInterval(updateClock, 1000);
  setInterval(function () {
    loadScreenTime();
    loadCalendar();
    loadPrayers();
    loadWeather();
  }, 60000);
})();
