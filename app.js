(() => {
  'use strict';

  const API_URL = 'https://script.google.com/macros/s/AKfycbxrmeawm6xM6ka5gCwywfA_n7vkGLFGTV3tyyQwehVTrQz3XaFHtsihzdfao29DqkXy/exec';
  const BKASH_NUMBER = '01677957361';
  const VOICE_HOST_PEER_ID = 'patwari-sangsad-host-room-2026';
  const USER_CODE = 'PBB';
  const ADMIN_CODE = 'admin';
  const POLL_INTERVAL_MS = 25000;

  const STORAGE = {
    IS_LOGGED_IN: 'patwari_is_logged_in',
    USER_ROLE: 'patwari_user_role',
    CACHE_DATA: 'patwari_cache_data',
    LAST_NOTIF_ID: 'patwari_last_notification_id',
    VOTED_POLLS: 'patwari_voted_polls'
  };

  const BENGALI_MONTHS = [
    'জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন',
    'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'
  ];

  const BENGALI_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

  // ==================== STATE ====================
  const state = {
    isLoggedIn: localStorage.getItem(STORAGE.IS_LOGGED_IN) === 'true',
    userRole: localStorage.getItem(STORAGE.USER_ROLE) || 'user',
    isLoading: false,
    isSyncing: false,
    showAllMembers: false,
    members: [],
    donations: [],
    expenses: [],
    polls: [],
    votedPolls: loadJsonStorage(STORAGE.VOTED_POLLS, {}),
    pollTimerId: null,
    audioCtx: null,
    swWaitingWorker: null,
    appInstalledNow: false,
    breakdownTab: 0,
    filterYear: 'সকল',
    filterMonth: 'সকল',
    filterDate: ''
  };

  // Capture beforeinstallprompt immediately when script loads (and read any early head-captured event)
  let deferredPrompt = window.__deferredInstallPrompt || null;

  window.__onBeforeInstallPromptReady = (e) => {
    deferredPrompt = e;
    evaluateInstallBanner();
  };

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    window.__deferredInstallPrompt = e;
    evaluateInstallBanner();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    window.__deferredInstallPrompt = null;
    state.appInstalledNow = true;
    hideInstallBanner();
    showToast('পাটওয়ারী লিল্লাহি ফান্ড অ্যাপ সফলভাবে ইনস্টল হয়েছে');
  });

  // ==================== UTILITIES ====================
  function loadJsonStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function saveJsonStorage(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (_) {}
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toBengaliNumber(val) {
    return String(val).replace(/[0-9]/g, (d) => BENGALI_DIGITS[Number(d)]);
  }

  function formatTaka(amount) {
    const num = Number(amount) || 0;
    const formatted = Math.round(num).toLocaleString('en-US');
    return '৳ ' + toBengaliNumber(formatted);
  }

  function getCurrentDateStrings() {
    const now = new Date();
    const dd = String(now.getDate()).padStart(2, '0');
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const yyyy = String(now.getFullYear());
    return {
      date: `${dd}/${mm}/${yyyy}`,
      month: BENGALI_MONTHS[now.getMonth()] || 'ডিসেম্বর',
      year: yyyy
    };
  }

  function parseMonthNumber(monthStr) {
    const m = String(monthStr || '').trim().toLowerCase();
    if (!m) return null;
    if (m.includes('জানুয়া') || m.includes('jan') || m === '1' || m === '01') return 1;
    if (m.includes('ফেব্রুয়া') || m.includes('feb') || m === '2' || m === '02') return 2;
    if (m.includes('মার্চ') || m.includes('mar') || m === '3' || m === '03') return 3;
    if (m.includes('এপ্রিল') || m.includes('apr') || m === '4' || m === '04') return 4;
    if (m === 'মে' || m.includes('may') || m === '5' || m === '05') return 5;
    if (m.includes('জুন') || m.includes('jun') || m === '6' || m === '06') return 6;
    if (m.includes('জুলাই') || m.includes('jul') || m === '7' || m === '07') return 7;
    if (m.includes('আগস্ট') || m.includes('aug') || m === '8' || m === '08') return 8;
    if (m.includes('সেপ্টেম্বর') || m.includes('sep') || m === '9' || m === '09') return 9;
    if (m.includes('অক্টোবর') || m.includes('oct') || m === '10') return 10;
    if (m.includes('নভেম্বর') || m.includes('nov') || m === '11') return 11;
    if (m.includes('ডিসেম্বর') || m.includes('dec') || m === '12') return 12;
    return null;
  }

  function extractDateParts(rawDate, monthHint = '') {
    const cleaned = String(rawDate || '').trim();
    if (!cleaned) return null;

    if (cleaned.includes('T') || /^\d{4}-\d{1,2}-\d{1,2}/.test(cleaned)) {
      let day, month, year;
      if (cleaned.includes('T')) {
        const dt = new Date(cleaned);
        if (!isNaN(dt.getTime())) {
          const dhakaMs = dt.getTime() + 6 * 3600 * 1000;
          const dhakaDt = new Date(dhakaMs);
          day = dhakaDt.getUTCDate();
          month = dhakaDt.getUTCMonth() + 1;
          year = dhakaDt.getUTCFullYear();
        }
      }
      if (!day) {
        const parts = cleaned.split('T')[0].split('-');
        if (parts.length === 3) {
          year = parseInt(parts[0], 10);
          month = parseInt(parts[1], 10);
          day = parseInt(parts[2], 10);
        }
      }
      if (day && month && year) {
        const expectedMonth = parseMonthNumber(monthHint);
        if (expectedMonth && month !== expectedMonth && day === expectedMonth && month >= 1 && month <= 12) {
          return { day: month, month: day, year };
        }
        return { day, month, year };
      }
    }

    const slashParts = cleaned.replace(/-/g, '/').split('/');
    if (slashParts.length === 3) {
      const d = parseInt(slashParts[0], 10);
      const m = parseInt(slashParts[1], 10);
      const y = parseInt(slashParts[2], 10);
      if (d && m && y) {
        const expectedMonth = parseMonthNumber(monthHint);
        if (expectedMonth && m !== expectedMonth && d === expectedMonth && m >= 1 && m <= 12) {
          return { day: m, month: d, year: y };
        }
        return { day: d, month: m, year: y };
      }
    }

    return null;
  }

  function formatDateDisplay(rawDate, monthHint = '') {
    const parts = extractDateParts(rawDate, monthHint);
    if (parts) {
      const dd = String(parts.day).padStart(2, '0');
      const mm = String(parts.month).padStart(2, '0');
      const yyyy = String(parts.year).padStart(4, '0');
      return `${dd}/${mm}/${yyyy}`;
    }
    const clean = String(rawDate || '').split('T')[0].trim();
    return clean || '-';
  }

  // Collection cycle red signal: 25th of month to 5th of next month (own deposits only)
  function isMemberDue(memberId, donations) {
    const now = new Date();
    const day = now.getDate();
    if (day >= 6 && day <= 24) return false;

    const currMonthIdx = now.getMonth();
    const currYear = now.getFullYear();

    let cycleMonthIdx, cycleYear, windowStart, windowEnd;

    if (day >= 25) {
      cycleMonthIdx = currMonthIdx;
      cycleYear = currYear;
      windowStart = new Date(currYear, currMonthIdx, 25, 0, 0, 0, 0);
      windowEnd = new Date(currYear, currMonthIdx + 1, 5, 23, 59, 59, 999);
    } else {
      const prevDate = new Date(currYear, currMonthIdx - 1, 1);
      cycleMonthIdx = prevDate.getMonth();
      cycleYear = prevDate.getFullYear();
      windowStart = new Date(cycleYear, cycleMonthIdx, 25, 0, 0, 0, 0);
      windowEnd = new Date(currYear, currMonthIdx, 5, 23, 59, 59, 999);
    }

    const cycleMonthNum = cycleMonthIdx + 1;
    const ownDonations = donations.filter(
      (d) => d.memberId === memberId && !String(d.donorName || '').trim() && (Number(d.amount) || 0) > 0
    );

    return !ownDonations.some((d) => {
      const parts = extractDateParts(d.date, d.month);
      if (parts) {
        const donDate = new Date(parts.year, parts.month - 1, parts.day, 12, 0, 0);
        if (donDate >= windowStart && donDate <= windowEnd) {
          return true;
        }
        if (parts.year === cycleYear && parts.month === cycleMonthNum && parts.day > 5) {
          return true;
        }
        return false;
      }
      const parsedMonth = parseMonthNumber(d.month);
      const parsedYear = parseInt(String(d.year || '').trim(), 10);
      return parsedMonth === cycleMonthNum && parsedYear === cycleYear;
    });
  }

  function findField(obj, keys) {
    if (!obj || typeof obj !== 'object') return undefined;
    for (const k of keys) {
      if (Object.prototype.hasOwnProperty.call(obj, k) && obj[k] !== null && obj[k] !== undefined) {
        const str = String(obj[k]).trim();
        if (str !== '' && str !== 'null') return obj[k];
      }
    }
    const objKeys = Object.keys(obj);
    for (const actualKey of objKeys) {
      const normActual = actualKey.trim().replace(/[_\-\s]/g, '').toLowerCase();
      for (const target of keys) {
        const normTarget = target.trim().replace(/[_\-\s]/g, '').toLowerCase();
        if (normActual === normTarget && obj[actualKey] !== null && obj[actualKey] !== undefined) {
          const str = String(obj[actualKey]).trim();
          if (str !== '' && str !== 'null') return obj[actualKey];
        }
      }
    }
    return undefined;
  }

  function findString(obj, keys) {
    const val = findField(obj, keys);
    return val !== undefined ? String(val).trim() : '';
  }

  function findNumber(obj, keys) {
    const val = findField(obj, keys);
    if (val === undefined) return 0;
    const cleaned = String(val).replace(/,/g, '').replace(/৳/g, '').trim();
    const num = parseFloat(cleaned);
    return isNaN(num) ? 0 : num;
  }

  function parseAppData(json) {
    const rawMembers = Array.isArray(json.members) ? json.members : [];
    const members = [];
    rawMembers.forEach((obj, i) => {
      const id = findString(obj, ['MemberID', 'memberId', 'id', 'ID', 'আইডি']);
      const name = findString(obj, ['Name', 'name', 'memberName', 'নাম']);
      const fatherName = findString(obj, ['FatherName', 'fatherName', 'father', 'পিতার নাম']);
      const mobile = findString(obj, ['Mobile', 'mobile', 'phone', 'মোবাইল']);
      const totalDeposit = findNumber(obj, ['TotalDeposit', 'totalDeposit', 'deposit', 'amount', 'মোট জমা']);
      if (name || id || mobile) {
        members.push({
          memberId: id || `MEM-${i + 1}`,
          name: name || (id ? `সদস্য ${id}` : `সদস্য ${i + 1}`),
          fatherName,
          mobile,
          totalDeposit
        });
      }
    });

    const rawDonations = Array.isArray(json.donations) ? json.donations : [];
    const donations = [];
    rawDonations.forEach((obj, i) => {
      const id = findString(obj, ['DonationID', 'donationId', 'id', 'ID', 'আইডি']);
      const date = findString(obj, ['Date', 'date', 'তারিখ']);
      const month = findString(obj, ['Month', 'month', 'মাস']);
      const year = findString(obj, ['Year', 'year', 'বছর']);
      const memberId = findString(obj, ['MemberID', 'memberId', 'সদস্য আইডি']);
      const memberName = findString(obj, ['MemberName', 'memberName', 'name', 'নাম']);
      const amount = findNumber(obj, ['Amount', 'amount', 'পরিমাণ', 'টাকা']);
      const donorName = findString(obj, ['DonorName', 'donorName', 'donor', 'দাতার নাম', 'অনুদানকারী']);
      if (amount > 0 || memberName || id) {
        donations.push({
          donationId: id || `DON-${i + 1}`,
          date,
          month,
          year,
          memberId,
          memberName,
          amount,
          donorName
        });
      }
    });

    const rawExpenses = Array.isArray(json.expenses) ? json.expenses : [];
    const expenses = [];
    rawExpenses.forEach((obj, i) => {
      const id = findString(obj, ['ExpenseID', 'expenseId', 'id', 'ID', 'আইডি']);
      const date = findString(obj, ['Date', 'date', 'তারিখ']);
      const month = findString(obj, ['Month', 'month', 'মাস']);
      const year = findString(obj, ['Year', 'year', 'বছর']);
      const title = findString(obj, ['Title', 'title', 'খাত', 'খাতের নাম', 'শিরোনাম']);
      const description = findString(obj, ['Description', 'description', 'desc', 'বিবরণ']);
      const amount = findNumber(obj, ['Amount', 'amount', 'পরিমাণ', 'খরচ', 'টাকা']);
      if (amount > 0 || title || id) {
        expenses.push({
          expenseId: id || `EXP-${i + 1}`,
          date,
          month,
          year,
          title: title || 'সাধারণ অনুদান / খরচ',
          description,
          amount
        });
      }
    });

    const rawPolls = Array.isArray(json.polls) ? json.polls : [];
    const polls = [];
    rawPolls.forEach((obj, i) => {
      const id = findString(obj, ['PollID', 'pollId', 'id', 'ID']);
      const title = findString(obj, ['Title', 'title', 'Question', 'question', 'শিরোনাম']);
      const description = findString(obj, ['Description', 'description', 'desc', 'বিবরণ']);
      const yesVotes = findNumber(obj, ['YesVotes', 'yesVotes', 'yes', 'Yes', 'yesCount', 'YesCount']);
      const noVotes = findNumber(obj, ['NoVotes', 'noVotes', 'no', 'No', 'noCount', 'NoCount']);
      const date = findString(obj, ['Date', 'date', 'CreatedAt', 'createdAt', 'Timestamp', 'timestamp']);
      if (title || id) {
        polls.push({
          pollId: id || `POLL-${i + 1}`,
          title: title || 'মতামত জরিপ',
          description,
          yesVotes,
          noVotes,
          date
        });
      }
    });

    const memberTotals = {};
    donations.forEach((d) => {
      if (!d.memberId) return;
      memberTotals[d.memberId] = (memberTotals[d.memberId] || 0) + d.amount;
    });
    const reconciledMembers = members.map((m) => {
      if (Object.prototype.hasOwnProperty.call(memberTotals, m.memberId)) {
        return { ...m, totalDeposit: memberTotals[m.memberId] };
      }
      return m;
    });

    let notification = null;
    if (json.notification && typeof json.notification === 'object') {
      const nid = findString(json.notification, ['id', 'ID', 'notificationId']);
      const ntitle = findString(json.notification, ['title', 'Title']);
      const nbody = findString(json.notification, ['body', 'Body', 'message', 'Message']);
      if (nid && (ntitle || nbody)) {
        notification = {
          id: nid,
          title: ntitle || 'পাটওয়ারী লিল্লাহি ফান্ড',
          body: nbody
        };
      }
    }

    return { members: reconciledMembers, donations, expenses, polls, notification };
  }

  // ==================== AUDIO TONE & NOTIFICATION ====================
  function unlockAudio() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!state.audioCtx) {
        state.audioCtx = new Ctx();
      }
      if (state.audioCtx.state === 'suspended') {
        state.audioCtx.resume().catch(() => {});
      }
    } catch (_) {}
  }

  function playNotificationTone() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!state.audioCtx) state.audioCtx = new Ctx();
      const ctx = state.audioCtx;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      const now = ctx.currentTime;

      const playNote = (freq, startOffset, duration) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + startOffset);
        gain.gain.setValueAtTime(0.001, now + startOffset);
        gain.gain.exponentialRampToValueAtTime(0.28, now + startOffset + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + startOffset);
        osc.stop(now + startOffset + duration + 0.02);
      };

      playNote(880, 0, 0.22);
      playNote(1174.66, 0.18, 0.35);
    } catch (_) {}
  }

  function requestNotificationPermissionOnce() {
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {});
    }
  }

  function triggerNotificationAndTone(notif) {
    if (!notif || !notif.id) return;
    const lastId = localStorage.getItem(STORAGE.LAST_NOTIF_ID) || '';
    if (notif.id === lastId) return;

    localStorage.setItem(STORAGE.LAST_NOTIF_ID, notif.id);
    playNotificationTone();

    if ('Notification' in window && Notification.permission === 'granted') {
      try {
        if (navigator.serviceWorker && navigator.serviceWorker.ready) {
          navigator.serviceWorker.ready.then((reg) => {
            reg.showNotification(notif.title, {
              body: notif.body,
              icon: './icons/icon-192.png',
              badge: './icons/icon-192.png',
              vibrate: [200, 100, 200],
              tag: notif.id
            });
          }).catch(() => {
            new Notification(notif.title, { body: notif.body, icon: './icons/icon-192.png' });
          });
        } else {
          new Notification(notif.title, { body: notif.body, icon: './icons/icon-192.png' });
        }
      } catch (_) {}
    }

    openNotificationPopupModal(notif);
  }

  // ==================== UI FEEDBACK (TOAST & SYNC) ====================
  let toastTimeout = null;
  function showToast(msg) {
    const container = document.getElementById('toast-container');
    const textEl = document.getElementById('toast-message');
    if (!container || !textEl) return;
    textEl.textContent = msg;
    container.classList.remove('hidden');
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => {
      container.classList.add('hidden');
    }, 3200);
  }

  function setSyncing(active, text = 'গুগল শিটে সিঙ্ক হচ্ছে...') {
    state.isSyncing = active;
    const banner = document.getElementById('sync-banner');
    const bannerText = document.getElementById('sync-banner-text');
    if (!banner || !bannerText) return;
    bannerText.textContent = text;
    if (active) {
      banner.classList.remove('hidden');
    } else {
      banner.classList.add('hidden');
    }
  }

  function setLoading(active) {
    state.isLoading = active;
    const svg = document.getElementById('refresh-icon-svg');
    if (svg) {
      if (active) svg.classList.add('spinning');
      else svg.classList.remove('spinning');
    }
  }

  // ==================== API REQUESTS ====================
  async function fetchData(silent = false) {
    if (!silent) setLoading(true);
    try {
      const url = `${API_URL}?t=${Date.now()}`;
      const res = await fetch(url, { method: 'GET', cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (json.status === 'error') {
        throw new Error(json.message || 'সার্ভার থেকে ত্রুটি পাওয়া গেছে');
      }

      const parsed = parseAppData(json);
      state.members = parsed.members;
      state.donations = parsed.donations;
      state.expenses = parsed.expenses;
      state.polls = parsed.polls;

      saveJsonStorage(STORAGE.CACHE_DATA, {
        members: state.members,
        donations: state.donations,
        expenses: state.expenses,
        polls: state.polls
      });

      renderDashboard();

      if (parsed.notification) {
        triggerNotificationAndTone(parsed.notification);
      }
    } catch (err) {
      if (!silent) {
        showToast(`তথ্য লোড করতে সমস্যা: ${err.message || 'ইন্টারনেট সংযোগ দেখুন'}`);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }

  async function postAction(payload, syncLabel = 'গুগল শিটে সংরক্ষণ হচ্ছে...') {
    setSyncing(true, syncLabel);
    try {
      const res = await fetch(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
        redirect: 'follow'
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (json && json.status === 'error') {
        throw new Error(json.message || 'অপারেশন ব্যর্থ হয়েছে');
      }
      setSyncing(false);
      showToast((json && json.message) || 'সফলভাবে সম্পন্ন হয়েছে');

      setTimeout(() => {
        fetchData(true);
      }, 500);
      return json;
    } catch (err) {
      setSyncing(false);
      showToast(`ব্যর্থ হয়েছে: ${err.message || 'পুনরায় চেষ্টা করুন'}`);
      throw err;
    }
  }

  // ==================== AUTHENTICATION & POLLING ====================
  function isAdmin() {
    return state.isLoggedIn && state.userRole === 'admin';
  }

  function startBackgroundPolling() {
    stopBackgroundPolling();
    state.pollTimerId = setInterval(() => {
      if (state.isLoggedIn && !state.isSyncing && document.visibilityState === 'visible') {
        fetchData(true);
      }
    }, POLL_INTERVAL_MS);
  }

  function stopBackgroundPolling() {
    if (state.pollTimerId) {
      clearInterval(state.pollTimerId);
      state.pollTimerId = null;
    }
  }

  function handleLoginSubmit(code) {
    const trimmed = String(code || '').trim();
    const errorEl = document.getElementById('login-error');

    if (trimmed === ADMIN_CODE) {
      state.isLoggedIn = true;
      state.userRole = 'admin';
    } else if (trimmed.toUpperCase() === USER_CODE) {
      state.isLoggedIn = true;
      state.userRole = 'user';
    } else {
      if (errorEl) {
        errorEl.textContent = 'ভুল কোড! সঠিক কোড দিয়ে পুনরায় চেষ্টা করুন।';
        errorEl.classList.remove('hidden');
      }
      return;
    }

    localStorage.setItem(STORAGE.IS_LOGGED_IN, 'true');
    localStorage.setItem(STORAGE.USER_ROLE, state.userRole);
    if (errorEl) errorEl.classList.add('hidden');

    requestNotificationPermissionOnce();
    showActiveView();
    fetchData(false);
    startBackgroundPolling();
  }

  function handleLogout() {
    stopBackgroundPolling();
    leaveVoiceRoom(false);
    state.isLoggedIn = false;
    state.userRole = 'user';
    localStorage.setItem(STORAGE.IS_LOGGED_IN, 'false');
    closeModal();
    showActiveView();
  }

  // ==================== RENDERING ====================
  function showActiveView() {
    const loginView = document.getElementById('login-view');
    const homeView = document.getElementById('home-view');

    if (!state.isLoggedIn) {
      loginView.classList.remove('hidden');
      homeView.classList.add('hidden');
      const pinInput = document.getElementById('pin-input');
      if (pinInput) pinInput.value = '';
    } else {
      loginView.classList.add('hidden');
      homeView.classList.remove('hidden');
      renderDashboard();
    }
  }

  function renderDashboard() {
    if (!state.isLoggedIn) return;

    const subtitleEl = document.getElementById('header-subtitle');
    if (subtitleEl) {
      subtitleEl.textContent = isAdmin()
        ? 'অ্যাডমিন প্যানেল (সম্পূর্ণ নিয়ন্ত্রণ)'
        : 'রাজনীতি মুক্ত অ্যাপ';
    }

    document.querySelectorAll('.admin-only').forEach((el) => {
      if (isAdmin()) el.classList.remove('hidden');
      else el.classList.add('hidden');
    });

    const totalDonations = state.donations.reduce((sum, d) => sum + (Number(d.amount) || 0), 0);
    const totalExpenses = state.expenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
    const balance = totalDonations - totalExpenses;

    document.getElementById('total-donation-amount').textContent = `+ ${formatTaka(totalDonations)}`;
    document.getElementById('total-donation-count').textContent = `${toBengaliNumber(state.donations.length)} টি জমা`;

    document.getElementById('total-expense-amount').textContent = `- ${formatTaka(totalExpenses)}`;
    document.getElementById('total-expense-count').textContent = `${toBengaliNumber(state.expenses.length)} টি ইভেন্ট`;

    const balEl = document.getElementById('current-balance-amount');
    balEl.textContent = formatTaka(balance);
    balEl.style.color = balance >= 0 ? 'var(--village-green-dark)' : 'var(--expense-red)';

    document.getElementById('completed-events-pill').textContent =
      `${toBengaliNumber(state.expenses.length)} টি সম্পন্ন ইভেন্ট`;

    renderMembersList();
    renderPollSection();
    renderExpensesFeed();
  }

  function renderMembersList() {
    const container = document.getElementById('members-list-container');
    const seeMoreBtn = document.getElementById('see-more-members-btn');
    const badge = document.getElementById('member-count-badge');

    badge.textContent = toBengaliNumber(state.members.length);

    if (state.members.length === 0) {
      seeMoreBtn.classList.add('hidden');
      container.innerHTML = `
        <div class="card empty-card">
          ${state.isLoading ? 'সদস্য তালিকা লোড হচ্ছে...' : 'কোনো সদস্য নেই'}
        </div>
      `;
      return;
    }

    const displayed = state.showAllMembers ? state.members : state.members.slice(0, 10);
    if (!state.showAllMembers && state.members.length > 10) {
      seeMoreBtn.classList.remove('hidden');
    } else {
      seeMoreBtn.classList.add('hidden');
    }

    container.innerHTML = displayed.map((member) => {
      const due = isMemberDue(member.memberId, state.donations);
      return `
        <div class="card member-card clickable ${due ? 'is-due' : ''}" data-member-id="${escapeHtml(member.memberId)}">
          <div class="member-left">
            <div class="avatar-wrap">
              <div class="avatar-circle ${due ? 'is-due' : ''}">👤</div>
              ${due ? '<span class="due-dot"></span>' : ''}
            </div>
            <div class="member-info">
              <div class="member-name-row">
                <span class="member-name">${escapeHtml(member.name)}</span>
                ${due ? '<span class="due-badge">বকেয়া</span>' : ''}
              </div>
              <div class="member-subhint ${due ? 'is-due' : ''}">
                ${due ? 'চলতি সাইকেলের জমা বকেয়া রয়েছে' : 'প্রোফাইল ও জমার তালিকা দেখতে ক্লিক করুন'}
              </div>
            </div>
          </div>
          ${isAdmin()
            ? `<button type="button" class="quick-plus-btn" data-quick-deposit="${escapeHtml(member.memberId)}" title="জমা দিন">+</button>`
            : '<span class="chevron-right">›</span>'
          }
        </div>
      `;
    }).join('');

    container.querySelectorAll('.member-card').forEach((card) => {
      card.addEventListener('click', (e) => {
        const depositBtn = e.target.closest('[data-quick-deposit]');
        if (depositBtn) {
          e.stopPropagation();
          const m = state.members.find((x) => x.memberId === depositBtn.getAttribute('data-quick-deposit'));
          if (m) openQuickDepositModal(m);
          return;
        }
        const m = state.members.find((x) => x.memberId === card.getAttribute('data-member-id'));
        if (m) openMemberProfileModal(m);
      });
    });
  }

  function renderPollSection() {
    const container = document.getElementById('poll-section-container');
    if (!container) return;

    if (!state.polls || state.polls.length === 0) {
      container.innerHTML = `
        <div class="card empty-card">
          বর্তমানে কোনো চলমান মতামত বা ভোট নেই
        </div>
      `;
      return;
    }

    const latestPoll = state.polls[state.polls.length - 1];
    const userChoice = state.votedPolls[latestPoll.pollId] || null;
    const hasVoted = userChoice === 'yes' || userChoice === 'no';
    const yesCount = Number(latestPoll.yesVotes) || 0;
    const noCount = Number(latestPoll.noVotes) || 0;
    const totalVotes = yesCount + noCount;
    const yesPct = totalVotes > 0 ? Math.round((yesCount / totalVotes) * 100) : 0;
    const noPct = totalVotes > 0 ? 100 - yesPct : 0;

    container.innerHTML = `
      <div class="card poll-card">
        <div class="poll-header">
          <div>
            <span class="poll-badge">চলমান ভোট</span>
            <h3 class="poll-title">${escapeHtml(latestPoll.title)}</h3>
          </div>
          ${isAdmin() ? `
            <div class="admin-mini-actions">
              <button type="button" id="edit-latest-poll-btn" class="icon-btn-sm" title="এডিট">✏️</button>
              <button type="button" id="delete-latest-poll-btn" class="icon-btn-sm" title="ডিলিট">🗑️</button>
            </div>
          ` : ''}
        </div>

        ${latestPoll.description ? `<p class="poll-desc">${escapeHtml(latestPoll.description)}</p>` : '<div style="height:10px"></div>'}

        <div class="poll-vote-buttons">
          <button
            type="button"
            id="vote-yes-btn"
            class="vote-btn vote-btn-yes ${userChoice === 'yes' ? 'selected' : ''}"
            ${hasVoted ? 'disabled' : ''}
          >
            👍 হ্যাঁ
          </button>
          <button
            type="button"
            id="vote-no-btn"
            class="vote-btn vote-btn-no ${userChoice === 'no' ? 'selected' : ''}"
            ${hasVoted ? 'disabled' : ''}
          >
            👎 না
          </button>
        </div>

        ${(hasVoted || isAdmin()) ? `
          <div class="poll-results">
            ${hasVoted ? `<div class="poll-voted-note">✓ আপনার ভোট সংরক্ষিত হয়েছে (${userChoice === 'yes' ? 'হ্যাঁ' : 'না'})</div>` : ''}
            <div class="progress-row">
              <div class="progress-label-row">
                <span class="green-text">হ্যাঁ (${toBengaliNumber(yesCount)} জন)</span>
                <span class="green-text">${toBengaliNumber(yesPct)}%</span>
              </div>
              <div class="progress-track">
                <div class="progress-fill-yes" style="width: ${yesPct}%;"></div>
              </div>
            </div>
            <div class="progress-row">
              <div class="progress-label-row">
                <span class="red-text">না (${toBengaliNumber(noCount)} জন)</span>
                <span class="red-text">${toBengaliNumber(noPct)}%</span>
              </div>
              <div class="progress-track">
                <div class="progress-fill-no" style="width: ${noPct}%;"></div>
              </div>
            </div>
            <div class="poll-total-votes">মোট ভোট: ${toBengaliNumber(totalVotes)} টি</div>
          </div>
        ` : ''}
      </div>
    `;

    const yesBtn = document.getElementById('vote-yes-btn');
    const noBtn = document.getElementById('vote-no-btn');
    if (yesBtn && !hasVoted) yesBtn.addEventListener('click', () => castPollVote(latestPoll, 'yes'));
    if (noBtn && !hasVoted) noBtn.addEventListener('click', () => castPollVote(latestPoll, 'no'));

    if (isAdmin()) {
      document.getElementById('edit-latest-poll-btn')?.addEventListener('click', () => openPollModal(latestPoll));
      document.getElementById('delete-latest-poll-btn')?.addEventListener('click', () => {
        openConfirmDeleteModal(
          'ভোট / পোল মুছবেন?',
          `আপনি কি "${latestPoll.title}" পোলটি স্থায়ীভাবে মুছে ফেলতে চান?`,
          () => deletePoll(latestPoll.pollId)
        );
      });
    }
  }

  function renderExpensesFeed() {
    const container = document.getElementById('expenses-feed-container');
    if (state.expenses.length === 0) {
      container.innerHTML = `
        <div class="card empty-card">
          ${state.isLoading ? 'অনুদান ও ইভেন্ট লোড হচ্ছে...' : 'কোনো ইভেন্ট নেই'}
        </div>
      `;
      return;
    }

    container.innerHTML = state.expenses.map((exp) => {
      const formattedDate = formatDateDisplay(exp.date, exp.month);
      return `
        <article class="card feed-card">
          <div class="feed-header">
            <div class="feed-author">
              <div class="feed-logo-box">
                <img src="./icons/icon-192.png" alt="লোগো" />
              </div>
              <div>
                <div class="feed-author-name">
                  <span>পাটওয়ারী লিল্লাহি ফান্ড</span>
                  <span style="color: var(--leaf-green);">✔</span>
                </div>
                <div class="feed-date">${escapeHtml(formattedDate)} • ${escapeHtml(exp.month)} ${escapeHtml(exp.year)}</div>
              </div>
            </div>
            ${isAdmin() ? `
              <div class="admin-mini-actions">
                <button type="button" class="icon-btn-sm" data-edit-exp="${escapeHtml(exp.expenseId)}" title="এডিট">✏️</button>
                <button type="button" class="icon-btn-sm" data-del-exp="${escapeHtml(exp.expenseId)}" title="ডিলিট">🗑️</button>
              </div>
            ` : ''}
          </div>

          <h3 class="feed-title">${escapeHtml(exp.title)}</h3>

          <div class="feed-amount-pill">
            <span>অনুদানের ব্যয়:</span>
            <span>- ${formatTaka(exp.amount)}</span>
          </div>

          <p class="feed-desc">${escapeHtml(exp.description || 'পাটওয়ারী লিল্লাহি ফান্ডের কল্যাণ তহবিল হতে এই সামাজিক সহায়তা অনুদান প্রদান করা হয়েছে।')}</p>

          <hr class="feed-divider" />
          <div class="feed-footer">
            <span class="green-text">🤝 মানবতার সেবায় নিবেদিত</span>
            <span class="gold-text">#পাটওয়ারী_লিল্লাহি_ফান্ড</span>
          </div>
        </article>
      `;
    }).join('');

    if (isAdmin()) {
      container.querySelectorAll('[data-edit-exp]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const exp = state.expenses.find((x) => x.expenseId === btn.getAttribute('data-edit-exp'));
          if (exp) openExpenseModal(exp);
        });
      });
      container.querySelectorAll('[data-del-exp]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const exp = state.expenses.find((x) => x.expenseId === btn.getAttribute('data-del-exp'));
          if (exp) {
            openConfirmDeleteModal(
              'অনুদান এন্ট্রি মুছবেন?',
              `আপনি কি '${exp.title}' অনুদান পোস্টটি মুছে ফেলতে চান?`,
              () => deleteExpense(exp.expenseId)
            );
          }
        });
      });
    }
  }

  // ==================== MODAL HELPERS ====================
  function openModal(html) {
    const backdrop = document.getElementById('modal-backdrop');
    const content = document.getElementById('modal-content');
    content.innerHTML = html;
    backdrop.classList.remove('hidden');
  }

  function closeModal() {
    const backdrop = document.getElementById('modal-backdrop');
    const content = document.getElementById('modal-content');
    backdrop.classList.add('hidden');
    content.innerHTML = '';
  }

  // ==================== MEMBER PROFILE MODAL ====================
  function openMemberProfileModal(member) {
    const memberDonations = state.donations.filter((d) => d.memberId === member.memberId);
    const totalDeposit = memberDonations.length > 0
      ? memberDonations.reduce((sum, d) => sum + d.amount, 0)
      : (Number(member.totalDeposit) || 0);
    const ownTotal = memberDonations.filter((d) => !d.donorName).reduce((sum, d) => sum + d.amount, 0);
    const outsourceTotal = memberDonations.filter((d) => !!d.donorName).reduce((sum, d) => sum + d.amount, 0);
    const due = isMemberDue(member.memberId, state.donations);

    openModal(`
      <div class="modal-header">
        <div style="display:flex;align-items:center;gap:8px;">
          <span class="modal-title">সদস্য প্রোফাইল</span>
          ${due ? '<span class="due-badge">বকেয়া</span>' : ''}
        </div>
        <button type="button" class="modal-close-btn" id="modal-close-x">✕</button>
      </div>

      <div class="modal-body">
        <div class="profile-top">
          <div class="profile-avatar ${due ? 'is-due' : ''}">
            👤
            ${due ? '<span class="due-dot"></span>' : ''}
          </div>
          <div style="flex:1;min-width:0;">
            <h3 style="font-size:19px;color:var(--village-green-dark);">${escapeHtml(member.name)}</h3>
            ${member.fatherName ? `<div style="font-size:13px;color:var(--text-secondary);">পিতা: ${escapeHtml(member.fatherName)}</div>` : ''}
            ${member.mobile ? `<a href="tel:${escapeHtml(member.mobile)}" style="display:inline-block;margin-top:3px;font-size:13px;color:var(--leaf-green);font-weight:700;text-decoration:none;">📞 ${escapeHtml(member.mobile)}</a>` : ''}
          </div>
        </div>

        ${due ? `
          <div class="due-alert-banner">
            <span>🔴</span>
            <span>রেড সিগন্যাল: চলতি কালেকশন সাইকেলের (২৫ তারিখ - ৫ তারিখ) নিজের জমা বকেয়া রয়েছে!</span>
          </div>
        ` : ''}

        <div class="profile-total-card">
          <div>
            <div style="font-size:12px;color:var(--text-secondary);">মোট জমাকৃত অনুদান</div>
            <div style="font-size:24px;font-weight:800;color:var(--donation-green);">${formatTaka(totalDeposit)}</div>
            ${outsourceTotal > 0 ? `<div style="font-size:11px;color:var(--text-secondary);">নিজের: ${formatTaka(ownTotal)} • আউটসোর্স: ${formatTaka(outsourceTotal)}</div>` : ''}
          </div>
          ${isAdmin() ? `<button type="button" id="prof-quick-deposit" class="btn btn-primary" style="padding:8px 12px;font-size:13px;">+ জমা দিন</button>` : ''}
        </div>

        ${isAdmin() ? `
          <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:10px;">
            <button type="button" id="prof-edit-member" class="btn btn-outline">✏️ তথ্য পরিবর্তন</button>
            <button type="button" id="prof-delete-member" class="btn btn-outline-red">🗑️ সদস্য বাতিল</button>
          </div>
        ` : ''}

        <hr style="border:none;border-top:1px solid var(--card-border);margin:14px 0;" />

        <h4 style="font-size:14px;color:var(--village-green-dark);margin-bottom:8px;">
          মাসভিত্তিক জমার সিরিয়াল তালিকা (${toBengaliNumber(memberDonations.length)} টি জমা):
        </h4>

        <div class="stack-list">
          ${memberDonations.length === 0
            ? '<div class="empty-card">এই সদস্যের এখনো কোন জমার তথ্য নেই</div>'
            : memberDonations.map((d, idx) => {
                const formattedDate = formatDateDisplay(d.date, d.month);
                const hasOutsource = !!String(d.donorName || '').trim();
                return `
                  <div class="history-row ${hasOutsource ? 'outsource-border' : ''}">
                    <div style="display:flex;align-items:center;gap:10px;min-width:0;flex:1;">
                      <span class="serial-badge ${hasOutsource ? 'gold-badge' : ''}">${toBengaliNumber(idx + 1)}</span>
                      <div style="min-width:0;">
                        <div style="font-size:14px;font-weight:700;">${escapeHtml(d.month)} মাস, ${escapeHtml(d.year)}</div>
                        <div style="font-size:12px;color:var(--text-secondary);">তারিখ: ${escapeHtml(formattedDate)}</div>
                        ${hasOutsource ? `<span class="outsource-tag">আউটসোর্স: ${escapeHtml(d.donorName)}</span>` : ''}
                      </div>
                    </div>
                    <div style="display:flex;align-items:center;gap:4px;flex-shrink:0;">
                      <span style="font-size:15px;font-weight:800;color:var(--donation-green);">+ ${formatTaka(d.amount)}</span>
                      ${isAdmin() ? `
                        <button type="button" class="icon-btn-sm" data-edit-don="${escapeHtml(d.donationId)}" title="এডিট">✏️</button>
                        <button type="button" class="icon-btn-sm" data-del-don="${escapeHtml(d.donationId)}" title="ডিলিট">🗑️</button>
                      ` : ''}
                    </div>
                  </div>
                `;
              }).join('')
          }
        </div>
      </div>

      <div class="modal-footer">
        <button type="button" id="modal-bottom-close" class="btn btn-primary btn-full" style="margin-top:0;">বন্ধ করুন</button>
      </div>
    `);

    document.getElementById('modal-close-x').addEventListener('click', closeModal);
    document.getElementById('modal-bottom-close').addEventListener('click', closeModal);

    if (isAdmin()) {
      document.getElementById('prof-quick-deposit')?.addEventListener('click', () => openQuickDepositModal(member));
      document.getElementById('prof-edit-member')?.addEventListener('click', () => openMemberModal(member));
      document.getElementById('prof-delete-member')?.addEventListener('click', () => {
        openConfirmDeleteModal(
          'সদস্য মুছে ফেলবেন?',
          `আপনি কি নিশ্চিতভাবে '${member.name}' সদস্যকে মুছে ফেলতে চান?`,
          () => deleteMember(member.memberId)
        );
      });

      document.querySelectorAll('[data-edit-don]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const don = state.donations.find((x) => x.donationId === btn.getAttribute('data-edit-don'));
          if (don) openEditDonationModal(don);
        });
      });

      document.querySelectorAll('[data-del-don]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const don = state.donations.find((x) => x.donationId === btn.getAttribute('data-del-don'));
          if (don) {
            openConfirmDeleteModal(
              'ডোনেশন মুছে ফেলবেন?',
              `এই ${formatTaka(don.amount)} টাকার ডোনেশনটি মুছে ফেলতে চান?`,
              () => deleteDonation(don.donationId)
            );
          }
        });
      });
    }
  }

  // ==================== ADMIN MODALS ====================
  function openMemberModal(existing = null) {
    const isEdit = !!existing;
    openModal(`
      <div class="modal-header">
        <span class="modal-title">${isEdit ? 'সদস্য তথ্য সংশোধন' : 'নতুন সদস্য যোগ করুন'}</span>
        <button type="button" class="modal-close-btn" id="modal-close-x">✕</button>
      </div>
      <form id="member-form">
        <div class="modal-body">
          <div class="input-group">
            <label class="input-label">সদস্যের নাম *</label>
            <input type="text" id="mem-name" class="text-input" value="${escapeHtml(existing?.name || '')}" required placeholder="নাম লিখুন" />
          </div>
          <div class="input-group">
            <label class="input-label">পিতার নাম</label>
            <input type="text" id="mem-father" class="text-input" value="${escapeHtml(existing?.fatherName || '')}" placeholder="পিতার নাম" />
          </div>
          <div class="input-group">
            <label class="input-label">মোবাইল নাম্বার</label>
            <input type="tel" id="mem-mobile" class="text-input" value="${escapeHtml(existing?.mobile || '')}" placeholder="01XXXXXXXXX" />
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" id="modal-cancel" class="btn btn-text">বাতিল</button>
          <button type="submit" class="btn btn-primary">${isEdit ? 'আপডেট করুন' : 'সংরক্ষণ করুন'}</button>
        </div>
      </form>
    `);

    document.getElementById('modal-close-x').addEventListener('click', closeModal);
    document.getElementById('modal-cancel').addEventListener('click', closeModal);
    document.getElementById('member-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = document.getElementById('mem-name').value.trim();
      const fatherName = document.getElementById('mem-father').value.trim();
      const mobile = document.getElementById('mem-mobile').value.trim();
      if (!name) return;
      closeModal();
      if (isEdit) editMember(existing.memberId, name, fatherName, mobile);
      else addMember(name, fatherName, mobile);
    });
  }

  function openQuickDepositModal(member) {
    const def = getCurrentDateStrings();
    renderDonationFormModal({
      title: 'ডোনেশন জমা গ্রহণ',
      memberName: member.name,
      submitText: 'জমা নিশ্চিত করুন',
      initialAmount: '',
      initialDate: def.date,
      initialMonth: def.month,
      initialYear: def.year,
      initialDonorName: '',
      onSubmit: (amount, date, month, year, donorName) => {
        addDonation(member, amount, date, month, year, donorName);
      }
    });
  }

  function openEditDonationModal(donation) {
    renderDonationFormModal({
      title: 'ডোনেশন এন্ট্রি সংশোধন',
      memberName: donation.memberName,
      submitText: 'আপডেট করুন',
      initialAmount: String(donation.amount),
      initialDate: formatDateDisplay(donation.date, donation.month),
      initialMonth: donation.month,
      initialYear: donation.year,
      initialDonorName: donation.donorName || '',
      onSubmit: (amount, date, month, year, donorName) => {
        editDonation(donation.donationId, donation.memberId, donation.memberName, amount, date, month, year, donorName);
      }
    });
  }

  function renderDonationFormModal(opts) {
    let isOutsource = !!opts.initialDonorName;
    openModal(`
      <div class="modal-header">
        <span class="modal-title">${escapeHtml(opts.title)}</span>
        <button type="button" class="modal-close-btn" id="modal-close-x">✕</button>
      </div>
      <form id="donation-form">
        <div class="modal-body">
          <div style="text-align:center;color:var(--leaf-green);font-weight:700;margin-bottom:12px;">
            সদস্য: ${escapeHtml(opts.memberName)}
          </div>

          <div class="type-selector-box">
            <span class="type-selector-label">জমার ধরন নির্বাচন করুন:</span>
            <div class="radio-row">
              <label class="radio-pill ${!isOutsource ? 'active-own' : ''}" id="pill-own">
                <input type="radio" name="depositType" value="own" ${!isOutsource ? 'checked' : ''} />
                <span>নিজের জমা</span>
              </label>
              <label class="radio-pill ${isOutsource ? 'active-outsource' : ''}" id="pill-outsource">
                <input type="radio" name="depositType" value="outsource" ${isOutsource ? 'checked' : ''} />
                <span>আউটসোর্স</span>
              </label>
            </div>
          </div>

          <div class="input-group ${isOutsource ? '' : 'hidden'}" id="donor-name-group">
            <label class="input-label">অনুদানকারীর নাম *</label>
            <input type="text" id="don-donor-name" class="text-input" value="${escapeHtml(opts.initialDonorName)}" placeholder="যিনি অনুদান দিয়েছেন তাঁর নাম" />
          </div>

          <div class="input-group">
            <label class="input-label">টাকার পরিমাণ (৳) *</label>
            <div class="prefix-input-wrap">
              <span class="prefix-symbol green-text">৳</span>
              <input type="number" step="any" min="1" id="don-amount" class="text-input" value="${escapeHtml(opts.initialAmount)}" required placeholder="৫০০" />
            </div>
          </div>

          <div class="input-group">
            <label class="input-label">তারিখ (দিন/মাস/বছর)</label>
            <input type="text" id="don-date" class="text-input" value="${escapeHtml(opts.initialDate)}" />
          </div>

          <div class="two-col-row">
            <div class="input-group">
              <label class="input-label">মাস</label>
              <input type="text" id="don-month" class="text-input" value="${escapeHtml(opts.initialMonth)}" />
            </div>
            <div class="input-group">
              <label class="input-label">বছর</label>
              <input type="text" id="don-year" class="text-input" value="${escapeHtml(opts.initialYear)}" />
            </div>
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" id="modal-cancel" class="btn btn-text">বাতিল</button>
          <button type="submit" class="btn btn-primary">${escapeHtml(opts.submitText)}</button>
        </div>
      </form>
    `);

    const pillOwn = document.getElementById('pill-own');
    const pillOut = document.getElementById('pill-outsource');
    const donorGroup = document.getElementById('donor-name-group');
    const donorInput = document.getElementById('don-donor-name');

    document.querySelectorAll('input[name="depositType"]').forEach((radio) => {
      radio.addEventListener('change', (e) => {
        isOutsource = e.target.value === 'outsource';
        pillOwn.classList.toggle('active-own', !isOutsource);
        pillOut.classList.toggle('active-outsource', isOutsource);
        donorGroup.classList.toggle('hidden', !isOutsource);
        if (isOutsource) donorInput.focus();
      });
    });

    document.getElementById('modal-close-x').addEventListener('click', closeModal);
    document.getElementById('modal-cancel').addEventListener('click', closeModal);
    document.getElementById('donation-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const amt = parseFloat(document.getElementById('don-amount').value);
      const date = document.getElementById('don-date').value.trim();
      const month = document.getElementById('don-month').value.trim();
      const year = document.getElementById('don-year').value.trim();
      const donorName = isOutsource ? donorInput.value.trim() : '';

      if (!amt || amt <= 0) {
        showToast('সঠিক টাকার পরিমাণ লিখুন');
        return;
      }
      if (isOutsource && !donorName) {
        showToast('আউটসোর্স অনুদানকারীর নাম লিখুন');
        return;
      }
      closeModal();
      opts.onSubmit(amt, date, month, year, donorName);
    });
  }

  function openExpenseModal(existing = null) {
    const isEdit = !!existing;
    const def = getCurrentDateStrings();
    const initialAmt = existing ? String(existing.amount) : '';

    openModal(`
      <div class="modal-header">
        <span class="modal-title">${isEdit ? 'অনুদান / খরচ সংশোধন' : 'অনুদান ও খরচ যোগ করুন'}</span>
        <button type="button" class="modal-close-btn" id="modal-close-x">✕</button>
      </div>
      <form id="expense-form">
        <div class="modal-body">
          ${!isEdit ? '<p style="font-size:12px;color:var(--text-secondary);margin-bottom:10px;">প্রথমে খরচের পরিমাণ লিখুন, এরপর খাতের নাম ও বিস্তারিত পূরণ করুন।</p>' : ''}

          <div class="input-group">
            <label class="input-label">অনুদানের পরিমাণ (খরচ) *</label>
            <div class="prefix-input-wrap" style="border-color:var(--expense-red);">
              <span class="prefix-symbol red-text">- ৳</span>
              <input type="number" step="any" min="1" id="exp-amount" class="text-input" value="${escapeHtml(initialAmt)}" required placeholder="পরিমাণ লিখুন" />
            </div>
          </div>

          <div id="expense-stage-2" class="${isEdit ? '' : 'hidden'}">
            <div class="input-group">
              <label class="input-label">খাতের নাম (যেমন: চিকিৎসা সহায়তা, শিক্ষা বৃত্তি) *</label>
              <input type="text" id="exp-title" class="text-input" value="${escapeHtml(existing?.title || '')}" placeholder="খাতের নাম" />
            </div>
            <div class="input-group">
              <label class="input-label">বিস্তারিত বিবরণ (কোথায় ও কাকে সাহায্য করা হলো) *</label>
              <textarea id="exp-desc" rows="3" class="textarea-input" placeholder="বিস্তারিত লিখুন">${escapeHtml(existing?.description || '')}</textarea>
            </div>
            <div class="input-group">
              <label class="input-label">তারিখ (দিন/মাস/বছর)</label>
              <input type="text" id="exp-date" class="text-input" value="${escapeHtml(existing ? formatDateDisplay(existing.date, existing.month) : def.date)}" />
            </div>
            <div class="two-col-row">
              <div class="input-group">
                <label class="input-label">মাস</label>
                <input type="text" id="exp-month" class="text-input" value="${escapeHtml(existing?.month || def.month)}" />
              </div>
              <div class="input-group">
                <label class="input-label">বছর</label>
                <input type="text" id="exp-year" class="text-input" value="${escapeHtml(existing?.year || def.year)}" />
              </div>
            </div>
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" id="modal-cancel" class="btn btn-text">বাতিল</button>
          <button type="submit" id="exp-submit-btn" class="btn ${isEdit ? 'btn-primary' : 'btn-red'}">
            ${isEdit ? 'আপডেট করুন' : 'অনুদান পোস্ট করুন'}
          </button>
        </div>
      </form>
    `);

    const amtInput = document.getElementById('exp-amount');
    const stage2 = document.getElementById('expense-stage-2');
    amtInput.addEventListener('input', () => {
      const val = parseFloat(amtInput.value);
      if (val > 0) stage2.classList.remove('hidden');
      else if (!isEdit) stage2.classList.add('hidden');
    });

    document.getElementById('modal-close-x').addEventListener('click', closeModal);
    document.getElementById('modal-cancel').addEventListener('click', closeModal);
    document.getElementById('expense-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const amount = parseFloat(amtInput.value);
      const title = document.getElementById('exp-title').value.trim();
      const desc = document.getElementById('exp-desc').value.trim();
      const date = document.getElementById('exp-date').value.trim();
      const month = document.getElementById('exp-month').value.trim();
      const year = document.getElementById('exp-year').value.trim();

      if (!amount || amount <= 0) {
        showToast('অনুদানের পরিমাণ লিখুন');
        return;
      }
      if (!title) {
        showToast('খাতের নাম লিখুন');
        return;
      }
      closeModal();
      if (isEdit) editExpense(existing.expenseId, title, desc, amount, date, month, year);
      else addExpense(title, desc, amount, date, month, year);
    });
  }

  function openPollModal(existing = null) {
    const isEdit = !!existing;
    openModal(`
      <div class="modal-header">
        <span class="modal-title">${isEdit ? 'মতামত সংশোধন' : 'নতুন মতামত দিন'}</span>
        <button type="button" class="modal-close-btn" id="modal-close-x">✕</button>
      </div>
      <form id="poll-form">
        <div class="modal-body">
          <div class="input-group">
            <label class="input-label">ভোটের বিষয় / প্রশ্ন *</label>
            <input type="text" id="poll-title-input" class="text-input" value="${escapeHtml(existing?.title || '')}" required placeholder="যেমন: আগামী শুক্রবার মিটিং হবে কি?" />
          </div>
          <div class="input-group">
            <label class="input-label">বিস্তারিত বিবরণ</label>
            <textarea id="poll-desc-input" rows="3" class="textarea-input" placeholder="মতামতের বিস্তারিত লিখুন">${escapeHtml(existing?.description || '')}</textarea>
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" id="modal-cancel" class="btn btn-text">বাতিল</button>
          <button type="submit" class="btn btn-primary">${isEdit ? 'আপডেট করুন' : 'ভোট চালু করুন'}</button>
        </div>
      </form>
    `);

    document.getElementById('modal-close-x').addEventListener('click', closeModal);
    document.getElementById('modal-cancel').addEventListener('click', closeModal);
    document.getElementById('poll-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const title = document.getElementById('poll-title-input').value.trim();
      const description = document.getElementById('poll-desc-input').value.trim();
      if (!title) return;
      closeModal();
      if (isEdit) editPoll(existing.pollId, title, description);
      else addPoll(title, description);
    });
  }

  function openConfirmDeleteModal(title, message, onConfirm) {
    openModal(`
      <div class="modal-header" style="background:var(--expense-red);">
        <span class="modal-title">${escapeHtml(title)}</span>
        <button type="button" class="modal-close-btn" id="modal-close-x">✕</button>
      </div>
      <div class="modal-body">
        <p style="font-size:15px;color:var(--text-primary);">${escapeHtml(message)}</p>
      </div>
      <div class="modal-footer">
        <button type="button" id="modal-cancel" class="btn btn-text">বাতিল</button>
        <button type="button" id="modal-confirm-del" class="btn btn-red">হ্যাঁ, ডিলিট করুন</button>
      </div>
    `);
    document.getElementById('modal-close-x').addEventListener('click', closeModal);
    document.getElementById('modal-cancel').addEventListener('click', closeModal);
    document.getElementById('modal-confirm-del').addEventListener('click', () => {
      closeModal();
      onConfirm();
    });
  }

  function openNotificationPopupModal(notif) {
    openModal(`
      <div class="modal-header">
        <span class="modal-title">🔔 ${escapeHtml(notif.title || 'নতুন আপডেট')}</span>
        <button type="button" class="modal-close-btn" id="modal-close-x">✕</button>
      </div>
      <div class="modal-body">
        <p style="font-size:15px;color:var(--text-primary);line-height:1.5;">${escapeHtml(notif.body)}</p>
      </div>
      <div class="modal-footer">
        <button type="button" id="modal-ok-notif" class="btn btn-primary btn-full" style="margin-top:0;">ঠিক আছে</button>
      </div>
    `);
    document.getElementById('modal-close-x').addEventListener('click', closeModal);
    document.getElementById('modal-ok-notif').addEventListener('click', closeModal);
  }

  // ==================== BREAKDOWN & FILTER MODAL ====================
  function openBreakdownModal(initialTab = 0) {
    state.breakdownTab = initialTab;
    renderBreakdownModal();
  }

  function renderBreakdownModal() {
    const years = ['সকল', '2026', '2025', '2024', '2027'];
    const months = ['সকল', ...BENGALI_MONTHS];

    const filteredDonations = state.donations.filter((d) => {
      const fDate = formatDateDisplay(d.date, d.month);
      const matchYear = state.filterYear === 'সকল' || String(d.year).includes(state.filterYear);
      const matchMonth = state.filterMonth === 'সকল' || String(d.month).toLowerCase() === state.filterMonth.toLowerCase();
      const search = state.filterDate.trim();
      const matchDate = !search || String(d.date).includes(search) || fDate.includes(search);
      return matchYear && matchMonth && matchDate;
    });

    const filteredExpenses = state.expenses.filter((e) => {
      const fDate = formatDateDisplay(e.date, e.month);
      const matchYear = state.filterYear === 'সকল' || String(e.year).includes(state.filterYear);
      const matchMonth = state.filterMonth === 'সকল' || String(e.month).toLowerCase() === state.filterMonth.toLowerCase();
      const search = state.filterDate.trim();
      const matchDate = !search || String(e.date).includes(search) || fDate.includes(search);
      return matchYear && matchMonth && matchDate;
    });

    const sumDon = filteredDonations.reduce((s, d) => s + d.amount, 0);
    const sumExp = filteredExpenses.reduce((s, e) => s + e.amount, 0);
    const net = sumDon - sumExp;

    openModal(`
      <div class="modal-header">
        <span class="modal-title">📊 হিসাব ও ফিল্টার রিপোর্ট</span>
        <button type="button" class="modal-close-btn" id="modal-close-x">✕</button>
      </div>

      <div class="modal-body" style="padding:12px;">
        <div style="font-size:12px;font-weight:700;color:var(--text-secondary);">বছর ও মাস নির্বাচন:</div>
        <div class="chip-row" id="year-chips">
          ${years.map((y) => `<button type="button" class="filter-chip ${state.filterYear === y ? 'active' : ''}" data-year="${y}">${y === 'সকল' ? 'সকল বছর' : y}</button>`).join('')}
        </div>
        <div class="chip-row" id="month-chips">
          ${months.map((m) => `<button type="button" class="filter-chip ${state.filterMonth === m ? 'active' : ''}" data-month="${m}">${m === 'সকল' ? 'সকল মাস' : m}</button>`).join('')}
        </div>

        <div style="display:flex;gap:8px;margin-top:8px;align-items:center;">
          <input type="text" id="filter-date-input" class="text-input" value="${escapeHtml(state.filterDate)}" placeholder="তারিখ দিয়ে খুঁজুন (যেমন: 25/12/2026)" style="padding:8px 12px;font-size:13px;" />
          <button type="button" id="reset-filter-btn" class="btn btn-outline" style="white-space:nowrap;">রিসেট</button>
        </div>

        <div class="summary-grid-2" style="margin-top:10px;">
          <div class="card" style="padding:10px;background:var(--donation-green-bg);">
            <div style="font-size:11px;color:var(--text-secondary);">ফিল্টারড ডোনেশন</div>
            <div class="green-text" style="font-size:16px;font-weight:800;">+ ${formatTaka(sumDon)}</div>
          </div>
          <div class="card" style="padding:10px;background:var(--expense-red-bg);">
            <div style="font-size:11px;color:var(--text-secondary);">ফিল্টারড অনুদান</div>
            <div class="red-text" style="font-size:16px;font-weight:800;">- ${formatTaka(sumExp)}</div>
          </div>
        </div>
        <div class="card" style="margin-top:8px;padding:10px;background:var(--balance-gold-bg);display:flex;justify-content:space-between;align-items:center;">
          <span style="font-size:12px;font-weight:700;">ফিল্টারড নিট ব্যালেন্স</span>
          <span style="font-size:16px;font-weight:800;color:${net >= 0 ? 'var(--village-green-dark)' : 'var(--expense-red)'};">${formatTaka(net)}</span>
        </div>

        <div class="tab-row">
          <button type="button" class="tab-btn ${state.breakdownTab === 0 ? 'active' : ''}" data-tab="0">ডোনেশন (${toBengaliNumber(filteredDonations.length)})</button>
          <button type="button" class="tab-btn ${state.breakdownTab === 1 ? 'active' : ''}" data-tab="1">অনুদান (${toBengaliNumber(filteredExpenses.length)})</button>
          <button type="button" class="tab-btn ${state.breakdownTab === 2 ? 'active' : ''}" data-tab="2">সকল লেনদেন</button>
        </div>

        <div class="stack-list">
          ${(state.breakdownTab === 0 || state.breakdownTab === 2) ? (
            filteredDonations.length === 0 && state.breakdownTab === 0
              ? '<div class="empty-card">কোনো হিসাব নেই</div>'
              : filteredDonations.map((d) => `
                  <div class="history-row">
                    <div style="min-width:0;flex:1;">
                      <div style="font-weight:700;font-size:14px;">${escapeHtml(d.memberName || 'সদস্য ডোনেশন')}</div>
                      <div style="font-size:12px;color:var(--text-secondary);">${escapeHtml(formatDateDisplay(d.date, d.month))} • ${escapeHtml(d.month)} ${escapeHtml(d.year)}</div>
                      ${d.donorName ? `<span class="outsource-tag">আউটসোর্স: ${escapeHtml(d.donorName)}</span>` : ''}
                    </div>
                    <div style="display:flex;align-items:center;gap:4px;">
                      <span class="green-text" style="font-weight:800;">+ ${formatTaka(d.amount)}</span>
                      ${isAdmin() ? `
                        <button type="button" class="icon-btn-sm" data-bk-edit-don="${escapeHtml(d.donationId)}">✏️</button>
                        <button type="button" class="icon-btn-sm" data-bk-del-don="${escapeHtml(d.donationId)}">🗑️</button>
                      ` : ''}
                    </div>
                  </div>
                `).join('')
          ) : ''}

          ${(state.breakdownTab === 1 || state.breakdownTab === 2) ? (
            filteredExpenses.length === 0 && state.breakdownTab === 1
              ? '<div class="empty-card">কোনো ইভেন্ট বা খরচের হিসাব নেই</div>'
              : filteredExpenses.map((e) => `
                  <div class="history-row">
                    <div style="min-width:0;flex:1;">
                      <div style="font-weight:700;font-size:14px;">${escapeHtml(e.title)}</div>
                      <div style="font-size:12px;color:var(--text-secondary);">${escapeHtml(formatDateDisplay(e.date, e.month))} • ${escapeHtml(e.month)} ${escapeHtml(e.year)}</div>
                    </div>
                    <div style="display:flex;align-items:center;gap:4px;">
                      <span class="red-text" style="font-weight:800;">- ${formatTaka(e.amount)}</span>
                      ${isAdmin() ? `
                        <button type="button" class="icon-btn-sm" data-bk-edit-exp="${escapeHtml(e.expenseId)}">✏️</button>
                        <button type="button" class="icon-btn-sm" data-bk-del-exp="${escapeHtml(e.expenseId)}">🗑️</button>
                      ` : ''}
                    </div>
                  </div>
                `).join('')
          ) : ''}
        </div>
      </div>

      <div class="modal-footer">
        <button type="button" id="modal-bottom-close" class="btn btn-primary btn-full" style="margin-top:0;">বন্ধ করুন</button>
      </div>
    `);

    document.getElementById('modal-close-x').addEventListener('click', closeModal);
    document.getElementById('modal-bottom-close').addEventListener('click', closeModal);

    document.querySelectorAll('[data-year]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.filterYear = btn.getAttribute('data-year');
        renderBreakdownModal();
      });
    });

    document.querySelectorAll('[data-month]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.filterMonth = btn.getAttribute('data-month');
        renderBreakdownModal();
      });
    });

    document.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.breakdownTab = parseInt(btn.getAttribute('data-tab'), 10);
        renderBreakdownModal();
      });
    });

    const dateInput = document.getElementById('filter-date-input');
    dateInput.addEventListener('input', () => {
      state.filterDate = dateInput.value;
      renderBreakdownModal();
      const nextInput = document.getElementById('filter-date-input');
      if (nextInput) {
        nextInput.focus();
        nextInput.setSelectionRange(nextInput.value.length, nextInput.value.length);
      }
    });

    document.getElementById('reset-filter-btn').addEventListener('click', () => {
      state.filterYear = 'সকল';
      state.filterMonth = 'সকল';
      state.filterDate = '';
      renderBreakdownModal();
    });

    if (isAdmin()) {
      document.querySelectorAll('[data-bk-edit-don]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const don = state.donations.find((x) => x.donationId === btn.getAttribute('data-bk-edit-don'));
          if (don) openEditDonationModal(don);
        });
      });
      document.querySelectorAll('[data-bk-del-don]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const don = state.donations.find((x) => x.donationId === btn.getAttribute('data-bk-del-don'));
          if (don) {
            openConfirmDeleteModal('ডোনেশন মুছে ফেলবেন?', `এই ${formatTaka(don.amount)} টাকার ডোনেশনটি মুছে ফেলতে চান?`, () => deleteDonation(don.donationId));
          }
        });
      });
      document.querySelectorAll('[data-bk-edit-exp]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const exp = state.expenses.find((x) => x.expenseId === btn.getAttribute('data-bk-edit-exp'));
          if (exp) openExpenseModal(exp);
        });
      });
      document.querySelectorAll('[data-bk-del-exp]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const exp = state.expenses.find((x) => x.expenseId === btn.getAttribute('data-bk-del-exp'));
          if (exp) {
            openConfirmDeleteModal('অনুদান এন্ট্রি মুছবেন?', `আপনি কি '${exp.title}' অনুদান পোস্টটি মুছে ফেলতে চান?`, () => deleteExpense(exp.expenseId));
          }
        });
      });
    }
  }

  // ==================== CRUD ACTIONS ====================
  function persistLocalCache() {
    saveJsonStorage(STORAGE.CACHE_DATA, {
      members: state.members,
      donations: state.donations,
      expenses: state.expenses,
      polls: state.polls
    });
    renderDashboard();
  }

  function addMember(name, fatherName, mobile) {
    const generatedId = `MEM-${Date.now()}`;
    state.members = [...state.members, { memberId: generatedId, name, fatherName, mobile, totalDeposit: 0 }];
    persistLocalCache();
    postAction({
      action: 'addMember',
      MemberID: generatedId,
      id: generatedId,
      memberId: generatedId,
      Name: name,
      name,
      FatherName: fatherName,
      fatherName,
      Mobile: mobile,
      mobile
    }, 'সদস্য যোগ করা হচ্ছে...').catch(() => {});
  }

  function editMember(id, name, fatherName, mobile) {
    state.members = state.members.map((m) => (m.memberId === id ? { ...m, name, fatherName, mobile } : m));
    persistLocalCache();
    postAction({
      action: 'editMember',
      MemberID: id,
      id,
      memberId: id,
      Name: name,
      name,
      FatherName: fatherName,
      fatherName,
      Mobile: mobile,
      mobile
    }, 'সদস্য তথ্য আপডেট হচ্ছে...').catch(() => {});
  }

  function deleteMember(id) {
    state.members = state.members.filter((m) => m.memberId !== id);
    persistLocalCache();
    postAction({
      action: 'deleteMember',
      MemberID: id,
      id,
      memberId: id
    }, 'সদস্য মুছে ফেলা হচ্ছে...').catch(() => {});
  }

  function addDonation(member, amount, date, month, year, donorName = '') {
    const generatedId = `DON-${Date.now()}`;
    state.donations = [...state.donations, {
      donationId: generatedId,
      date,
      month,
      year,
      memberId: member.memberId,
      memberName: member.name,
      amount,
      donorName
    }];
    state.members = state.members.map((m) => (
      m.memberId === member.memberId ? { ...m, totalDeposit: (Number(m.totalDeposit) || 0) + amount } : m
    ));
    persistLocalCache();
    postAction({
      action: 'addDonation',
      DonationID: generatedId,
      id: generatedId,
      donationId: generatedId,
      MemberID: member.memberId,
      memberId: member.memberId,
      MemberName: member.name,
      memberName: member.name,
      Amount: amount,
      amount,
      Date: date,
      date,
      Month: month,
      month,
      Year: year,
      year,
      DonorName: donorName,
      donorName
    }, 'ডোনেশন জমা হচ্ছে...').catch(() => {});
  }

  function editDonation(id, memberId, memberName, amount, date, month, year, donorName = '') {
    state.donations = state.donations.map((d) => (
      d.donationId === id ? { ...d, amount, date, month, year, memberId, memberName, donorName } : d
    ));
    const memberTotal = state.donations.filter((d) => d.memberId === memberId).reduce((s, d) => s + d.amount, 0);
    state.members = state.members.map((m) => (m.memberId === memberId ? { ...m, totalDeposit: memberTotal } : m));
    persistLocalCache();
    postAction({
      action: 'editDonation',
      DonationID: id,
      id,
      donationId: id,
      MemberID: memberId,
      memberId,
      MemberName: memberName,
      memberName,
      Amount: amount,
      amount,
      Date: date,
      date,
      Month: month,
      month,
      Year: year,
      year,
      DonorName: donorName,
      donorName
    }, 'ডোনেশন আপডেট হচ্ছে...').catch(() => {});
  }

  function deleteDonation(id) {
    const target = state.donations.find((d) => d.donationId === id);
    state.donations = state.donations.filter((d) => d.donationId !== id);
    if (target) {
      const memberTotal = state.donations.filter((d) => d.memberId === target.memberId).reduce((s, d) => s + d.amount, 0);
      state.members = state.members.map((m) => (m.memberId === target.memberId ? { ...m, totalDeposit: memberTotal } : m));
    }
    persistLocalCache();
    postAction({
      action: 'deleteDonation',
      DonationID: id,
      id,
      donationId: id
    }, 'ডোনেশন মুছে ফেলা হচ্ছে...').catch(() => {});
  }

  function addExpense(title, description, amount, date, month, year) {
    const generatedId = `EXP-${Date.now()}`;
    state.expenses = [{ expenseId: generatedId, title, description, amount, date, month, year }, ...state.expenses];
    persistLocalCache();
    postAction({
      action: 'addExpense',
      ExpenseID: generatedId,
      id: generatedId,
      expenseId: generatedId,
      Title: title,
      title,
      Description: description,
      description,
      Amount: amount,
      amount,
      Date: date,
      date,
      Month: month,
      month,
      Year: year,
      year
    }, 'অনুদান / খরচ যোগ করা হচ্ছে...').catch(() => {});
  }

  function editExpense(id, title, description, amount, date, month, year) {
    state.expenses = state.expenses.map((e) => (
      e.expenseId === id ? { ...e, title, description, amount, date, month, year } : e
    ));
    persistLocalCache();
    postAction({
      action: 'editExpense',
      ExpenseID: id,
      id,
      expenseId: id,
      Title: title,
      title,
      Description: description,
      description,
      Amount: amount,
      amount,
      Date: date,
      date,
      Month: month,
      month,
      Year: year,
      year
    }, 'অনুদান আপডেট হচ্ছে...').catch(() => {});
  }

  function deleteExpense(id) {
    state.expenses = state.expenses.filter((e) => e.expenseId !== id);
    persistLocalCache();
    postAction({
      action: 'deleteExpense',
      ExpenseID: id,
      id,
      expenseId: id
    }, 'অনুদান মুছে ফেলা হচ্ছে...').catch(() => {});
  }

  // --- POLL CRUD & VOTE ---
  function addPoll(title, description) {
    const generatedId = `POLL-${Date.now()}`;
    const def = getCurrentDateStrings();
    state.polls = [...state.polls, {
      pollId: generatedId,
      title,
      description,
      yesVotes: 0,
      noVotes: 0,
      date: def.date
    }];
    persistLocalCache();
    postAction({
      action: 'addPoll',
      PollID: generatedId,
      id: generatedId,
      pollId: generatedId,
      Title: title,
      title,
      Description: description,
      description,
      Date: def.date,
      date: def.date
    }, 'নতুন ভোট চালু হচ্ছে...').catch(() => {});
  }

  function editPoll(id, title, description) {
    state.polls = state.polls.map((p) => (p.pollId === id ? { ...p, title, description } : p));
    persistLocalCache();
    postAction({
      action: 'editPoll',
      PollID: id,
      id,
      pollId: id,
      Title: title,
      title,
      Description: description,
      description
    }, 'ভোট আপডেট হচ্ছে...').catch(() => {});
  }

  function deletePoll(id) {
    state.polls = state.polls.filter((p) => p.pollId !== id);
    persistLocalCache();
    postAction({
      action: 'deletePoll',
      PollID: id,
      id,
      pollId: id
    }, 'ভোট মুছে ফেলা হচ্ছে...').catch(() => {});
  }

  function castPollVote(poll, choice) {
    if (state.votedPolls[poll.pollId]) {
      showToast('আপনি ইতিমধ্যেই এই বিষয়ে ভোট দিয়েছেন');
      return;
    }

    state.votedPolls[poll.pollId] = choice;
    saveJsonStorage(STORAGE.VOTED_POLLS, state.votedPolls);

    state.polls = state.polls.map((p) => {
      if (p.pollId === poll.pollId) {
        return {
          ...p,
          yesVotes: choice === 'yes' ? (Number(p.yesVotes) || 0) + 1 : (Number(p.yesVotes) || 0),
          noVotes: choice === 'no' ? (Number(p.noVotes) || 0) + 1 : (Number(p.noVotes) || 0)
        };
      }
      return p;
    });
    persistLocalCache();

    postAction({
      action: 'votePoll',
      PollID: poll.pollId,
      id: poll.pollId,
      pollId: poll.pollId,
      choice
    }, 'আপনার ভোট জমা হচ্ছে...').catch(() => {});
  }

  // ==================== CLIPBOARD COPY ====================
  function copyBkashNumber() {
    const onCopied = () => showToast('নম্বর কপি হয়েছে');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(BKASH_NUMBER).then(onCopied).catch(() => {
        fallbackCopyText(BKASH_NUMBER);
        onCopied();
      });
    } else {
      fallbackCopyText(BKASH_NUMBER);
      onCopied();
    }
  }

  function fallbackCopyText(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (_) {}
    document.body.removeChild(ta);
  }

  // ==================== PEERJS AUDIO VOICE ROOM (পাটওয়ারী সংসদ) ====================
  const voice = {
    peer: null,
    localStream: null,
    isHost: false,
    myName: '',
    isMuted: false,
    isSpeakerOn: true,
    isHandRaised: false,
    isGlobalMuted: false,
    allowedByHost: false,
    connections: new Map(), // peerId -> DataConnection (host uses this)
    hostConn: null,         // participant's DataConnection to host
    calls: new Map(),       // peerId -> MediaConnection
    participants: []        // [{ id, name, isHost, isMuted, isHandRaised, allowedByHost }]
  };

  function openMeetingModal() {
    const backdrop = document.getElementById('voice-room-backdrop');
    if (!backdrop) return;
    backdrop.classList.remove('hidden');
    if (!voice.peer) {
      document.getElementById('voice-lobby-view')?.classList.remove('hidden');
      document.getElementById('voice-active-view')?.classList.add('hidden');
      document.getElementById('voice-room-status').textContent = 'অডিও ভয়েস রুম';
      const errEl = document.getElementById('voice-lobby-error');
      if (errEl) errEl.classList.add('hidden');
    }
  }

  function closeLobbyModal() {
    if (voice.peer) {
      leaveVoiceRoom(false);
    } else {
      document.getElementById('voice-room-backdrop')?.classList.add('hidden');
    }
  }

  function showVoiceLobbyError(msg) {
    const el = document.getElementById('voice-lobby-error');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
  }

  function showVoiceAlert(msg) {
    const el = document.getElementById('voice-alert-strip');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
    setTimeout(() => {
      if (el.textContent === msg) el.classList.add('hidden');
    }, 5000);
  }

  async function requestMicStream() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('আপনার ব্রাউজার মাইক্রোফোন সাপোর্ট করে না');
    }
    return navigator.mediaDevices.getUserMedia({ audio: true, video: false });
  }

  function attachRemoteAudio(peerId, stream) {
    const pool = document.getElementById('voice-audio-pool');
    if (!pool) return;
    let audio = document.getElementById(`vaudio-${peerId}`);
    if (!audio) {
      audio = document.createElement('audio');
      audio.id = `vaudio-${peerId}`;
      audio.autoplay = true;
      audio.playsInline = true;
      pool.appendChild(audio);
    }
    audio.srcObject = stream;
    audio.volume = voice.isSpeakerOn ? 1 : 0.25;
    audio.play().catch(() => {});
  }

  function removeRemoteAudio(peerId) {
    const audio = document.getElementById(`vaudio-${peerId}`);
    if (audio) {
      audio.srcObject = null;
      audio.remove();
    }
  }

  function enterActiveVoiceUI() {
    document.getElementById('voice-lobby-view')?.classList.add('hidden');
    document.getElementById('voice-active-view')?.classList.remove('hidden');
    document.getElementById('voice-host-controls')?.classList.toggle('hidden', !voice.isHost);
    document.getElementById('voice-hand-btn')?.classList.toggle('hidden', voice.isHost);
    document.getElementById('voice-room-status').textContent = voice.isHost
      ? 'আপনি এই মিটিংয়ের হোস্ট'
      : 'লাইভ অডিও কলে যুক্ত আছেন';
    updateVoiceControlButtons();
    renderVoiceParticipants();
  }

  function updateVoiceControlButtons() {
    const micBtn = document.getElementById('voice-mic-btn');
    const micIcon = document.getElementById('voice-mic-icon');
    const micLabel = document.getElementById('voice-mic-label');
    const lockedByHost = !voice.isHost && voice.isGlobalMuted && !voice.allowedByHost;

    if (voice.localStream) {
      voice.localStream.getAudioTracks().forEach((t) => {
        t.enabled = !voice.isMuted && !lockedByHost;
      });
    }

    if (micBtn && micIcon && micLabel) {
      const effectivelyMuted = voice.isMuted || lockedByHost;
      micBtn.classList.toggle('muted', effectivelyMuted);
      micBtn.disabled = lockedByHost;
      micIcon.textContent = lockedByHost ? '🔒' : (effectivelyMuted ? '🔇' : '🎙️');
      micLabel.textContent = lockedByHost ? 'লক (মিউট)' : (effectivelyMuted ? 'মাইক বন্ধ' : 'মাইক চালু');
    }

    const spBtn = document.getElementById('voice-speaker-btn');
    const spIcon = document.getElementById('voice-speaker-icon');
    const spLabel = document.getElementById('voice-speaker-label');
    if (spBtn && spIcon && spLabel) {
      spBtn.classList.toggle('active', voice.isSpeakerOn);
      spIcon.textContent = voice.isSpeakerOn ? '🔊' : '🔈';
      spLabel.textContent = voice.isSpeakerOn ? 'স্পিকার অন' : 'স্পিকার কম';
    }

    const handBtn = document.getElementById('voice-hand-btn');
    const handLabel = document.getElementById('voice-hand-label');
    if (handBtn && handLabel) {
      handBtn.classList.toggle('hand-active', voice.isHandRaised);
      handLabel.textContent = voice.isHandRaised ? 'হাত নামান' : 'হ্যান্ড রেইজ';
    }
  }

  function renderVoiceParticipants() {
    const list = document.getElementById('voice-participants-list');
    const countEl = document.getElementById('voice-participant-count');
    if (!list || !countEl) return;

    countEl.textContent = toBengaliNumber(voice.participants.length);
    list.innerHTML = voice.participants.map((p) => {
      const isMe = voice.peer && p.id === voice.peer.id;
      const locked = !p.isHost && voice.isGlobalMuted && !p.allowedByHost;
      const muted = p.isMuted || locked;
      return `
        <div class="voice-participant-row ${p.isHandRaised ? 'is-hand-raised' : ''}">
          <div class="vp-left">
            <div class="vp-avatar">${p.isHost ? '👑' : '👤'}</div>
            <div class="vp-info">
              <div class="vp-name-row">
                <span class="vp-name">${escapeHtml(p.name)}${isMe ? ' (আপনি)' : ''}</span>
                ${p.isHost ? '<span class="vp-badge vp-badge-host">হোস্ট</span>' : ''}
                ${p.isHandRaised ? '<span class="vp-badge vp-badge-hand">✋ হাত তুলেছেন</span>' : ''}
              </div>
              <div class="vp-status">${muted ? '🔇 মিউট' : '🎙️ কথা বলতে পারবেন'}</div>
            </div>
          </div>
          <div class="vp-actions">
            ${(voice.isHost && !p.isHost) ? `
              ${locked || p.isMuted
                ? `<button type="button" class="vp-host-btn allow" data-allow-peer="${escapeHtml(p.id)}">আনমিউট</button>`
                : `<button type="button" class="vp-host-btn mute" data-mute-peer="${escapeHtml(p.id)}">মিউট</button>`
              }
              ${p.isHandRaised ? `<button type="button" class="vp-host-btn" data-lower-peer="${escapeHtml(p.id)}">হাত নামান</button>` : ''}
            ` : ''}
          </div>
        </div>
      `;
    }).join('');

    if (voice.isHost) {
      list.querySelectorAll('[data-allow-peer]').forEach((btn) => {
        btn.addEventListener('click', () => hostToggleParticipantMute(btn.getAttribute('data-allow-peer'), false));
      });
      list.querySelectorAll('[data-mute-peer]').forEach((btn) => {
        btn.addEventListener('click', () => hostToggleParticipantMute(btn.getAttribute('data-mute-peer'), true));
      });
      list.querySelectorAll('[data-lower-peer]').forEach((btn) => {
        btn.addEventListener('click', () => hostLowerHand(btn.getAttribute('data-lower-peer')));
      });
    }
  }

  function broadcastRoomState() {
    if (!voice.isHost) return;
    const msg = {
      type: 'roomState',
      isGlobalMuted: voice.isGlobalMuted,
      participants: voice.participants
    };
    voice.connections.forEach((conn) => {
      try { if (conn.open) conn.send(msg); } catch (_) {}
    });
    renderVoiceParticipants();
  }

  function hostToggleParticipantMute(peerId, shouldMute) {
    voice.participants = voice.participants.map((p) => {
      if (p.id === peerId) {
        return {
          ...p,
          isMuted: shouldMute,
          allowedByHost: !shouldMute,
          isHandRaised: shouldMute ? p.isHandRaised : false
        };
      }
      return p;
    });
    const conn = voice.connections.get(peerId);
    if (conn && conn.open) {
      conn.send({ type: shouldMute ? 'forceMute' : 'allowSpeak' });
    }
    broadcastRoomState();
  }

  function hostLowerHand(peerId) {
    voice.participants = voice.participants.map((p) => (p.id === peerId ? { ...p, isHandRaised: false } : p));
    const conn = voice.connections.get(peerId);
    if (conn && conn.open) conn.send({ type: 'lowerHand' });
    broadcastRoomState();
  }

  async function startVoiceAsHost() {
    const nameInput = document.getElementById('voice-user-name');
    const name = (nameInput?.value || '').trim();
    if (!name) {
      showVoiceLobbyError('মিটিংয়ে যোগ দিতে অবশ্যই আপনার নাম লিখুন');
      return;
    }
    if (typeof Peer === 'undefined') {
      showVoiceLobbyError('অডিও সিস্টেম লোড হচ্ছে, কয়েক সেকেন্ড পর আবার চেষ্টা করুন');
      return;
    }

    try {
      voice.localStream = await requestMicStream();
    } catch (err) {
      showVoiceLobbyError('মাইক্রোফোন পারমিশন পাওয়া যায়নি: অনুগ্রহ করে মাইক্রোফোন Allow করুন');
      return;
    }

    voice.isHost = true;
    voice.myName = name;
    voice.isMuted = false;
    voice.isGlobalMuted = false;
    voice.isHandRaised = false;
    voice.allowedByHost = true;

    const peer = new Peer(VOICE_HOST_PEER_ID, {
      config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] }
    });
    voice.peer = peer;

    peer.on('open', (id) => {
      voice.participants = [{
        id,
        name,
        isHost: true,
        isMuted: false,
        isHandRaised: false,
        allowedByHost: true
      }];
      enterActiveVoiceUI();
    });

    peer.on('connection', (conn) => {
      voice.connections.set(conn.peer, conn);
      conn.on('data', (data) => {
        if (!data || !data.type) return;
        if (data.type === 'join') {
          const exists = voice.participants.some((p) => p.id === conn.peer);
          if (!exists) {
            voice.participants.push({
              id: conn.peer,
              name: data.name || 'সদস্য',
              isHost: false,
              isMuted: voice.isGlobalMuted,
              isHandRaised: false,
              allowedByHost: !voice.isGlobalMuted
            });
          }
          broadcastRoomState();
        } else if (data.type === 'muteChange') {
          voice.participants = voice.participants.map((p) => (p.id === conn.peer ? { ...p, isMuted: !!data.isMuted } : p));
          broadcastRoomState();
        } else if (data.type === 'handRaise') {
          voice.participants = voice.participants.map((p) => (p.id === conn.peer ? { ...p, isHandRaised: !!data.isHandRaised } : p));
          if (data.isHandRaised) {
            const person = voice.participants.find((p) => p.id === conn.peer);
            const alertMsg = `✋ ${person?.name || 'একজন সদস্য'} কথা বলার অনুমতি চাচ্ছেন`;
            showVoiceAlert(alertMsg);
            voice.connections.forEach((c) => {
              try { if (c.open) c.send({ type: 'alert', message: alertMsg }); } catch (_) {}
            });
          }
          broadcastRoomState();
        }
      });
      conn.on('close', () => {
        voice.connections.delete(conn.peer);
        voice.calls.delete(conn.peer);
        voice.participants = voice.participants.filter((p) => p.id !== conn.peer);
        removeRemoteAudio(conn.peer);
        broadcastRoomState();
      });
    });

    peer.on('call', (call) => {
      call.answer(voice.localStream);
      voice.calls.set(call.peer, call);
      call.on('stream', (remoteStream) => attachRemoteAudio(call.peer, remoteStream));
      call.on('close', () => removeRemoteAudio(call.peer));
    });

    peer.on('error', (err) => {
      if (err && err.type === 'unavailable-id') {
        showVoiceLobbyError('একটি মিটিং ইতিমধ্যেই চলমান আছে! দয়া করে "Join Meeting" বাটনে ক্লিক করুন।');
      } else {
        showVoiceLobbyError('মিটিং শুরু করতে সমস্যা হয়েছে: ' + (err.message || err.type));
      }
      leaveVoiceRoom(true);
    });
  }

  async function joinVoiceMeeting() {
    const nameInput = document.getElementById('voice-user-name');
    const name = (nameInput?.value || '').trim();
    if (!name) {
      showVoiceLobbyError('মিটিংয়ে যোগ দিতে অবশ্যই আপনার নাম লিখুন');
      return;
    }
    if (typeof Peer === 'undefined') {
      showVoiceLobbyError('অডিও সিস্টেম লোড হচ্ছে, কয়েক সেকেন্ড পর আবার চেষ্টা করুন');
      return;
    }

    try {
      voice.localStream = await requestMicStream();
    } catch (err) {
      showVoiceLobbyError('মাইক্রোফোন পারমিশন পাওয়া যায়নি: অনুগ্রহ করে মাইক্রোফোন Allow করুন');
      return;
    }

    voice.isHost = false;
    voice.myName = name;
    voice.isMuted = false;
    voice.isGlobalMuted = false;
    voice.isHandRaised = false;
    voice.allowedByHost = false;

    const peer = new Peer({
      config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] }
    });
    voice.peer = peer;

    peer.on('open', () => {
      const conn = peer.connect(VOICE_HOST_PEER_ID, { reliable: true });
      voice.hostConn = conn;

      conn.on('open', () => {
        conn.send({ type: 'join', name });
        const call = peer.call(VOICE_HOST_PEER_ID, voice.localStream);
        voice.calls.set(VOICE_HOST_PEER_ID, call);
        call.on('stream', (remoteStream) => attachRemoteAudio(VOICE_HOST_PEER_ID, remoteStream));
        enterActiveVoiceUI();
      });

      conn.on('data', (data) => {
        if (!data || !data.type) return;
        if (data.type === 'roomState') {
          voice.isGlobalMuted = !!data.isGlobalMuted;
          voice.participants = Array.isArray(data.participants) ? data.participants : [];
          const me = voice.participants.find((p) => p.id === voice.peer?.id);
          if (me) {
            voice.allowedByHost = !!me.allowedByHost;
            voice.isHandRaised = !!me.isHandRaised;
            if (voice.isGlobalMuted && !voice.allowedByHost) {
              voice.isMuted = true;
            }
          }
          updateVoiceControlButtons();
          renderVoiceParticipants();
        } else if (data.type === 'forceMute') {
          voice.isMuted = true;
          voice.allowedByHost = false;
          updateVoiceControlButtons();
          showVoiceAlert('🔇 হোস্ট আপনার মাইক্রোফোন মিউট করেছেন');
        } else if (data.type === 'allowSpeak') {
          voice.isMuted = false;
          voice.allowedByHost = true;
          voice.isHandRaised = false;
          updateVoiceControlButtons();
          showVoiceAlert('🎙️ হোস্ট আপনাকে কথা বলার অনুমতি দিয়েছেন');
        } else if (data.type === 'lowerHand') {
          voice.isHandRaised = false;
          updateVoiceControlButtons();
        } else if (data.type === 'alert' && data.message) {
          showVoiceAlert(data.message);
        } else if (data.type === 'endMeeting') {
          showToast('হোস্ট মিটিংটি শেষ করেছেন');
          leaveVoiceRoom(false);
        }
      });

      conn.on('close', () => {
        showToast('হোস্টের সাথে সংযোগ বিচ্ছিন্ন হয়েছে');
        leaveVoiceRoom(false);
      });
    });

    peer.on('error', () => {
      showVoiceLobbyError('কোনো চলমান মিটিং পাওয়া যায়নি। আপনি চাইলে "Create Meeting" দিয়ে মিটিং শুরু করতে পারেন।');
      leaveVoiceRoom(true);
    });
  }

  function leaveVoiceRoom(keepBackdropOpen = false) {
    if (voice.isHost) {
      voice.connections.forEach((conn) => {
        try { if (conn.open) conn.send({ type: 'endMeeting' }); } catch (_) {}
      });
    }
    if (voice.localStream) {
      voice.localStream.getTracks().forEach((t) => t.stop());
      voice.localStream = null;
    }
    voice.calls.forEach((c) => { try { c.close(); } catch (_) {} });
    voice.calls.clear();
    voice.connections.forEach((c) => { try { c.close(); } catch (_) {} });
    voice.connections.clear();
    if (voice.hostConn) { try { voice.hostConn.close(); } catch (_) {} voice.hostConn = null; }
    if (voice.peer) { try { voice.peer.destroy(); } catch (_) {} voice.peer = null; }

    const pool = document.getElementById('voice-audio-pool');
    if (pool) pool.innerHTML = '';

    voice.isHost = false;
    voice.participants = [];
    voice.isHandRaised = false;
    voice.isMuted = false;

    document.getElementById('voice-active-view')?.classList.add('hidden');
    document.getElementById('voice-lobby-view')?.classList.remove('hidden');
    if (!keepBackdropOpen) {
      document.getElementById('voice-room-backdrop')?.classList.add('hidden');
    }
  }

  function toggleVoiceMic() {
    if (!voice.isHost && voice.isGlobalMuted && !voice.allowedByHost) {
      showToast('হোস্ট সবার মাইক্রোফোন লক করে রেখেছেন। কথা বলতে "হ্যান্ড রেইজ" করুন।');
      return;
    }
    voice.isMuted = !voice.isMuted;
    updateVoiceControlButtons();
    if (voice.isHost) {
      voice.participants = voice.participants.map((p) => (p.id === voice.peer?.id ? { ...p, isMuted: voice.isMuted } : p));
      broadcastRoomState();
    } else if (voice.hostConn && voice.hostConn.open) {
      voice.hostConn.send({ type: 'muteChange', isMuted: voice.isMuted });
    }
  }

  function toggleVoiceSpeaker() {
    voice.isSpeakerOn = !voice.isSpeakerOn;
    document.querySelectorAll('#voice-audio-pool audio').forEach((audio) => {
      audio.volume = voice.isSpeakerOn ? 1 : 0.25;
    });
    updateVoiceControlButtons();
  }

  function toggleHandRaise() {
    if (voice.isHost) return;
    voice.isHandRaised = !voice.isHandRaised;
    updateVoiceControlButtons();
    if (voice.hostConn && voice.hostConn.open) {
      voice.hostConn.send({ type: 'handRaise', isHandRaised: voice.isHandRaised });
    }
  }

  function hostMuteAll(shouldMuteAll) {
    if (!voice.isHost) return;
    voice.isGlobalMuted = shouldMuteAll;
    voice.participants = voice.participants.map((p) => {
      if (p.isHost) return p;
      return {
        ...p,
        isMuted: shouldMuteAll,
        allowedByHost: !shouldMuteAll
      };
    });
    voice.connections.forEach((conn) => {
      try { if (conn.open) conn.send({ type: shouldMuteAll ? 'forceMute' : 'allowSpeak' }); } catch (_) {}
    });
    broadcastRoomState();
    showVoiceAlert(shouldMuteAll ? '🔇 সবার মাইক্রোফোন লক করে মিউট করা হয়েছে' : '🎙️ সবার জন্য মাইক্রোফোন উন্মুক্ত করা হয়েছে');
  }

  // ==================== PWA INSTALL PROMPT & SERVICE WORKER ====================
  function isRunningStandalone() {
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true
    );
  }

  function isIosDevice() {
    const ua = window.navigator.userAgent || '';
    return /iphone|ipad|ipod/i.test(ua) && !window.MSStream;
  }

  function isAndroidDevice() {
    return /android/i.test(window.navigator.userAgent || '');
  }

  function isInAppBrowser() {
    if (isRunningStandalone()) return false;
    const ua = window.navigator.userAgent || '';
    return /imo|FBAN|FBAV|FB_IAB|Messenger|Instagram|WhatsApp|Telegram|MicroMessenger|Line\/|Snapchat|; wv\)/i.test(ua);
  }

  function getChromeIntentUrl() {
    const urlWithoutScheme = window.location.href.replace(/^https?:\/\//i, '');
    return `intent://${urlWithoutScheme}#Intent;scheme=https;package=com.android.chrome;end;`;
  }

  function openInChrome() {
    window.location.href = getChromeIntentUrl();
  }

  function evaluateInAppBanner() {
    const inAppBanner = document.getElementById('inapp-chrome-banner');
    const chromeBtn = document.getElementById('open-in-chrome-btn');
    if (!inAppBanner || !chromeBtn) return;

    if (isAndroidDevice() && isInAppBrowser()) {
      chromeBtn.setAttribute('href', getChromeIntentUrl());
      inAppBanner.classList.remove('hidden');
    } else {
      inAppBanner.classList.add('hidden');
    }
  }

  function evaluateInstallBanner() {
    evaluateInAppBanner();

    const banner = document.getElementById('pwa-install-banner');
    const descEl = document.getElementById('install-banner-desc');
    const installBtn = document.getElementById('pwa-install-btn');
    if (!banner || !descEl || !installBtn) return;

    if (isRunningStandalone() || state.appInstalledNow) {
      hideInstallBanner();
      return;
    }

    const activePrompt = deferredPrompt || window.__deferredInstallPrompt;
    if (isAndroidDevice() && isInAppBrowser()) {
      descEl.textContent = 'সহজে অ্যাপটি ইনস্টল করতে নিচের বাটনে ক্লিক করে Chrome-এ ওপেন করুন।';
    } else if (activePrompt) {
      descEl.textContent = '১ ক্লিকেই সরাসরি আপনার ফোনে অ্যাপটি ইনস্টল করুন';
    } else if (isIosDevice()) {
      descEl.textContent = "Share আইকনে ক্লিক করে 'Add to Home Screen' সিলেক্ট করুন";
    } else {
      descEl.textContent = 'মোবাইলে সরাসরি ব্যবহার করতে অ্যাপটি ইনস্টল করুন';
    }

    installBtn.classList.remove('hidden');
    banner.style.display = 'flex';
    banner.classList.remove('hidden');
    document.body.classList.add('install-banner-visible');
  }

  function hideInstallBanner() {
    const banner = document.getElementById('pwa-install-banner');
    if (banner) {
      banner.classList.add('hidden');
      banner.style.display = 'none';
    }
    const inAppBanner = document.getElementById('inapp-chrome-banner');
    if (inAppBanner) {
      inAppBanner.classList.add('hidden');
    }
    document.body.classList.remove('install-banner-visible');
  }

  async function triggerNativeInstall() {
    if (isAndroidDevice() && isInAppBrowser()) {
      openInChrome();
      return;
    }

    const promptEvent = deferredPrompt || window.__deferredInstallPrompt;
    if (promptEvent) {
      try {
        promptEvent.prompt();
        const choiceResult = await promptEvent.userChoice;
        if (choiceResult && choiceResult.outcome === 'accepted') {
          state.appInstalledNow = true;
          hideInstallBanner();
        }
        deferredPrompt = null;
        window.__deferredInstallPrompt = null;
      } catch (_) {}
      return;
    }

    if (isIosDevice()) {
      showToast("নিচের Share আইকনে ক্লিক করে 'Add to Home Screen' সিলেক্ট করুন");
    } else {
      showToast('ইনস্টল প্রম্পট প্রস্তুত হচ্ছে, অনুগ্রহ করে কয়েক সেকেন্ড পর আবার চাপুন');
    }
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('./sw.js', { scope: './' }).then((reg) => {
      if (reg.waiting) {
        promptPwaUpdate(reg.waiting);
      }
      reg.addEventListener('updatefound', () => {
        const newWorker = reg.installing;
        if (!newWorker) return;
        newWorker.addEventListener('statechange', () => {
          if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
            promptPwaUpdate(newWorker);
          }
        });
      });

      setInterval(() => {
        reg.update().catch(() => {});
      }, 60 * 1000);
    }).catch(() => {});

    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    });
  }

  function promptPwaUpdate(worker) {
    state.swWaitingWorker = worker;
    const banner = document.getElementById('pwa-update-banner');
    if (banner) banner.classList.remove('hidden');
  }

  // ==================== INITIALIZATION ====================
  function init() {
    const cached = loadJsonStorage(STORAGE.CACHE_DATA, null);
    if (cached) {
      state.members = Array.isArray(cached.members) ? cached.members : [];
      state.donations = Array.isArray(cached.donations) ? cached.donations : [];
      state.expenses = Array.isArray(cached.expenses) ? cached.expenses : [];
      state.polls = Array.isArray(cached.polls) ? cached.polls : [];
    }

    document.addEventListener('pointerdown', unlockAudio);
    document.addEventListener('keydown', unlockAudio);

    document.getElementById('login-form').addEventListener('submit', (e) => {
      e.preventDefault();
      handleLoginSubmit(document.getElementById('pin-input').value);
    });

    document.getElementById('toggle-pin-visibility').addEventListener('click', () => {
      const input = document.getElementById('pin-input');
      input.type = input.type === 'password' ? 'text' : 'password';
    });

    // Header & Voice Room ("পাটওয়ারী সংসদ") actions
    document.getElementById('sangsad-meet-btn').addEventListener('click', openMeetingModal);
    document.getElementById('voice-close-lobby-btn').addEventListener('click', closeLobbyModal);
    document.getElementById('voice-create-btn').addEventListener('click', startVoiceAsHost);
    document.getElementById('voice-join-btn').addEventListener('click', joinVoiceMeeting);
    document.getElementById('voice-mic-btn').addEventListener('click', toggleVoiceMic);
    document.getElementById('voice-speaker-btn').addEventListener('click', toggleVoiceSpeaker);
    document.getElementById('voice-hand-btn').addEventListener('click', toggleHandRaise);
    document.getElementById('voice-leave-btn').addEventListener('click', () => leaveVoiceRoom(false));
    document.getElementById('host-mute-all-btn').addEventListener('click', () => hostMuteAll(true));
    document.getElementById('host-allow-all-btn').addEventListener('click', () => hostMuteAll(false));

    document.getElementById('refresh-btn').addEventListener('click', () => fetchData(false));
    document.getElementById('logout-btn').addEventListener('click', handleLogout);

    // PWA Install Prompt Banner & In-App Chrome Redirect actions
    document.getElementById('pwa-install-btn').addEventListener('click', triggerNativeInstall);
    document.getElementById('open-in-chrome-btn').addEventListener('click', (e) => {
      e.currentTarget.setAttribute('href', getChromeIntentUrl());
    });
    try {
      const dmQuery = window.matchMedia('(display-mode: standalone)');
      if (dmQuery.addEventListener) dmQuery.addEventListener('change', evaluateInstallBanner);
    } catch (_) {}

    // Top Summary cards -> Breakdown Modal
    document.getElementById('card-total-donation').addEventListener('click', () => openBreakdownModal(0));
    document.getElementById('card-total-expense').addEventListener('click', () => openBreakdownModal(1));
    document.getElementById('card-balance').addEventListener('click', () => openBreakdownModal(2));

    // bKash Copy
    document.getElementById('copy-bkash-btn').addEventListener('click', copyBkashNumber);

    // See More Members
    document.getElementById('see-more-members-btn').addEventListener('click', () => {
      state.showAllMembers = true;
      renderMembersList();
    });

    // Admin trigger buttons
    document.getElementById('header-add-member-btn').addEventListener('click', () => openMemberModal(null));
    document.getElementById('fab-add-member').addEventListener('click', () => openMemberModal(null));
    document.getElementById('header-add-expense-btn').addEventListener('click', () => openExpenseModal(null));
    document.getElementById('fab-add-expense').addEventListener('click', () => openExpenseModal(null));
    document.getElementById('header-add-poll-btn').addEventListener('click', () => openPollModal(null));

    // Close modal when tapping backdrop
    document.getElementById('modal-backdrop').addEventListener('click', (e) => {
      if (e.target.id === 'modal-backdrop') closeModal();
    });

    // PWA reload button
    document.getElementById('pwa-reload-btn').addEventListener('click', () => {
      if (state.swWaitingWorker) {
        state.swWaitingWorker.postMessage({ type: 'SKIP_WAITING' });
      } else {
        window.location.reload();
      }
    });

    // Visibility resume -> silent sync
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && state.isLoggedIn && !state.isSyncing) {
        fetchData(true);
      }
    });

    registerServiceWorker();
    evaluateInstallBanner();
    showActiveView();

    if (state.isLoggedIn) {
      requestNotificationPermissionOnce();
      fetchData(false);
      startBackgroundPolling();
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();