(() => {
  'use strict';

  const API_URL = 'https://script.google.com/macros/s/AKfycbxrmeawm6xM6ka5gCwywfA_n7vkGLFGTV3tyyQwehVTrQz3XaFHtsihzdfao29DqkXy/exec';
  const BKASH_NUMBER = '01677957361';
  const JITSI_MEET_URL = 'https://meet.jit.si/PatwariSangsad2026#config.prejoinPageEnabled=false&config.startWithAudioMuted=false';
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
  // ---- Persistent login (stays logged in until the user presses Logout) ----
  const LOGIN_COOKIE = 'patwari_login';
  function readLoginCookie() {
    try {
      const m = document.cookie.match(new RegExp('(?:^|; )' + LOGIN_COOKIE + '=([^;]*)'));
      return m ? decodeURIComponent(m[1]) : '';
    } catch (_) { return ''; }
  }
  function writeLoginCookie(role) {
    try {
      const path = window.location.pathname.replace(/[^/]*$/, '') || '/';
      if (role) {
        document.cookie = LOGIN_COOKIE + '=' + encodeURIComponent(role) +
          '; max-age=' + (60 * 60 * 24 * 3650) + '; path=' + path + '; SameSite=Lax; Secure';
      } else {
        document.cookie = LOGIN_COOKIE + '=; max-age=0; path=' + path + '; SameSite=Lax; Secure';
      }
    } catch (_) {}
  }
  function requestPersistentStorage() {
    try {
      if (navigator.storage && navigator.storage.persist) {
        navigator.storage.persisted().then((p) => { if (!p) navigator.storage.persist(); }).catch(() => {});
      }
    } catch (_) {}
  }
  (function restoreLogin() {
    try {
      const lsLogged = localStorage.getItem(STORAGE.IS_LOGGED_IN);
      const cookieRole = readLoginCookie();
      if (lsLogged !== 'true' && lsLogged !== 'false' && (cookieRole === 'admin' || cookieRole === 'user')) {
        // localStorage was cleared by the browser but the user never logged out -> restore
        localStorage.setItem(STORAGE.IS_LOGGED_IN, 'true');
        localStorage.setItem(STORAGE.USER_ROLE, cookieRole);
      } else if (lsLogged === 'true' && !cookieRole) {
        writeLoginCookie(localStorage.getItem(STORAGE.USER_ROLE) || 'user');
      }
    } catch (_) {}
  })();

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
    recs: [],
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

    // ISO 8601 or YYYY-MM-DD
    if (cleaned.includes('T') || /^\d{4}-\d{1,2}-\d{1,2}/.test(cleaned)) {
      let day, month, year;
      if (cleaned.includes('T')) {
        const dt = new Date(cleaned);
        if (!isNaN(dt.getTime())) {
          // Shift to Asia/Dhaka (+06:00)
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

    // DD/MM/YYYY or DD-MM-YYYY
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

  // Case-insensitive + alias helper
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

  // ==================== সদস্যের ছবি ====================
  function memberPhotoSrc(s) {
    s = String(s || '').trim();
    return /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(s) && s.length < 45000 ? s : '';
  }

  function memberAvatarHtml(member, emoji) {
    const ph = member && memberPhotoSrc(member.photo);
    return ph ? `<img class="member-photo-img" src="${ph}" alt="" loading="lazy" />` : emoji;
  }

  // ছবি ছোট করে (১২০×১২০) JPEG বানানো — শিটে কম জায়গা, কম ইন্টারনেটেও দ্রুত লোড
  function resizePhotoFile(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          const S = 120;
          const c = document.createElement('canvas');
          c.width = S; c.height = S;
          const g = c.getContext('2d');
          g.fillStyle = '#fff';
          g.fillRect(0, 0, S, S);
          const m = Math.min(img.width, img.height);
          g.drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, S, S);
          let q = 0.8;
          let data = c.toDataURL('image/jpeg', q);
          while (data.length >= 40000 && q > 0.3) { q -= 0.15; data = c.toDataURL('image/jpeg', q); }
          URL.revokeObjectURL(url);
          memberPhotoSrc(data) ? resolve(data) : reject(new Error('ছবি অনেক বড়'));
        } catch (e) { URL.revokeObjectURL(url); reject(e); }
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('ছবিটি খোলা যায়নি')); };
      img.src = url;
    });
  }

  async function saveMemberPhoto(memberId, photo) {
    try {
      await postAction({ action: 'updateMemberPhoto', memberId, photo }, photo ? 'ছবি সংরক্ষণ হচ্ছে...' : 'ছবি মুছে ফেলা হচ্ছে...');
      const m = state.members.find((x) => x.memberId === memberId);
      if (m) {
        m.photo = photo;
        closeModal();
        renderDashboard();
        openMemberProfileModal(m);
      }
    } catch (_) {}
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
      const photo = memberPhotoSrc(findString(obj, ['Photo', 'photo', 'ছবি']));
      if (name || id || mobile) {
        members.push({
          memberId: id || `MEM-${i + 1}`,
          name: name || (id ? `সদস্য ${id}` : `সদস্য ${i + 1}`),
          fatherName,
          mobile,
          totalDeposit,
          photo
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
      const endAt = findString(obj, ['EndAt', 'endAt']);
      if (title || id) {
        polls.push({
          endAt,
          pollId: id || `POLL-${i + 1}`,
          title: title || 'মতামত জরিপ',
          description,
          yesVotes,
          noVotes,
          date
        });
      }
    });

    // অনুদানের সুপারিশ
    const rawRecs = Array.isArray(json.recommendations) ? json.recommendations : [];
    const recs = [];
    rawRecs.forEach((obj) => {
      const recId = findString(obj, ['RecID', 'recId']);
      if (!recId) return;
      recs.push({
        recId,
        memberId: findString(obj, ['MemberID', 'memberId']),
        memberName: findString(obj, ['MemberName', 'memberName']),
        recommenderName: findString(obj, ['RecommenderName', 'recommenderName']),
        fatherName: findString(obj, ['FatherName', 'fatherName']),
        reason: findString(obj, ['Reason', 'reason']),
        benefit: findString(obj, ['Benefit', 'benefit']),
        agree: findNumber(obj, ['AgreeCount', 'agree']),
        discuss: findNumber(obj, ['DiscussCount', 'discuss']),
        createdAt: findString(obj, ['CreatedAt', 'createdAt']),
        endAt: findString(obj, ['EndAt', 'endAt'])
      });
    });

    // Reconcile member totals from own + outsource donations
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

    return { members: reconciledMembers, donations, expenses, polls, recs, notification };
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

      // Two-note pleasant chime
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
      state.recs = parsed.recs;

      saveJsonStorage(STORAGE.CACHE_DATA, {
        members: state.members,
        donations: state.donations,
        expenses: state.expenses,
        polls: state.polls,
        recs: state.recs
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
      // text/plain avoids CORS preflight OPTIONS on Google Apps Script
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
    writeLoginCookie(state.userRole);
    requestPersistentStorage();
    if (errorEl) errorEl.classList.add('hidden');

    requestNotificationPermissionOnce();
    showActiveView();
    fetchData(false);
    startBackgroundPolling();
  }

  function handleLogout() {
    stopBackgroundPolling();
    state.isLoggedIn = false;
    state.userRole = 'user';
    localStorage.setItem(STORAGE.IS_LOGGED_IN, 'false');
    writeLoginCookie('');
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

    // 1. Header subtitle + Admin visibility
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

    // 2. Top Summary Cards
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

    // 3. Members List (Max 10 initially + "আরও দেখুন" button)
    renderMembersList();

    // 4. Polls Section ("মতামত দিন")
    renderRecSection();
    renderPollSection();
    startVoteCountdown();

    // 5. Expenses Feed ("অনুদান ও ইভেন্টসমূহ")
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
              <div class="avatar-circle ${due ? 'is-due' : ''}">${memberAvatarHtml(member, '👤')}</div>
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

    // Latest poll (last item in sheet or newest)
    const latestPoll = state.polls[state.polls.length - 1];
    const userChoice = state.votedPolls[latestPoll.pollId] || null;
    const hasVoted = userChoice === 'yes' || userChoice === 'no';
    const yesCount = Number(latestPoll.yesVotes) || 0;
    const noCount = Number(latestPoll.noVotes) || 0;
    const totalVotes = yesCount + noCount;
    const yesPct = totalVotes > 0 ? Math.round((yesCount / totalVotes) * 100) : 0;
    const noPct = totalVotes > 0 ? 100 - yesPct : 0;
    const pollEnded = voteIsEnded(latestPoll.endAt);
    const pollLocked = hasVoted || pollEnded;

    container.innerHTML = `
      <div class="card poll-card">
        <div class="poll-header">
          <div>
            <span class="poll-badge">${pollEnded ? 'ভোট শেষ' : 'চলমান ভোট'}</span>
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
        ${voteTimerHtml(latestPoll.endAt, yesCount, noCount, 'হ্যাঁ', 'না')}

        <div class="poll-vote-buttons">
          <button
            type="button"
            id="vote-yes-btn"
            class="vote-btn vote-btn-yes ${userChoice === 'yes' ? 'selected' : ''}"
            ${pollLocked ? 'disabled' : ''}
          >
            👍 হ্যাঁ
          </button>
          <button
            type="button"
            id="vote-no-btn"
            class="vote-btn vote-btn-no ${userChoice === 'no' ? 'selected' : ''}"
            ${pollLocked ? 'disabled' : ''}
          >
            👎 না
          </button>
        </div>

        ${(hasVoted || isAdmin() || pollEnded) ? `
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
    if (yesBtn && !pollLocked) yesBtn.addEventListener('click', () => castPollVote(latestPoll, 'yes'));
    if (noBtn && !pollLocked) noBtn.addEventListener('click', () => castPollVote(latestPoll, 'no'));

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

  // ==================== ৭ দিনের ভোট টাইমার ====================
  const VOTE_DURATION_MS = 7 * 24 * 60 * 60 * 1000;
  let voteCountdownTimer = null;

  function voteEndMs(endAt) {
    if (!endAt) return NaN;
    return new Date(endAt).getTime();
  }

  function voteIsEnded(endAt) {
    const t = voteEndMs(endAt);
    return !isNaN(t) && Date.now() >= t;
  }

  function formatCountdown(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const d = Math.floor(total / 86400);
    const h = Math.floor((total % 86400) / 3600);
    const m = Math.floor((total % 3600) / 60);
    const sec = total % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return toBengaliNumber(`${d} দিন ${pad(h)}:${pad(m)}:${pad(sec)}`);
  }

  function voteWinnerText(a, b, labelA, labelB) {
    if (a === 0 && b === 0) return 'কোনো ভোট পড়েনি';
    if (a > b) return `🏆 ${labelA} বিজয়ী`;
    if (b > a) return `🏆 ${labelB} বিজয়ী`;
    return '⚖️ সমান সমান ভোট';
  }

  function voteTimerHtml(endAt, a, b, labelA, labelB) {
    const t = voteEndMs(endAt);
    if (isNaN(t)) return '';
    if (Date.now() >= t) {
      return `<div class="vote-timer vote-ended">⏰ ভোট শেষ — ${voteWinnerText(a, b, labelA, labelB)}</div>`;
    }
    return `<div class="vote-timer">⏳ বাকি সময়: <span data-vote-end="${t}">${formatCountdown(t - Date.now())}</span></div>`;
  }

  function startVoteCountdown() {
    if (voteCountdownTimer) return;
    voteCountdownTimer = setInterval(() => {
      const els = document.querySelectorAll('[data-vote-end]');
      if (!els.length) return;
      let expired = false;
      els.forEach((el) => {
        const left = Number(el.getAttribute('data-vote-end')) - Date.now();
        if (left <= 0) expired = true;
        else el.textContent = formatCountdown(left);
      });
      if (expired) { renderRecSection(); renderPollSection(); }
    }, 1000);
  }

  // ==================== অনুদানের জন্য সুপারিশ ====================
  function renderRecSection() {
    const section = document.getElementById('rec-section');
    const container = document.getElementById('rec-section-container');
    if (!section || !container) return;
    const recs = (state.recs || []).slice().reverse();
    if (recs.length === 0) {
      section.classList.add('hidden');
      container.innerHTML = '';
      return;
    }
    section.classList.remove('hidden');
    container.innerHTML = recs.map((r) => {
      const key = `rec:${r.recId}`;
      const choice = state.votedPolls[key] || null;
      const voted = choice === 'agree' || choice === 'discuss';
      const ended = voteIsEnded(r.endAt);
      const locked = voted || ended;
      const a = Number(r.agree) || 0;
      const b = Number(r.discuss) || 0;
      const tot = a + b;
      const aPct = tot > 0 ? Math.round((a / tot) * 100) : 0;
      const bPct = tot > 0 ? 100 - aPct : 0;
      const fromMember = state.members.find((m) => m.memberId === r.memberId);
      const fromName = (fromMember && fromMember.name) || r.memberName || '';
      return `
        <div class="card poll-card rec-card">
          ${fromName ? `
            <div class="rec-from">
              <span class="rec-from-avatar">${fromMember ? memberAvatarHtml(fromMember, '👤') : '👤'}</span>
              <span>সুপারিশ এসেছে: <b>${escapeHtml(fromName)}</b>-এর প্রোফাইল থেকে</span>
            </div>
          ` : ''}
          <div class="poll-header">
            <div style="min-width:0;">
              <span class="poll-badge">${ended ? 'ভোট শেষ' : 'অনুদানের সুপারিশ'}</span>
              <h3 class="poll-title">${escapeHtml(r.recommenderName || 'সুপারিশ')}</h3>
              ${r.fatherName ? `<div class="rec-sub">পিতা/স্বামী: ${escapeHtml(r.fatherName)}</div>` : ''}
            </div>
            ${isAdmin() ? `
              <div class="admin-mini-actions">
                <button type="button" class="icon-btn-sm" data-rec-del="${escapeHtml(r.recId)}" title="ডিলিট">🗑️</button>
              </div>
            ` : ''}
          </div>
          ${r.reason ? `<div class="rec-field"><b>কেন অনুদান প্রয়োজন:</b> ${escapeHtml(r.reason)}</div>` : ''}
          ${r.benefit ? `<div class="rec-field"><b>কি পেলে সুবিধা হয়:</b> ${escapeHtml(r.benefit)}</div>` : ''}
          ${voteTimerHtml(r.endAt, a, b, 'সহমত', 'আলোচনায়')}
          <div class="poll-vote-buttons">
            <button type="button" class="vote-btn vote-btn-yes ${choice === 'agree' ? 'selected' : ''}" data-rec-vote="agree" data-rec-id="${escapeHtml(r.recId)}" ${locked ? 'disabled' : ''}>🤝 সহমত</button>
            <button type="button" class="vote-btn vote-btn-no ${choice === 'discuss' ? 'selected' : ''}" data-rec-vote="discuss" data-rec-id="${escapeHtml(r.recId)}" ${locked ? 'disabled' : ''}>💬 আলোচনায়</button>
          </div>
          ${(voted || isAdmin() || ended) ? `
            <div class="poll-results">
              ${voted ? `<div class="poll-voted-note">✓ আপনার ভোট সংরক্ষিত হয়েছে (${choice === 'agree' ? 'সহমত' : 'আলোচনায়'})</div>` : ''}
              <div class="progress-row">
                <div class="progress-label-row">
                  <span class="green-text">সহমত (${toBengaliNumber(a)} জন)</span>
                  <span class="green-text">${toBengaliNumber(aPct)}%</span>
                </div>
                <div class="progress-track"><div class="progress-fill-yes" style="width: ${aPct}%;"></div></div>
              </div>
              <div class="progress-row">
                <div class="progress-label-row">
                  <span class="red-text">আলোচনায় (${toBengaliNumber(b)} জন)</span>
                  <span class="red-text">${toBengaliNumber(bPct)}%</span>
                </div>
                <div class="progress-track"><div class="progress-fill-no" style="width: ${bPct}%;"></div></div>
              </div>
              <div class="poll-total-votes">মোট ভোট: ${toBengaliNumber(tot)} টি</div>
            </div>
          ` : ''}
        </div>
      `;
    }).join('');

    container.querySelectorAll('[data-rec-vote]').forEach((btn) => {
      if (btn.disabled) return;
      btn.addEventListener('click', () => castRecVote(btn.getAttribute('data-rec-id'), btn.getAttribute('data-rec-vote')));
    });
    if (isAdmin()) {
      container.querySelectorAll('[data-rec-del]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const r = state.recs.find((x) => x.recId === btn.getAttribute('data-rec-del'));
          if (!r) return;
          openConfirmDeleteModal('সুপারিশ মুছবেন?', `আপনি কি "${r.recommenderName}" এর সুপারিশটি মুছে ফেলতে চান?`, () => deleteRec(r.recId));
        });
      });
    }
  }

  function openRecModal(member) {
    openModal(`
      <div class="modal-header">
        <span class="modal-title">অনুদানের জন্য সুপারিশ করুন</span>
        <button type="button" class="modal-close-btn" id="modal-close-x">✕</button>
      </div>
      <form id="rec-form">
        <div class="modal-body">
          <div class="input-group">
            <label class="input-label">সুপারিশকারীর নাম *</label>
            <input type="text" id="rec-name-input" class="text-input" required maxlength="200" />
          </div>
          <div class="input-group">
            <label class="input-label">পিতা/স্বামীর নাম</label>
            <input type="text" id="rec-father-input" class="text-input" maxlength="200" />
          </div>
          <div class="input-group">
            <label class="input-label">কেন অনুদান প্রয়োজন *</label>
            <textarea id="rec-reason-input" rows="3" class="textarea-input" required maxlength="2000"></textarea>
          </div>
          <div class="input-group">
            <label class="input-label">কি পেলে সুবিধা হয়</label>
            <textarea id="rec-benefit-input" rows="2" class="textarea-input" maxlength="2000"></textarea>
          </div>
          <div style="font-size:12px;color:var(--text-secondary);">সাবমিট করলে "মতামত দিন"-এর উপরে দেখাবে, সবাই ৭ দিন ভোট দিতে পারবেন।</div>
        </div>
        <div class="modal-footer">
          <button type="button" id="modal-cancel" class="btn btn-text">বাতিল</button>
          <button type="submit" class="btn btn-primary">সাবমিট করুন</button>
        </div>
      </form>
    `);
    document.getElementById('modal-close-x').addEventListener('click', closeModal);
    document.getElementById('modal-cancel').addEventListener('click', closeModal);
    document.getElementById('rec-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const recommenderName = document.getElementById('rec-name-input').value.trim();
      const fatherName = document.getElementById('rec-father-input').value.trim();
      const reason = document.getElementById('rec-reason-input').value.trim();
      const benefit = document.getElementById('rec-benefit-input').value.trim();
      if (!recommenderName || !reason) return;
      closeModal();
      addRec(member, recommenderName, fatherName, reason, benefit);
    });
  }

  function addRec(member, recommenderName, fatherName, reason, benefit) {
    const recId = `REC-${Date.now()}`;
    const now = Date.now();
    state.recs = [...(state.recs || []), {
      recId,
      memberId: member ? member.memberId : '',
      memberName: member ? member.name : '',
      recommenderName,
      fatherName,
      reason,
      benefit,
      agree: 0,
      discuss: 0,
      createdAt: new Date(now).toISOString(),
      endAt: new Date(now + VOTE_DURATION_MS).toISOString()
    }];
    persistLocalCache();
    postAction({
      action: 'addRecommendation',
      recId,
      memberId: member ? member.memberId : '',
      memberName: member ? member.name : '',
      recommenderName,
      fatherName,
      reason,
      benefit
    }, 'সুপারিশ জমা হচ্ছে...').catch(() => {});
  }

  function castRecVote(recId, choice) {
    const key = `rec:${recId}`;
    if (state.votedPolls[key]) { showToast('আপনি ইতিমধ্যেই ভোট দিয়েছেন'); return; }
    const r = state.recs.find((x) => x.recId === recId);
    if (!r) return;
    if (voteIsEnded(r.endAt)) { showToast('ভোটের সময় শেষ হয়ে গেছে'); renderDashboard(); return; }
    state.votedPolls[key] = choice;
    saveJsonStorage(STORAGE.VOTED_POLLS, state.votedPolls);
    state.recs = state.recs.map((x) => (x.recId === recId ? {
      ...x,
      agree: (Number(x.agree) || 0) + (choice === 'agree' ? 1 : 0),
      discuss: (Number(x.discuss) || 0) + (choice === 'discuss' ? 1 : 0)
    } : x));
    persistLocalCache();
    postAction({ action: 'voteRecommendation', recId, choice }, 'আপনার ভোট জমা হচ্ছে...').catch(() => {});
  }

  function deleteRec(recId) {
    state.recs = state.recs.filter((x) => x.recId !== recId);
    persistLocalCache();
    postAction({ action: 'deleteRecommendation', recId }, 'সুপারিশ মুছে ফেলা হচ্ছে...').catch(() => {});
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
          <div class="profile-avatar-wrap">
            <div class="profile-avatar ${due ? 'is-due' : ''}">
              ${memberAvatarHtml(member, '👤')}
              ${due ? '<span class="due-dot"></span>' : ''}
            </div>
            <label class="profile-photo-btn" title="${member.photo ? 'ছবি বদলান' : 'ছবি দিন'}">
              📷
              <input type="file" accept="image/*" id="profile-photo-input" class="hidden" />
            </label>
            ${member.photo ? '<button type="button" class="profile-photo-remove" id="profile-photo-remove" title="ছবি মুছুন">✕</button>' : ''}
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

        <button type="button" id="prof-recommend-btn" class="btn btn-outline btn-full rec-open-btn">🤲 অনুদানের জন্য সুপারিশ করুন</button>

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

    const photoInput = document.getElementById('profile-photo-input');
    if (photoInput) {
      photoInput.addEventListener('change', async () => {
        const file = photoInput.files && photoInput.files[0];
        photoInput.value = '';
        if (!file) return;
        try {
          const data = await resizePhotoFile(file);
          saveMemberPhoto(member.memberId, data);
        } catch (err) {
          showToast(err.message || 'ছবি যোগ করা যায়নি');
        }
      });
    }
    const photoRemove = document.getElementById('profile-photo-remove');
    if (photoRemove) {
      photoRemove.addEventListener('click', () => {
        if (confirm('ছবিটি মুছে ফেলবেন?')) saveMemberPhoto(member.memberId, '');
      });
    }
    document.getElementById('modal-close-x').addEventListener('click', closeModal);
    document.getElementById('modal-bottom-close').addEventListener('click', closeModal);
    document.getElementById('prof-recommend-btn')?.addEventListener('click', () => openRecModal(member));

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
      // restore focus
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
      polls: state.polls,
      recs: state.recs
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
      date: def.date,
      endAt: new Date(Date.now() + VOTE_DURATION_MS).toISOString()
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
    if (voteIsEnded(poll.endAt)) {
      showToast('ভোটের সময় শেষ হয়ে গেছে');
      renderDashboard();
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

  // ==================== IN-APP MEETING MODAL (পাটওয়ারী সংসদ) ====================
  function openMeetingModal() {
    // নতুন অডিও ভয়েস রুম থাকলে সেটাই খুলবে
    if (document.getElementById('voice-room-backdrop')) {
      openVoiceRoom();
      return;
    }
    const backdrop = document.getElementById('meeting-modal-backdrop');
    const container = document.getElementById('meeting-iframe-container');
    if (!backdrop || !container) return;

    container.innerHTML = '';
    const iframe = document.createElement('iframe');
    iframe.src = JITSI_MEET_URL;
    iframe.className = 'meeting-iframe';
    iframe.title = 'পাটওয়ারী সংসদ লাইভ মিটিং';
    iframe.setAttribute('allow', 'camera; microphone; fullscreen; display-capture; autoplay');
    iframe.setAttribute('allowfullscreen', 'true');
    container.appendChild(iframe);

    backdrop.classList.remove('hidden');
  }

  function closeMeetingModal() {
    const backdrop = document.getElementById('meeting-modal-backdrop');
    const container = document.getElementById('meeting-iframe-container');
    if (backdrop) backdrop.classList.add('hidden');
    if (container) container.innerHTML = '';
  }

  // ==================== পাটওয়ারী সংসদ — অডিও ভয়েস রুম (PeerJS / WebRTC) ====================
  // একটাই শেয়ার্ড রুম: যে আগে "Create" চাপবে সে হোস্ট, বাকিরা নাম দিয়ে "Join" করবে।
  // হোস্টের সাথে সবার ডেটা কানেকশন (কন্ট্রোল), আর সবার মধ্যে সরাসরি অডিও (mesh)।
  const VOICE_ROOM_ID = 'patwari-lillahi-fund-sangsad-room-v1';
  const VOICE_NAME_KEY = 'patwari_voice_name';
  const VOICE_PHOTO_KEY = 'patwari_voice_photo';
  // ====== নিজের ফ্রি TURN সার্ভার (Metered.ca) ======
  // metered.ca-তে ফ্রি অ্যাকাউন্ট খুলে নিচের দুটো জায়গা পূরণ করুন, তাহলে মোবাইল ডেটাতেও সবার কথা শোনা যাবে
  const METERED_APP_NAME = '';   // যেমন: 'patwarifund'  (patwarifund.metered.live হলে)
  const METERED_API_KEY = '';    // Metered ড্যাশবোর্ডের TURN Credentials-এর API Key
  // ====== ExpressTURN (ফ্রি, মাসে ১০০০ GB) ======
  // expressturn.com-এ ফ্রি অ্যাকাউন্ট খুলে Dashboard থেকে Server, Username, Password এখানে বসান
  const EXPRESS_TURN_SERVER = '';   // যেমন: 'relay1.expressturn.com'  (শুধু নাম, পোর্ট ছাড়া)
  const EXPRESS_TURN_USER = '';
  const EXPRESS_TURN_PASS = '';
  const VOICE_ICE = {
    iceServers: [
      { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun2.l.google.com:19302', 'stun:global.stun.twilio.com:3478'] },
      // মোবাইল ডেটায় সংযোগের জন্য ফ্রি TURN (নিজের Metered/অন্য TURN থাকলে এখানে বসিয়ে দিন)
      { urls: 'turn:openrelay.metered.ca:80', username: 'openrelayproject', credential: 'openrelayproject' },
      { urls: 'turn:openrelay.metered.ca:443', username: 'openrelayproject', credential: 'openrelayproject' },
      { urls: 'turn:openrelay.metered.ca:443?transport=tcp', username: 'openrelayproject', credential: 'openrelayproject' }
    ]
  };
  if (EXPRESS_TURN_SERVER && EXPRESS_TURN_USER && EXPRESS_TURN_PASS) {
    const host = EXPRESS_TURN_SERVER.replace(/^turns?:/, '').replace(/:\d+.*$/, '');
    VOICE_ICE.iceServers.splice(1, 0, {
      urls: [`turn:${host}:3478`, `turn:${host}:3478?transport=tcp`],
      username: EXPRESS_TURN_USER,
      credential: EXPRESS_TURN_PASS
    });
  }

  const voice = {
    peer: null,
    isHost: false,
    myId: '',
    myName: '',
    localStream: null,
    micOn: true,          // নিজের ইচ্ছা
    locked: false,        // হোস্ট মিউট করে রেখেছে কি না
    handRaised: false,
    speakerOn: true,
    hostConn: null,       // সদস্যের কাছে: হোস্টের সাথে কানেকশন
    conns: {},            // হোস্টের কাছে: peerId -> DataConnection
    calls: {},            // peerId -> MediaConnection
    relayCalls: {},       // সদস্যের কাছে: peerId -> কো-অর্ডিনেটরের মাধ্যমে আসা অডিও কল
    relays: {},           // কো-অর্ডিনেটরের কাছে: 'to|of' -> রিলে কল
    relayAsked: {},
    linkMap: {},          // কো-অর্ডিনেটরের কাছে: কে কার সাথে সরাসরি সংযুক্ত
    relayLoad: {},
    roster: {},           // peerId -> { name, isHost, micOn, locked, hand }
    joined: false,
    alertTimer: null,
    linkState: {},        // peerId -> 'connecting' | 'ok' | 'failed'
    anchor: null,         // হোস্টের কাছে: রুম-আইডি ধরে রাখা আলাদা peer (নতুনরা এখানে যুক্ত হয়)
    isOwnerHost: false,   // যিনি মিটিং তৈরি করেছেন তিনিই এখন হোস্ট কি না
    ownerHash: '',        // মূল হোস্টকে চেনার গোপন চিহ্ন (হ্যাশ)
    seqCounter: 0,
    expectedHost: null,   // হোস্ট বদলের সময় কে নতুন হোস্ট হবে
    leaving: false,
    handingOver: false,
    sendStream: null,      // যা অন্যদের পাঠানো হয় (অডিও + ভিডিও/প্লেসহোল্ডার)
    placeholderVideo: null,
    camTrack: null,
    camOn: false,
    camFacing: 'user',
    remoteStreams: {},
    controllerId: null     // মাইক কন্ট্রোলের হোস্ট (একজনই), রুম-সমন্বয়কারী (isHost) থেকে আলাদা
  };
  function voiceIsController() { return !!voice.myId && voice.controllerId === voice.myId; }
  const VOICE_OWNER_KEY = 'patwari_voice_owner_secret';

  async function voiceHash(text) {
    try {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text)));
      return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
    } catch (_) {
      let h = 0;
      const s = String(text);
      for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
      return 'h' + h;
    }
  }

  function voiceNewSecret() {
    try {
      const arr = new Uint8Array(16);
      crypto.getRandomValues(arr);
      return Array.from(arr).map((b) => b.toString(16).padStart(2, '0')).join('');
    } catch (_) {
      return String(Math.random()).slice(2) + Date.now();
    }
  }

  // মোবাইল ব্রাউজার অনেক সময় অটো-প্লে আটকে দেয় — যেকোনো ট্যাপে সব অডিও আবার চালু করার চেষ্টা
  function voiceResumeAllAudio() {
    let blocked = false;
    document.querySelectorAll('#voice-audio-pool audio').forEach((a) => {
      a.muted = !voice.speakerOn;
      a.volume = 1;
      if (a.paused) {
        const p = a.play();
        if (p && p.catch) p.catch(() => { blocked = true; voiceShowTapToHear(); });
      }
    });
    if (!blocked) {
      const strip = vEl('voice-alert-strip');
      if (strip && strip.dataset.tapToHear === '1') {
        strip.dataset.tapToHear = '';
        strip.classList.add('hidden');
      }
    }
  }

  function voiceShowTapToHear() {
    const strip = vEl('voice-alert-strip');
    if (!strip) return;
    clearTimeout(voice.alertTimer);
    strip.dataset.tapToHear = '1';
    strip.textContent = '🔊 অন্যদের কথা শুনতে এখানে একবার চাপুন';
    strip.classList.remove('hidden');
  }

  function voiceSetLink(id, st) {
    // সরাসরি সংযোগ না হলেও রিলে দিয়ে কথা আসলে "রিলে" দেখাবে
    if (st !== 'ok' && voice.relayCalls && voice.relayCalls[id] && voice.relayCalls[id]._live) st = 'relay';
    const was = voice.linkState[id];
    voice.linkState[id] = st;
    if ((was === 'ok') !== (st === 'ok')) voiceReportLinks();
    voiceRenderRoster();
  }

  function vEl(id) { return document.getElementById(id); }

  function voiceSetStatus(text) {
    const el = vEl('voice-room-status');
    if (el) el.textContent = text;
  }

  function voiceLobbyError(msg) {
    const el = vEl('voice-lobby-error');
    if (!el) return;
    if (msg) {
      el.textContent = msg;
      el.classList.remove('hidden');
    } else {
      el.textContent = '';
      el.classList.add('hidden');
    }
  }

  function voiceSetLobbyBusy(busy) {
    ['voice-create-btn', 'voice-join-btn'].forEach((id) => {
      const b = vEl(id);
      if (b) b.disabled = !!busy;
    });
  }

  function voiceAlert(msg, sticky) {
    const strip = vEl('voice-alert-strip');
    if (!strip) return;
    strip.textContent = msg;
    strip.classList.remove('hidden');
    clearTimeout(voice.alertTimer);
    if (!sticky) {
      voice.alertTimer = setTimeout(() => strip.classList.add('hidden'), 5000);
    }
  }

  // ---------- কে কথা বলছে (ভয়েস লেভেল দেখে নামের পাশে 🎙️ জ্বলবে) ----------
  const voiceMeters = {};   // peerId -> { analyser, data, src, lastLoud, speaking }
  let voiceMeterTimer = null;
  let voiceAudioCtx = null;

  function voiceEnsureAudioCtx() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!voiceAudioCtx) voiceAudioCtx = new AC();
      if (voiceAudioCtx.state === 'suspended') voiceAudioCtx.resume().catch(() => {});
      return voiceAudioCtx;
    } catch (_) { return null; }
  }

  function voiceAttachMeter(id, stream) {
    const ctx = voiceEnsureAudioCtx();
    if (!ctx || !stream || !stream.getAudioTracks().length) return;
    voiceDetachMeter(id);
    try {
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.3;
      src.connect(analyser); // স্পিকারে যুক্ত করা হয়নি, তাই ইকো হবে না
      voiceMeters[id] = { analyser, src, data: new Uint8Array(analyser.fftSize), lastLoud: 0, speaking: false };
    } catch (_) {}
    if (!voiceMeterTimer) voiceMeterTimer = setInterval(voiceMeterTick, 150);
  }

  function voiceDetachMeter(id) {
    const m = voiceMeters[id];
    if (!m) return;
    try { m.src.disconnect(); } catch (_) {}
    delete voiceMeters[id];
    voiceMarkSpeaking(id, false);
  }

  function voiceStopMeters() {
    Object.keys(voiceMeters).forEach(voiceDetachMeter);
    if (voiceMeterTimer) { clearInterval(voiceMeterTimer); voiceMeterTimer = null; }
  }

  function voiceMeterTick() {
    const now = Date.now();
    Object.entries(voiceMeters).forEach(([id, m]) => {
      let sum = 0;
      try {
        m.analyser.getByteTimeDomainData(m.data);
        for (let i = 0; i < m.data.length; i++) {
          const v = (m.data[i] - 128) / 128;
          sum += v * v;
        }
      } catch (_) { return; }
      const rms = Math.sqrt(sum / m.data.length);
      // নিজের মাইক বন্ধ থাকলে কখনো "কথা বলছে" দেখাবে না
      const selfMuted = id === voice.myId && !(voice.micOn && !voice.locked);
      if (rms > 0.035 && !selfMuted) m.lastLoud = now;
      const speaking = now - m.lastLoud < 500;
      if (speaking !== m.speaking) {
        m.speaking = speaking;
        voiceMarkSpeaking(id, speaking);
      }
    });
  }

  function voiceMarkSpeaking(id, speaking) {
    const list = vEl('voice-participants-list');
    if (!list) return;
    const row = list.querySelector(`.voice-participant[data-peer="${CSS && CSS.escape ? CSS.escape(id) : id}"]`);
    if (row) row.classList.toggle('speaking', !!speaking);
    const tile = document.querySelector(`.voice-video-tile[data-vpeer="${CSS && CSS.escape ? CSS.escape(id) : id}"]`);
    if (tile) tile.classList.toggle('speaking', !!speaking);
  }

  function voiceRefreshSpeakingMarks() {
    Object.entries(voiceMeters).forEach(([id, m]) => voiceMarkSpeaking(id, m.speaking));
  }

  // ---------- মিটিং চলছে কি না যাচাই (চললে Create বাটন লুকানো থাকবে) ----------
  let voiceProbeTimer = null;
  let voiceProbing = false;

  function voiceSetRoomLive(live) {
    const createBtn = vEl('voice-create-btn');
    if (createBtn) createBtn.classList.add('hidden');
    const isLive = (voice.joined || (typeof jaas !== 'undefined' && jaas.joined)) ? true : live;
    // হেডারের "পাটওয়ারী সংসদ" বাটন মিটিং চলাকালীন লাফাবে/জ্বলবে
    const headBtn = vEl('sangsad-meet-btn');
    if (headBtn && isLive !== null && isLive !== undefined) {
      headBtn.classList.toggle('is-live', isLive === true);
      headBtn.title = isLive === true ? 'পাটওয়ারী সংসদে মিটিং চলছে — যুক্ত হতে চাপুন' : 'পাটওয়ারী সংসদ অডিও মিটিংয়ে যোগ দিন';
    }
    if (!voice.joined) {
      if (live === true) voiceSetStatus('🟢 একটি মিটিং চলছে — Join Meeting চাপুন');
      else if (live === false) voiceSetStatus('অডিও ভয়েস রুম');
    }
  }

  // অ্যাপ খোলা থাকলে পেছনে মাঝে মাঝে দেখা হবে মিটিং চলছে কি না
  let voiceBgProbeTimer = null;
  function voiceStartBackgroundProbe() {
    if (voiceBgProbeTimer) return;
    const tick = () => {
      if (document.visibilityState !== 'visible') return;
      if (!state.isLoggedIn) return;
      if (voice.joined) { voiceSetRoomLive(true); return; }
      voiceProbeRoom();
    };
    setTimeout(tick, 2500);
    voiceBgProbeTimer = setInterval(tick, 20000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') setTimeout(tick, 800);
    });
  }

  function voiceProbeRoom() {
    if (jaas.joined) { voiceSetRoomLive(true); return; }
    if (jaas.mode !== false) {
      // JaaS চালু কি না আগে দেখা হবে; না থাকলে আগের পদ্ধতিতে যাচাই
      jaasCheckStatus().then(() => { if (jaas.mode === false) voiceProbeRoom(); });
      return;
    }
    if (voice.joined || voiceProbing || typeof window.Peer !== 'function') return;
    voiceProbing = true;
    let done = false;
    let probe;
    const finish = (live) => {
      if (done) return;
      done = true;
      voiceProbing = false;
      if (live !== null && !voice.joined) voiceSetRoomLive(live);
      setTimeout(() => { try { if (probe && !probe.destroyed) probe.destroy(); } catch (_) {} }, 200);
    };
    try {
      probe = new window.Peer({ config: VOICE_ICE, debug: 0 });
    } catch (_) { voiceProbing = false; return; }
    probe.on('open', () => {
      const c = probe.connect(VOICE_ROOM_ID, { reliable: true, metadata: { probe: true } });
      c.on('open', () => finish(true));
    });
    probe.on('error', (err) => {
      if (err && err.type === 'peer-unavailable') finish(false);
      else finish(null);
    });
    setTimeout(() => finish(null), 9000);
  }

  function voiceStartProbing() {
    voiceStopProbing();
    voiceProbeRoom();
    voiceProbeTimer = setInterval(() => {
      const backdrop = vEl('voice-room-backdrop');
      if (voice.joined || !backdrop || backdrop.classList.contains('hidden')) {
        voiceStopProbing();
        return;
      }
      voiceProbeRoom();
    }, 10000);
  }

  function voiceStopProbing() {
    if (voiceProbeTimer) {
      clearInterval(voiceProbeTimer);
      voiceProbeTimer = null;
    }
  }

  // ---------- মিটিংয়ের নিজের ছবি (ক্যামেরা বন্ধ থাকলে টাইলে দেখাবে) ----------
  function voiceMyPhoto() {
    try { return localStorage.getItem(VOICE_PHOTO_KEY) || ''; } catch (_) { return ''; }
  }
  function voiceRenderLobbyPhoto() {
    const box = vEl('voice-lobby-photo');
    const icon = vEl('voice-lobby-photo-icon');
    const rm = vEl('voice-lobby-photo-remove');
    const ph = voiceMyPhoto();
    if (box) {
      box.style.backgroundImage = ph ? `url("${ph}")` : '';
      box.classList.toggle('has-photo', !!ph);
    }
    if (icon) icon.style.display = ph ? 'none' : '';
    if (rm) rm.classList.toggle('hidden', !ph);
  }
  function voiceShrinkPhoto(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = reject;
      reader.onload = () => {
        const img = new Image();
        img.onerror = reject;
        img.onload = () => {
          const S = 96;
          const c = document.createElement('canvas');
          c.width = S; c.height = S;
          const g = c.getContext('2d');
          const m = Math.min(img.width, img.height);
          g.drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, S, S);
          let q = 0.72, out = c.toDataURL('image/jpeg', q);
          while (out.length > 16000 && q > 0.3) { q -= 0.12; out = c.toDataURL('image/jpeg', q); }
          resolve(out);
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }
  async function voiceOnPhotoPicked(e) {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const data = await voiceShrinkPhoto(f);
      localStorage.setItem(VOICE_PHOTO_KEY, data);
      voiceRenderLobbyPhoto();
      voiceShareMyPhoto();
      showToast('✅ ছবি সেভ হয়েছে');
    } catch (_) {
      showToast('ছবিটি নেওয়া যায়নি, অন্য ছবি দিন');
    }
  }
  function voiceRemoveMyPhoto() {
    try { localStorage.removeItem(VOICE_PHOTO_KEY); } catch (_) {}
    voiceRenderLobbyPhoto();
    voiceShareMyPhoto();
  }
  // মিটিং চলাকালীন ছবি বদলালে সবার কাছে পাঠানো
  function voiceShareMyPhoto() {
    if (!voice.joined || !voice.myId) return;
    const ph = voiceMyPhoto();
    if (voice.isHost) voiceHostSetPhoto(voice.myId, ph);
    else voiceSendToHost({ type: 'photo', photo: ph });
  }
  function voiceHostSetPhoto(id, ph) {
    ph = typeof ph === 'string' && ph.indexOf('data:image/') === 0 && ph.length < 30000 ? ph : '';
    if (!voice.photos) voice.photos = {};
    if (ph) voice.photos[id] = ph; else delete voice.photos[id];
    const payload = { type: 'photos', photos: { [id]: ph } };
    Object.entries(voice.conns).forEach(([cid, c]) => {
      if (cid === id) return;
      try { if (c.open) c.send(payload); } catch (_) {}
    });
    voiceRenderRoster();
  }
  function voicePhotoOf(id) {
    if (id === voice.myId) return voiceMyPhoto();
    return (voice.photos && voice.photos[id]) || '';
  }

  // ---------- লবিতে Allow বাটন ----------
  async function voiceRefreshPermBox() {
    const box = vEl('voice-perm-box');
    if (!box) return;
    const st = await voicePermState('microphone');
    // অনুমতি আগেই থাকলে বাটন দেখানোর দরকার নেই
    box.classList.toggle('hidden', st === 'granted' || voice.joined);
  }
  async function voiceAskPermission() {
    const btn = vEl('voice-perm-btn');
    if (btn) btn.disabled = true;
    voiceLobbyError('');
    try {
      const s = await voiceGetMic();
      s.getTracks().forEach((t) => { try { t.stop(); } catch (_) {} });
      const box = vEl('voice-perm-box');
      if (box) box.classList.add('hidden');
      showToast('✅ অনুমতি পাওয়া গেছে — এখন Join চাপুন');
    } catch (err) {
      voiceLobbyError(await voiceMicErrorText(err));
    }
    if (btn) btn.disabled = false;
  }

  function openVoiceRoom() {
    const backdrop = vEl('voice-room-backdrop');
    if (!backdrop) return;
    const nameInput = vEl('voice-user-name');
    if (nameInput && !nameInput.value) {
      nameInput.value = localStorage.getItem(VOICE_NAME_KEY) || '';
    }
    voiceRenderLobbyPhoto();
    voiceRefreshPermBox();
    if (!voice.joined) {
      voiceLobbyError('');
      voiceSetStatus('অডিও ভয়েস রুম');
      vEl('voice-lobby-view') && vEl('voice-lobby-view').classList.remove('hidden');
      vEl('voice-active-view') && vEl('voice-active-view').classList.add('hidden');
    }
    backdrop.classList.remove('hidden');
    if (!voice.joined) voiceStartProbing();
  }

  function closeVoiceRoomPanel() {
    // মিটিং চলাকালীন ✕ চাপলে শুধু প্যানেল লুকাবে, কল চলতে থাকবে
    const backdrop = vEl('voice-room-backdrop');
    if (backdrop) backdrop.classList.add('hidden');
    voiceStopProbing();
    if (voice.joined) showToast('মিটিং চলছে — আবার "পাটওয়ারী সংসদ" বাটনে চাপলে ফিরে আসবেন');
  }

  const VOICE_AUDIO_C = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 };
  async function voicePermState(name) {
    try {
      if (!navigator.permissions || !navigator.permissions.query) return '';
      const r = await navigator.permissions.query({ name });
      return r && r.state ? r.state : '';
    } catch (_) { return ''; }
  }
  // Join চাপলে একবারেই মাইক + ক্যামেরার অনুমতি নেওয়া হয় — "Allow" দিলে এই ফোনে স্থায়ীভাবে থাকবে
  async function voiceGetMic() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('nomedia');
    }
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (_) {}
    const camState = await voicePermState('camera');
    if (camState !== 'granted' && camState !== 'denied') {
      try {
        const both = await navigator.mediaDevices.getUserMedia({ audio: VOICE_AUDIO_C, video: true });
        both.getVideoTracks().forEach((t) => { try { both.removeTrack(t); t.stop(); } catch (_) {} });
        return both;
      } catch (err) {
        const n = err && err.name;
        if (n !== 'NotFoundError' && n !== 'NotReadableError' && n !== 'OverconstrainedError' && n !== 'NotAllowedError') throw err;
        // ক্যামেরা না থাকলে/না দিলে শুধু মাইক চাওয়া হবে
      }
    }
    return navigator.mediaDevices.getUserMedia({ audio: VOICE_AUDIO_C, video: false });
  }
  function voiceInAppBrowser() {
    const ua = navigator.userAgent || '';
    return /FBAN|FBAV|FB_IAB|Messenger|Instagram|Line\/|; wv\)|IMO/i.test(ua);
  }
  async function voiceMicErrorText(err) {
    if (voiceInAppBrowser()) {
      return 'Facebook/Messenger-এর ভেতরের ব্রাউজারে মাইক কাজ করে না। উপরের ⋮ মেনু থেকে "Open in Chrome" চাপুন, অথবা ইনস্টল করা অ্যাপ থেকে খুলুন।';
    }
    if (!window.isSecureContext) return 'নিরাপদ লিংক (https) থেকে অ্যাপ খুলুন, তবেই মাইক কাজ করবে।';
    const st = await voicePermState('microphone');
    const name = err && err.name;
    if (st === 'denied' || name === 'NotAllowedError' || name === 'SecurityError') {
      return 'মাইকের অনুমতি বন্ধ করা আছে। ঠিক করতে: ঠিকানার পাশের 🔒 বা ⓘ চিহ্নে চাপুন → Permissions / অনুমতি → Microphone ও Camera "Allow" করুন। অ্যাপ হিসেবে ইনস্টল থাকলে: ফোনের Settings → Apps → পাটওয়ারী ফান্ড → Permissions → Microphone Allow। তারপর আবার Join চাপুন।';
    }
    if (name === 'NotFoundError') return 'এই ফোনে কোনো মাইক্রোফোন পাওয়া যায়নি।';
    if (name === 'NotReadableError') return 'মাইক অন্য অ্যাপ (কল/রেকর্ডার) ব্যবহার করছে। সেটা বন্ধ করে আবার Join চাপুন।';
    return 'মাইক্রোফোনের অনুমতি দরকার। পপআপ এলে "Allow" (অনুমতি দিন) চাপুন।';
  }

  function voiceReadName() {
    const input = vEl('voice-user-name');
    const name = String((input && input.value) || '').trim();
    if (!name) {
      voiceLobbyError('অনুগ্রহ করে আপনার নাম লিখুন');
      if (input) input.focus();
      return '';
    }
    localStorage.setItem(VOICE_NAME_KEY, name);
    return name.slice(0, 40);
  }

  // ==================== লো-নেট অপটিমাইজেশন ও ভিডিও ====================
  // Opus: FEC (প্যাকেট হারালেও শব্দ ঠিক রাখে), মোনো, কম বিটরেট — দুর্বল নেটেও কথা পরিষ্কার
  function voiceSdpTransform(sdp) {
    try {
      const m = sdp.match(/a=rtpmap:(\d+) opus\/48000/i);
      if (!m) return sdp;
      const pt = m[1];
      const want = {
        useinbandfec: '1', usedtx: '0', stereo: '0', 'sprop-stereo': '0',
        maxaveragebitrate: '28000', maxplaybackrate: '16000', minptime: '10'
      };
      const re = new RegExp('a=fmtp:' + pt + ' ([^\\r\\n]*)');
      if (re.test(sdp)) {
        return sdp.replace(re, (all, p) => {
          const map = {};
          p.split(';').forEach((kv) => {
            const i = kv.indexOf('=');
            if (i > 0) map[kv.slice(0, i).trim()] = kv.slice(i + 1).trim();
          });
          Object.assign(map, want);
          return 'a=fmtp:' + pt + ' ' + Object.entries(map).map(([k, v]) => k + '=' + v).join(';');
        });
      }
      const line = 'a=fmtp:' + pt + ' ' + Object.entries(want).map(([k, v]) => k + '=' + v).join(';');
      return sdp.replace(new RegExp('(a=rtpmap:' + pt + ' opus/48000[^\\r\\n]*)'), '$1\r\n' + line);
    } catch (_) {
      return sdp;
    }
  }
  const VOICE_CALL_OPTS = { sdpTransform: voiceSdpTransform };

  // ক্যামেরা বন্ধ থাকলে ভিডিওর জায়গায় খুব ছোট কালো ছবি (প্রায় শূন্য ডেটা) — পরে কল না ভেঙেই ক্যামেরা চালু করা যায়
  function voiceMakePlaceholderVideo() {
    try {
      const c = document.createElement('canvas');
      c.width = 16; c.height = 12;
      const g = c.getContext('2d');
      g.fillStyle = '#000';
      g.fillRect(0, 0, 16, 12);
      if (!c.captureStream) return null;
      const track = c.captureStream(1).getVideoTracks()[0];
      if (track) track.enabled = false;
      return track || null;
    } catch (_) { return null; }
  }

  function voiceVideoSender(call) {
    try {
      const pc = call && call.peerConnection;
      if (!pc) return null;
      const t = pc.getTransceivers().find((tr) =>
        (tr.sender && tr.sender.track && tr.sender.track.kind === 'video') ||
        (tr.receiver && tr.receiver.track && tr.receiver.track.kind === 'video'));
      return t ? t.sender : null;
    } catch (_) { return null; }
  }

  async function voiceTuneConnection(call) {
    try {
      const pc = call && call.peerConnection;
      if (!pc) return;
      for (const s of pc.getSenders()) {
        if (!s.track && s !== voiceVideoSender(call)) continue;
        const kind = s.track ? s.track.kind : 'video';
        const p = s.getParameters();
        if (!p.encodings || !p.encodings.length) p.encodings = [{}];
        if (kind === 'audio') {
          p.encodings[0].maxBitrate = 32000;
          p.encodings[0].priority = 'high';
          p.encodings[0].networkPriority = 'high';
        } else {
          p.encodings[0].maxBitrate = 160000;
          p.encodings[0].maxFramerate = 15;
          p.encodings[0].priority = 'low';
          p.encodings[0].networkPriority = 'low';
        }
        try { await s.setParameters(p); } catch (_) {}
      }
      // একটু বড় জিটার-বাফার: দুর্বল নেটে কথা কেটে যাওয়া কমে (সামান্য দেরি হয়)
      pc.getReceivers().forEach((r) => {
        try {
          if (r.track && r.track.kind === 'audio' && 'jitterBufferTarget' in r) r.jitterBufferTarget = 250;
        } catch (_) {}
      });
    } catch (_) {}
  }

  async function voiceToggleCamera() {
    if (!voice.joined) return;
    if (!voice.placeholderVideo) {
      showToast('এই ফোন/ব্রাউজারে ভিডিও সাপোর্ট করে না');
      return;
    }
    if (voice.camOn) {
      voiceSetVideoTrack(voice.placeholderVideo);
      if (voice.camTrack) { try { voice.camTrack.stop(); } catch (_) {} }
      voice.camTrack = null;
      voice.camOn = false;
    } else {
      try {
        const s = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: voice.camFacing || 'user',
            width: { ideal: 320 }, height: { ideal: 240 },
            frameRate: { ideal: 12, max: 15 }
          },
          audio: false
        });
        const track = s.getVideoTracks()[0];
        try { track.contentHint = 'motion'; } catch (_) {}
        voice.camTrack = track;
        voice.camOn = true;
        voiceSetVideoTrack(track);
      } catch (_) {
        showToast('ক্যামেরার অনুমতি দরকার। ব্রাউজারের সেটিংস থেকে Camera Allow করুন।');
        return;
      }
    }
    voiceUpdateControls();
    if (voice.isHost) voiceBroadcastRoster();
    else voiceSendToHost({ type: 'state', micOn: voice.micOn, camOn: voice.camOn });
    voiceRenderVideos();
  }

  async function voiceFlipCamera() {
    if (!voice.camOn || voice.flipping) return;
    voice.flipping = true;
    const want = voice.camFacing === 'environment' ? 'user' : 'environment';
    const opts = (fm) => ({
      video: { facingMode: fm, width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 12, max: 15 } },
      audio: false
    });
    // অনেক ফোনে একসাথে দুই ক্যামেরা খোলা যায় না — আগেরটা বন্ধ করে নতুনটা খোলা হয়
    const old = voice.camTrack;
    if (old) { try { old.stop(); } catch (_) {} }
    let track = null;
    try {
      let s;
      try { s = await navigator.mediaDevices.getUserMedia(opts({ exact: want })); }
      catch (_) { s = await navigator.mediaDevices.getUserMedia(opts(want)); }
      track = s.getVideoTracks()[0];
      voice.camFacing = want;
    } catch (_) {
      try {
        const s = await navigator.mediaDevices.getUserMedia(opts(voice.camFacing || 'user'));
        track = s.getVideoTracks()[0];
      } catch (__) {}
      showToast('এই ফোনে ক্যামেরা ঘোরানো যায়নি');
    }
    if (track) {
      voice.camTrack = track;
      voiceSetVideoTrack(track);
    } else {
      voice.camTrack = null;
      voice.camOn = false;
      voiceSetVideoTrack(voice.placeholderVideo || null);
      if (voice.isHost) voiceBroadcastRoster();
      else voiceSendToHost({ type: 'state', micOn: voice.micOn, camOn: voice.camOn });
    }
    voice.flipping = false;
    voiceRenderVideos();
    voiceUpdateControls();
  }

  function voiceSetVideoTrack(track) {
    const ss = voice.sendStream;
    if (ss) {
      ss.getVideoTracks().forEach((t) => ss.removeTrack(t));
      if (track) ss.addTrack(track);
    }
    Object.values(voice.calls).forEach((call) => {
      const sender = voiceVideoSender(call);
      if (sender) sender.replaceTrack(track).catch(() => {});
    });
  }

  // ---------- ভিডিও গ্রিড ----------
  // Google Meet-এর মতো স্টেজ: প্রত্যেক সদস্যের একটি টাইল (ক্যামেরা থাকলে ভিডিও, না থাকলে নামের অক্ষর)
  const VOICE_TILE_COLORS = ['#1E7B34', '#C77700', '#1565C0', '#8E24AA', '#C62828', '#00838F', '#5D4037', '#AD1457'];
  function voiceTileColor(id) {
    let h = 0;
    for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
    return VOICE_TILE_COLORS[h % VOICE_TILE_COLORS.length];
  }
  function voiceRenderVideos() {
    const grid = vEl('voice-video-grid');
    if (!grid) return;
    const esc = (s) => (window.CSS && CSS.escape ? CSS.escape(s) : s);
    const ctrlId = voice.controllerId;
    const want = [];
    if (voice.joined) {
      Object.entries(voice.roster).forEach(([id, p]) => {
        const self = id === voice.myId;
        const hasVideo = self ? !!(voice.camOn && voice.camTrack) : !!(p.camOn && voice.remoteStreams[id]);
        want.push({ id, p, self, hasVideo });
      });
      want.sort((x, y) => (y.self ? 1 : 0) - (x.self ? 1 : 0) || ((x.p.seq || 0) - (y.p.seq || 0)));
    }
    const wantIds = new Set(want.map((w) => w.id));
    grid.querySelectorAll('.voice-video-tile').forEach((tile) => {
      if (!wantIds.has(tile.getAttribute('data-vpeer'))) {
        const v = tile.querySelector('video');
        if (v) v.srcObject = null;
        tile.remove();
      }
    });
    want.forEach((w, idx) => {
      let tile = grid.querySelector(`.voice-video-tile[data-vpeer="${esc(w.id)}"]`);
      if (!tile) {
        tile = document.createElement('div');
        tile.className = 'voice-video-tile' + (w.self ? ' self' : '');
        tile.setAttribute('data-vpeer', w.id);
        tile.innerHTML = '<div class="voice-tile-avatar"></div>' +
          '<div class="voice-tile-badges"><span class="voice-tile-hand">✋</span><span class="voice-tile-mic">🔇</span></div>' +
          '<div class="voice-video-name"></div>';
        const v = document.createElement('video');
        v.autoplay = true;
        v.muted = true; // শব্দ আসে আলাদা অডিও থেকে
        v.setAttribute('playsinline', 'true');
        tile.insertBefore(v, tile.firstChild);
        if (w.self) {
          const flip = document.createElement('button');
          flip.type = 'button';
          flip.className = 'voice-video-flip';
          flip.textContent = '🔄';
          flip.setAttribute('aria-label', 'সামনের/পেছনের ক্যামেরা');
          flip.title = 'ক্যামেরা ঘোরান';
          flip.addEventListener('click', voiceFlipCamera);
          tile.appendChild(flip);
        }
      }
      if (grid.children[idx] !== tile) grid.insertBefore(tile, grid.children[idx] || null);
      const p = w.p;
      const av = tile.querySelector('.voice-tile-avatar');
      const ph = voicePhotoOf(w.id);
      av.textContent = ph ? '' : ((p.name || '?').trim().charAt(0) || '?');
      av.style.background = ph ? `${voiceTileColor(w.id)} url("${ph}") center/cover no-repeat` : voiceTileColor(w.id);
      tile.querySelector('.voice-video-name').textContent =
        (w.id === ctrlId ? '👑 ' : '') + (p.name || 'সদস্য') + (w.self ? ' (আপনি)' : '');
      tile.classList.toggle('has-video', w.hasVideo);
      tile.classList.toggle('mic-off', !(p.micOn && !p.locked));
      tile.classList.toggle('hand-up', !!p.hand);
      tile.classList.toggle('is-controller', w.id === ctrlId);
      const v = tile.querySelector('video');
      if (w.hasVideo) {
        if (w.self) {
          if (!v.srcObject || v.srcObject.getVideoTracks()[0] !== voice.camTrack) v.srcObject = new MediaStream([voice.camTrack]);
        } else if (v.srcObject !== voice.remoteStreams[w.id]) {
          v.srcObject = voice.remoteStreams[w.id];
        }
        const pp = v.play();
        if (pp && pp.catch) pp.catch(() => {});
      } else if (v.srcObject) {
        v.srcObject = null;
      }
    });
    const n = want.length;
    grid.className = 'voice-video-grid voice-stage n' + (n <= 1 ? 1 : n === 2 ? 2 : n <= 4 ? 4 : n <= 6 ? 6 : n <= 9 ? 9 : 'x');
    const badge = vEl('voice-people-badge');
    if (badge) badge.textContent = toBengaliNumber(n);
    voiceRefreshSpeakingMarks();
  }

  // মিটিংয়ের সময় গণনা
  let voiceTimerInt = null;
  function voiceStartMeetUi() {
    const bd = vEl('voice-room-backdrop');
    if (bd) bd.classList.add('in-meet');
    const t = vEl('voice-meet-timer');
    if (t) t.classList.remove('hidden');
    if (!voice.joinedAt) voice.joinedAt = Date.now();
    if (voiceTimerInt) return;
    const pad = (x) => String(x).padStart(2, '0');
    const tick = () => {
      const el = vEl('voice-meet-timer');
      if (!el || !voice.joinedAt) return;
      const s = Math.floor((Date.now() - voice.joinedAt) / 1000);
      const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
      el.textContent = toBengaliNumber((hh ? hh + ':' : '') + pad(mm) + ':' + pad(ss));
    };
    tick();
    voiceTimerInt = setInterval(tick, 1000);
  }
  function voiceStopMeetUi() {
    const bd = vEl('voice-room-backdrop');
    if (bd) bd.classList.remove('in-meet', 'people-open');
    const t = vEl('voice-meet-timer');
    if (t) t.classList.add('hidden');
    if (voiceTimerInt) { clearInterval(voiceTimerInt); voiceTimerInt = null; }
    voice.joinedAt = 0;
  }
  function voiceTogglePeople(force) {
    const bd = vEl('voice-room-backdrop');
    if (!bd) return;
    const open = typeof force === 'boolean' ? force : !bd.classList.contains('people-open');
    bd.classList.toggle('people-open', open);
    const b = vEl('voice-people-btn');
    if (b) b.classList.toggle('active', open);
  }

  function voiceApplyMicTrack() {
    if (!voice.localStream) return;
    const enabled = voice.micOn && !voice.locked;
    voice.localStream.getAudioTracks().forEach((t) => { t.enabled = enabled; });
  }

  // Metered থেকে TURN সার্ভার আনা (একবার আনলে ১ ঘণ্টা ক্যাশে থাকে)
  async function voiceLoadTurn() {
    if (!METERED_APP_NAME || !METERED_API_KEY) return;
    const CK = 'patwari_turn_cache';
    try {
      const c = JSON.parse(localStorage.getItem(CK) || 'null');
      if (c && c.t > Date.now() - 3600000 && Array.isArray(c.s) && c.s.length) {
        VOICE_ICE.iceServers = VOICE_ICE.iceServers.slice(0, 1).concat(c.s);
        return;
      }
    } catch (_) {}
    try {
      const ctrl = window.AbortController ? new AbortController() : null;
      const tm = setTimeout(() => { try { ctrl && ctrl.abort(); } catch (_) {} }, 6000);
      const r = await fetch(`https://${METERED_APP_NAME}.metered.live/api/v1/turn/credentials?apiKey=${encodeURIComponent(METERED_API_KEY)}`,
        ctrl ? { signal: ctrl.signal } : undefined);
      clearTimeout(tm);
      const list = await r.json();
      if (Array.isArray(list) && list.length) {
        VOICE_ICE.iceServers = VOICE_ICE.iceServers.slice(0, 1).concat(list);
        try { localStorage.setItem(CK, JSON.stringify({ t: Date.now(), s: list })); } catch (_) {}
      }
    } catch (_) {}
  }

  async function voiceStart(asHost) {
    if (typeof window.Peer !== 'function') {
      voiceLobbyError('ভয়েস সার্ভিস লোড হয়নি। ইন্টারনেট চেক করে পেজ রিফ্রেশ করুন।');
      return;
    }
    const name = voiceReadName();
    if (!name) return;
    voiceLobbyError('');
    voiceStopProbing();
    voiceEnsureAudioCtx();
    voiceSetLobbyBusy(true);
    voiceSetStatus(asHost ? 'মিটিং তৈরি হচ্ছে...' : 'মিটিংয়ে যুক্ত হচ্ছে...');

    try {
      voice.localStream = await voiceGetMic();
      voice.localStream.getAudioTracks().forEach((t) => { try { t.contentHint = 'speech'; } catch (_) {} });
      voice.placeholderVideo = voiceMakePlaceholderVideo();
      voice.camOn = false;
      voice.camTrack = null;
      voice.remoteStreams = {};
      voice.sendStream = new MediaStream([
        ...voice.localStream.getAudioTracks(),
        ...(voice.placeholderVideo ? [voice.placeholderVideo] : [])
      ]);
    } catch (err) {
      voiceSetLobbyBusy(false);
      voiceSetStatus('অডিও ভয়েস রুম');
      voiceLobbyError(await voiceMicErrorText(err));
      return;
    }

    voice.isHost = false;
    voice.myName = name;
    voice.photos = {};
    voice.micOn = true;
    voice.locked = false;
    voice.handRaised = false;
    voice.roster = {};
    voice.conns = {};
    voice.calls = {};

    voice.leaving = false;
    voice.expectedHost = null;
    await voiceLoadTurn();
    const peer = new window.Peer({ config: VOICE_ICE, debug: 0 });
    voice.peer = peer;

    peer.on('open', (id) => {
      voice.myId = id;
      voiceAttachMeter(id, voice.localStream);
      voiceJoinOrCreate(0);
    });

    // সদস্যদের ডেটা-কানেকশন রুম-আইডিতে (anchor) আসে, এখানে নয়
    peer.on('connection', (conn) => { try { conn.close(); } catch (_) {} });

    peer.on('call', (call) => {
      if (call.metadata && call.metadata.relayOf) { voiceWireRelayCall(call); return; }
      call.answer(voice.sendStream || voice.localStream, VOICE_CALL_OPTS);
      voiceWireCall(call);
    });

    peer.on('disconnected', () => {
      try { if (!peer.destroyed) peer.reconnect(); } catch (_) {}
    });

    peer.on('error', (err) => {
      const type = err && err.type;
      if (type === 'peer-unavailable') {
        // হোস্ট বদলের সময় এটা স্বাভাবিক — আবার চেষ্টা হবে
        return;
      }
      if (!voice.joined) {
        if (type === 'network' || type === 'server-error' || type === 'socket-error') {
          voiceFail('সার্ভারে সংযোগ করা যাচ্ছে না। ইন্টারনেট চেক করে আবার চেষ্টা করুন।');
        } else {
          voiceFail('সংযোগে সমস্যা হয়েছে। আবার চেষ্টা করুন।');
        }
      }
    });
  }

  // ---------- নতুন মিটিং তৈরি (মূল হোস্ট) ----------
  // Join চাপলে: মিটিং না থাকলে নিজে থেকেই রুম খুলবে, থাকলে সেখানে যুক্ত হবে
  function voiceJoinOrCreate(attempt) {
    if (!voice.peer || voice.joined) return;
    voice.seqCounter = 0;
    voice.controllerId = null;
    const a = new window.Peer(VOICE_ROOM_ID, { config: VOICE_ICE, debug: 0 });
    let settled = false;
    a.on('open', () => {
      if (settled) return;
      settled = true;
      voice.anchor = a;
      voice.isHost = true;
      voice.isOwnerHost = false;
      voice.roster = {};
      voice.roster[voice.myId] = { name: voice.myName, isHost: true, micOn: voice.micOn, locked: false, hand: false, camOn: false, seq: 0 };
      voiceEnterRoom();
      voiceRenderRoster();
      voiceAlert('👑 হোস্ট হতে নিজের নামের পাশে 👑 চাপুন');
    });
    voiceWireAnchor(a);
    a.on('error', (err) => {
      if (settled) return;
      settled = true;
      try { a.destroy(); } catch (_) {}
      if (err && err.type === 'unavailable-id') {
        voiceFirstJoin(attempt);   // মিটিং চলছে — যুক্ত হই
      } else if (attempt < 2) {
        setTimeout(() => voiceJoinOrCreate(attempt + 1), 1500);
      } else {
        voiceFail('সার্ভারে সংযোগ করা যাচ্ছে না। ইন্টারনেট চেক করে আবার চেষ্টা করুন।');
      }
    });
  }

  function voiceWireAnchor(a) {
    a.on('connection', (conn) => {
      if (voice.anchor !== a || !voice.isHost) { try { conn.close(); } catch (_) {} return; }
      if (conn.metadata && conn.metadata.probe) {
        conn.on('open', () => setTimeout(() => { try { conn.close(); } catch (_) {} }, 1500));
        return;
      }
      voiceHostHandleConn(conn);
    });
    a.on('disconnected', () => {
      try { if (!a.destroyed && voice.anchor === a) a.reconnect(); } catch (_) {}
    });
  }

  // ---------- প্রথমবার যুক্ত হওয়া ----------
  function voiceHelloPayload(rejoin) {
    const ownerSecret = '';
    const mine = voice.roster[voice.myId];
    return {
      type: 'hello',
      name: voice.myName,
      micOn: voice.micOn,
      camOn: voice.camOn,
      rejoin: !!rejoin,
      seq: mine && typeof mine.seq === 'number' ? mine.seq : null,
      ownerSecret,
      photo: voiceMyPhoto()
    };
  }

  function voiceFirstJoin(attempt) {
    attempt = attempt || 0;
    const peer = voice.peer;
    const conn = peer.connect(VOICE_ROOM_ID, { reliable: true, metadata: { name: voice.myName } });
    let opened = false;
    conn.on('open', () => {
      opened = true;
      voiceWireHostConn(conn);
      conn.send(voiceHelloPayload(false));
    });
    setTimeout(() => {
      if (!opened && !voice.joined && voice.peer === peer) {
        try { conn.close(); } catch (_) {}
        // আগের রুম এখনো বন্ধ হচ্ছে — আবার চেষ্টা
        if (attempt < 3) voiceJoinOrCreate(attempt + 1);
        else voiceFail('মিটিংয়ে যুক্ত হওয়া যায়নি। একটু পরে আবার Join চাপুন।');
      }
    }, 10000);
  }

  function voiceWireHostConn(conn) {
    voice.hostConn = conn;
    conn.on('data', voiceOnMemberData);
    conn.on('close', () => {
      if (voice.hostConn !== conn) return;
      voice.hostConn = null;
      voiceOnHostGone();
    });
  }

  // ---------- হোস্ট চলে গেলে মিটিং চলতেই থাকবে ----------
  function voiceOnHostGone() {
    if (!voice.joined || voice.leaving || voice.isHost) return;
    voiceSetStatus('⏳ হোস্ট বদল হচ্ছে... মিটিং চলছে');
    let target = voice.expectedHost;
    voice.expectedHost = null;
    if (!target) {
      // যিনি সবার আগে যুক্ত হয়েছিলেন তিনি নতুন হোস্ট হবেন
      const candidates = Object.entries(voice.roster)
        .filter(([, p]) => !p.isHost)
        .sort((x, y) => (x[1].seq || 0) - (y[1].seq || 0) || (x[0] < y[0] ? -1 : 1));
      target = candidates.length ? candidates[0][0] : voice.myId;
      voiceAlert('হোস্ট বের হয়েছেন — মিটিং চলছে, নতুন হোস্ট ঠিক করা হচ্ছে');
    }
    if (target === voice.myId) voiceTakeover(0);
    else setTimeout(() => voiceReconnect(0), 1200);
  }

  function voiceTakeoverIsOwner() {
    const own = !!voice.pendingOwnerTakeover;
    voice.pendingOwnerTakeover = false;
    return own;
  }

  function voiceReconnect(attempt) {
    if (!voice.joined || voice.leaving || voice.isHost || !voice.peer) return;
    if (voice.hostConn && voice.hostConn.open) return;
    const conn = voice.peer.connect(VOICE_ROOM_ID, { reliable: true, metadata: { name: voice.myName } });
    let opened = false;
    conn.on('open', () => {
      opened = true;
      voiceWireHostConn(conn);
      conn.send(voiceHelloPayload(true));
    });
    setTimeout(() => {
      if (opened) return;
      try { conn.close(); } catch (_) {}
      if (!voice.joined || voice.leaving || voice.isHost) return;
      // অনেকক্ষণ কোনো হোস্ট না পেলে নিজেই হোস্ট হওয়ার চেষ্টা
      if (attempt >= 10) voiceTakeover(0);
      else setTimeout(() => voiceReconnect(attempt + 1), 2000);
    }, 4500);
  }

  function voiceTakeover(attempt) {
    if (!voice.joined || voice.leaving || voice.isHost) return;
    const a = new window.Peer(VOICE_ROOM_ID, { config: VOICE_ICE, debug: 0 });
    let settled = false;
    a.on('open', () => {
      if (settled || !voice.joined || voice.leaving) { try { a.destroy(); } catch (_) {} return; }
      settled = true;
      voiceBecomeActingHost(a, { owner: voiceTakeoverIsOwner() });
    });
    voiceWireAnchor(a);
    a.on('error', (err) => {
      if (settled) return;
      settled = true;
      try { a.destroy(); } catch (_) {}
      if (err && err.type === 'unavailable-id') {
        // আগের হোস্টের আইডি এখনো ছাড়া হয়নি, বা অন্য কেউ হোস্ট হয়ে গেছেন — তাঁর সাথে যুক্ত হওয়ার চেষ্টা
        voiceTryJoinExisting(() => {
          if (attempt < 30) setTimeout(() => voiceTakeover(attempt + 1), 2500);
          else { showToast('মিটিংয়ের সংযোগ বিচ্ছিন্ন হয়েছে'); voiceLeave(true); }
        });
      } else if (attempt < 30) {
        setTimeout(() => voiceTakeover(attempt + 1), 2500);
      }
    });
  }

  function voiceTryJoinExisting(onFail) {
    if (!voice.peer || voice.isHost) return;
    const conn = voice.peer.connect(VOICE_ROOM_ID, { reliable: true, metadata: { name: voice.myName } });
    let opened = false;
    conn.on('open', () => {
      opened = true;
      voiceWireHostConn(conn);
      conn.send(voiceHelloPayload(true));
    });
    setTimeout(() => {
      if (opened) return;
      try { conn.close(); } catch (_) {}
      onFail();
    }, 4000);
  }

  function voiceBecomeActingHost(a, opts) {
    opts = opts || {};
    const mine = voice.roster[voice.myId] || {};
    const oldCoord = Object.keys(voice.roster).find((id) => voice.roster[id].isHost && id !== voice.myId);
    if (voice.controllerId && voice.controllerId === oldCoord) voice.controllerId = null;
    // আগের হোস্ট (যদি থাকেন) আবার যুক্ত হলে হোস্টই থাকবেন
    voice.pendingController = voice.controllerId && voice.controllerId !== voice.myId ? voice.controllerId : null;
    if (voice.pendingController) voice.controllerId = null;
    voice.anchor = a;
    voice.isHost = true;
    voice.isOwnerHost = !!opts.owner;
    voice.locked = false;
    voice.handRaised = false;
    voice.conns = {};
    voice.seqCounter = Math.max(voice.seqCounter || 0,
      ...Object.values(voice.roster).map((p) => p.seq || 0));
    // বাকিরা নিজে থেকেই আবার যুক্ত হবেন (অডিও কল চলতেই থাকে)
    voice.roster = {};
    voice.roster[voice.myId] = {
      name: voice.myName, isHost: true, micOn: voice.micOn, locked: false, hand: false,
      camOn: voice.camOn, seq: typeof mine.seq === 'number' ? mine.seq : 0
    };
    voiceApplyMicTrack();
    voiceEnterRoom();
    voiceBroadcastRoster();
    voice.linkMap = {}; voice.relayLoad = {};
    if (!voice.controllerId) voiceAlert('মিটিং চলছে — হোস্ট নেই, যে কেউ নিজের নামের পাশে 👑 চেপে হোস্ট হতে পারবেন');
  }

  // মূল হোস্ট ফিরে এলে হোস্টের দায়িত্ব তাঁকে ফিরিয়ে দেওয়া
  function voiceHandOverToOwner(ownerId) {
    if (!voice.isHost || voice.handingOver) return;
    voice.handingOver = true;
    const ownerConn = voice.conns[ownerId];
    try {
      if (ownerConn && ownerConn.open) {
        ownerConn.send({ type: 'takeHost', allLocked: !!voice.allLocked, ownerHash: voice.ownerHash, seqCounter: voice.seqCounter });
      }
    } catch (_) {}
    Object.entries(voice.conns).forEach(([id, c]) => {
      if (id === ownerId) return;
      try { if (c.open) c.send({ type: 'handover', newHostId: ownerId }); } catch (_) {}
    });
    voiceAlert('👑 মূল হোস্ট ফিরে এসেছেন — হোস্টের দায়িত্ব তাঁকে দেওয়া হলো');
    setTimeout(() => {
      const anchor = voice.anchor;
      voice.anchor = null;
      voice.isHost = false;
      voice.isOwnerHost = false;
      voice.conns = {};
      voice.expectedHost = ownerId;
      // হোস্ট-তালিকা থেকে নিজের জায়গা ঠিক রাখা
      Object.values(voice.roster).forEach((p) => { p.isHost = false; });
      if (voice.roster[ownerId]) voice.roster[ownerId].isHost = true;
      try { if (anchor) anchor.destroy(); } catch (_) {}
      voice.handingOver = false;
      voiceEnterRoom();
      voiceRenderRoster();
      setTimeout(() => { voice.expectedHost = null; voiceReconnect(0); }, 1500);
    }, 500);
  }

  function voiceFail(msg) {
    voiceCleanup();
    voiceSetLobbyBusy(false);
    voiceSetStatus('অডিও ভয়েস রুম');
    vEl('voice-lobby-view') && vEl('voice-lobby-view').classList.remove('hidden');
    vEl('voice-active-view') && vEl('voice-active-view').classList.add('hidden');
    voiceLobbyError(msg);
  }

  function voiceEnterRoom() {
    voice.joined = true;
    voiceStartMeetUi();
    voiceSetLobbyBusy(false);
    vEl('voice-lobby-view') && vEl('voice-lobby-view').classList.add('hidden');
    vEl('voice-active-view') && vEl('voice-active-view').classList.remove('hidden');
    voiceSetRoomLive(true);
    voiceApplyMicTrack();
    voiceUpdateControls();
  }

  // ---------- হোস্টের দিক ----------
  function voiceHostHandleConn(conn) {
    conn.on('open', () => {
      voice.conns[conn.peer] = conn;
    });
    conn.on('data', (msg) => voiceOnHostData(conn, msg));
    conn.on('close', () => voiceHostRemove(conn.peer));
    conn.on('error', () => voiceHostRemove(conn.peer));
  }

  function voiceHostRemove(peerId) {
    if (!voice.isHost || voice.handingOver || voice.leaving) return;
    if (!voice.roster[peerId] && !voice.conns[peerId]) return;
    const name = voice.roster[peerId] ? voice.roster[peerId].name : '';
    delete voice.conns[peerId];
    delete voice.roster[peerId];
    if (voice.photos) delete voice.photos[peerId];
    voiceHostDropRelaysOf(peerId);
    delete voice.linkMap[peerId];
    delete voice.relayLoad[peerId];
    if (voice.controllerId === peerId) {
      voice.controllerId = null;
      if (name) voiceAlert(`${name} (হোস্ট) বের হয়েছেন — যে কেউ 👑 চেপে হোস্ট হতে পারবেন`);
      voiceBroadcastRoster();
      return;
    }
    if (name) voiceAlert(`${name} মিটিং থেকে বের হয়েছেন`);
    voiceBroadcastRoster();
  }

  function voiceOnHostData(conn, msg) {
    if (!msg || typeof msg !== 'object') return;
    const id = conn.peer;
    if (msg.type === 'hello') {
      voice.conns[id] = conn;
      // সবাই মিউট থাকলে নতুন সদস্যও মিউট অবস্থায় ঢুকবে
      const lockNew = voice.allLocked === true;
      let seq = typeof msg.seq === 'number' ? msg.seq : null;
      if (seq === null) seq = ++voice.seqCounter;
      else voice.seqCounter = Math.max(voice.seqCounter, seq);
      voice.roster[id] = {
        name: String(msg.name || 'সদস্য').slice(0, 40),
        isHost: false,
        micOn: !!msg.micOn,
        locked: lockNew,
        hand: false,
        camOn: !!msg.camOn,
        seq
      };
      if (voice.pendingController === id && !voice.controllerId) {
        voice.controllerId = id;
        voice.pendingController = null;
        voice.roster[id].locked = false;
      }
      conn.send({ type: 'welcome', locked: voice.roster[id].locked });
      // ছবি: নতুন সদস্যকে সবার ছবি, বাকিদের নতুন সদস্যের ছবি
      if (!voice.photos) voice.photos = {};
      const myPh = voiceMyPhoto();
      if (myPh) voice.photos[voice.myId] = myPh; else delete voice.photos[voice.myId];
      try { conn.send({ type: 'photos', photos: voice.photos }); } catch (_) {}
      voiceHostSetPhoto(id, msg.photo);
      if (!msg.rejoin) voiceAlert(`${voice.roster[id].name} মিটিংয়ে যুক্ত হয়েছেন`);
      voiceBroadcastRoster();

    } else if (msg.type === 'state' && voice.roster[id]) {
      voice.roster[id].micOn = !!msg.micOn;
      if (typeof msg.camOn === 'boolean') voice.roster[id].camOn = msg.camOn;
      voiceBroadcastRoster();
    } else if (msg.type === 'hand' && voice.roster[id]) {
      voice.roster[id].hand = !!msg.raised;
      voiceBroadcastRoster();
    } else if (msg.type === 'links' && voice.roster[id]) {
      voice.linkMap[id] = Array.isArray(msg.ok) ? msg.ok.map(String).slice(0, 60) : [];
    } else if (msg.type === 'relayReq' && voice.roster[id] && msg.peer) {
      voiceHostRelay(id, String(msg.peer));
    } else if (msg.type === 'photo' && voice.roster[id]) {
      voiceHostSetPhoto(id, msg.photo);
    } else if (msg.type === 'ctl') {
      voiceExecCtl(id, msg.action, msg.target);
    }
  }

  // হোস্টের নির্দেশ (সমন্বয়কারী যাচাই করে কার্যকর করে) — হোস্ট একজনই
  function voiceExecCtl(from, action, target) {
    if (!voice.isHost) return;
    if (action === 'claim') {
      if (!voice.controllerId || !voice.roster[voice.controllerId]) {
        voice.controllerId = from;
        if (voice.roster[from]) { voice.roster[from].hand = false; voiceHostSetLock(from, false); }
      }
      voiceBroadcastRoster();
      return;
    }
    if (voice.controllerId !== from) return;   // শুধু হোস্টই কন্ট্রোল করতে পারবেন
    if (action === 'release') voice.controllerId = null;
    else if (action === 'muteAll') voiceHostMuteAll();
    else if (action === 'allowAll') voiceHostAllowAll();
    else if (action === 'toggle' && target) voiceHostToggleOne(target);
    else if (action === 'lowerHand' && target) voiceHostLowerHand(target);
    voiceBroadcastRoster();
  }

  function voiceCheckHandAlerts(oldR, newR, controller) {
    if (!voice.myId || controller !== voice.myId) return;
    Object.entries(newR).forEach(([id, p]) => {
      if (id !== voice.myId && p.hand && !(oldR[id] && oldR[id].hand)) {
        voiceAlert(`✋ ${p.name} কথা বলতে চাইছেন`, true);
      }
    });
  }

  function voiceCtl(action, target) {
    if (voice.isHost) voiceExecCtl(voice.myId, action, target);
    else voiceSendToHost({ type: 'ctl', action, target });
  }

  function voiceUiClaimHost() {
    if (voice.controllerId && voice.controllerId !== voice.myId && voice.roster[voice.controllerId]) {
      voiceAlert(`এখন ${voice.roster[voice.controllerId].name} হোস্ট আছেন — একসাথে একজনই হোস্ট হতে পারেন`);
      return;
    }
    if (voiceIsController()) voiceCtl('release');
    else voiceCtl('claim');
  }
  function voiceUiMuteAll() { if (voiceIsController()) { voiceCtl('muteAll'); voiceAlert('🔇 সবার মাইক্রোফোন মিউট করা হয়েছে'); } }
  function voiceUiAllowAll() { if (voiceIsController()) { voiceCtl('allowAll'); voiceAlert('🎙️ সবাই এখন কথা বলতে পারবেন'); } }

  function voiceBroadcastRoster() {
    if (!voice.isHost) return;
    try {
      const snap = voice._lastHands || {};
      const cur = {};
      Object.entries(voice.roster).forEach(([id, p]) => { cur[id] = { hand: !!p.hand }; });
      voiceCheckHandAlerts(snap, voice.roster, voice.controllerId);
      voice._lastHands = cur;
    } catch (_) {}
    if (voice.roster[voice.myId]) {
      voice.roster[voice.myId].micOn = voice.micOn;
      voice.roster[voice.myId].camOn = voice.camOn;
    }
    if (voice.controllerId && !voice.roster[voice.controllerId]) voice.controllerId = null;
    const payload = { type: 'roster', roster: voice.roster, hostId: voice.myId, controller: voice.controllerId };
    Object.values(voice.conns).forEach((c) => {
      try { if (c.open) c.send(payload); } catch (_) {}
    });
    voiceRenderRoster();
  }

  function voiceHostSetLock(peerId, locked) {
    const p = voice.roster[peerId];
    if (!p) return;
    if (peerId === voice.controllerId && locked) return; // হোস্ট নিজে মিউট হবেন না
    p.locked = locked;
    if (!locked) p.hand = false;
    if (peerId === voice.myId) {
      voiceOnMemberData({ type: 'lock', locked });
      return;
    }
    const c = voice.conns[peerId];
    try { if (c && c.open) c.send({ type: 'lock', locked }); } catch (_) {}
  }

  function voiceHostMuteAll() {
    voice.allLocked = true;
    Object.keys(voice.roster).forEach((id) => voiceHostSetLock(id, true));
    voiceBroadcastRoster();
  }

  function voiceHostAllowAll() {
    voice.allLocked = false;
    Object.keys(voice.roster).forEach((id) => voiceHostSetLock(id, false));
    voiceBroadcastRoster();
  }

  function voiceHostLowerHand(peerId) {
    const p = voice.roster[peerId];
    if (!p) return;
    p.hand = false;
    if (peerId === voice.myId) {
      voiceOnMemberData({ type: 'handDown' });
    } else {
      const c = voice.conns[peerId];
      try { if (c && c.open) c.send({ type: 'handDown' }); } catch (_) {}
    }
    voiceBroadcastRoster();
  }

  function voiceHostToggleOne(peerId) {
    const p = voice.roster[peerId];
    if (!p) return;
    voiceHostSetLock(peerId, !p.locked);
    voiceBroadcastRoster();
  }

  // ---------- সদস্যের দিক ----------
  function voiceOnMemberData(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'welcome') {
      voice.locked = !!msg.locked;
      voiceEnterRoom();
      voiceReportLinks();
    } else if (msg.type === 'roster') {
      voiceCheckHandAlerts(voice.roster, msg.roster || {}, msg.controller || null);
      voice.roster = msg.roster || {};
      voice.controllerId = msg.controller || null;
      voiceUpdateControls();
      voiceSyncCalls();
      Object.keys(voice.relayCalls).forEach((pid) => { if (!voice.roster[pid]) voiceCloseRelay(pid); });
      Object.keys(voice.relays).forEach((key) => {
        const [to, of] = key.split('|');
        if (!voice.roster[to] || !voice.roster[of]) { const c = voice.relays[key]; delete voice.relays[key]; try { c.close(); } catch (_) {} }
      });
      voiceRenderRoster();
    } else if (msg.type === 'doRelay' && Array.isArray(msg.pairs)) {
      msg.pairs.forEach((pr) => { if (Array.isArray(pr)) voiceRelayOne(String(pr[0]), String(pr[1]), 0); });
    } else if (msg.type === 'photos') {
      if (!voice.photos) voice.photos = {};
      Object.entries(msg.photos || {}).forEach(([pid, ph]) => {
        if (typeof ph === 'string' && ph.indexOf('data:image/') === 0 && ph.length < 30000) voice.photos[pid] = ph;
        else delete voice.photos[pid];
      });
      voiceRenderRoster();
    } else if (msg.type === 'handover') {
      voice.expectedHost = msg.newHostId || null;
    } else if (msg.type === 'takeHost') {
      // আমি মূল হোস্ট — দায়িত্ব ফিরে পাচ্ছি
      voice.ownerHash = msg.ownerHash || voice.ownerHash;
      voice.allLocked = !!msg.allLocked;
      voice.seqCounter = Math.max(voice.seqCounter || 0, msg.seqCounter || 0);
      voice.expectedHost = voice.myId;
      voice.pendingOwnerTakeover = true;
    } else if (msg.type === 'hostLeft') {
      voice.expectedHost = null;
    } else if (msg.type === 'lock') {
      voice.locked = !!msg.locked;
      if (!voice.locked) voice.handRaised = false;
      voiceApplyMicTrack();
      voiceUpdateControls();
      voiceAlert(voice.locked ? '🔇 হোস্ট আপনার মাইক মিউট করেছেন' : '🎙️ হোস্ট আপনাকে কথা বলার অনুমতি দিয়েছেন');
    } else if (msg.type === 'handDown') {
      voice.handRaised = false;
      voiceUpdateControls();
      voiceAlert('✋ হোস্ট আপনার হাত তোলা দেখেছেন');
    } else if (msg.type === 'end') {
      showToast('হোস্ট মিটিং শেষ করেছেন');
      voiceLeave(true);
    }
  }

  function voiceSendToHost(msg) {
    try { if (voice.hostConn && voice.hostConn.open) voice.hostConn.send(msg); } catch (_) {}
  }

  // নতুন সদস্য রোস্টারে থাকা সবাইকে কল করবে; যারা চলে গেছে তাদের কল বন্ধ হবে
  function voiceSyncCalls() {
    const ids = Object.keys(voice.roster);
    ids.forEach((id) => {
      if (id === voice.myId || voice.calls[id]) return;
      // দুই দিক থেকে একসাথে কল এড়াতে: যার আইডি বড় সে কল করবে, হোস্টকে সবাই কল করবে
      const target = voice.roster[id];
      if (target.isHost || voice.myId > id) {
        try {
          const call = voice.peer.call(id, voice.sendStream || voice.localStream, VOICE_CALL_OPTS);
          if (call) voiceWireCall(call);
        } catch (_) {}
      }
    });
    // কল বন্ধ হলে নিজেই মুছে যায়; হোস্ট বদলের সময় তালিকা ক্ষণিক খালি থাকলেও অডিও কাটবে না
  }

  function voiceWireCall(call) {
    const id = call.peer;
    if (voice.calls[id] && voice.calls[id] !== call) {
      const old = voice.calls[id];
      voice.calls[id] = call;
      try { old.close(); } catch (_) {}
    }
    voice.calls[id] = call;
    if (voice.linkState[id] !== 'ok') voiceSetLink(id, 'connecting');
    try {
      const pc = call.peerConnection;
      if (pc) {
        pc.addEventListener('iceconnectionstatechange', () => {
          if (voice.calls[id] !== call) return;
          const s = pc.iceConnectionState;
          if (s === 'failed') { voiceSetLink(id, 'failed'); voiceRequestRelay(id); }
          else if ((s === 'connected' || s === 'completed') && voice.linkState[id] === 'failed') voiceSetLink(id, 'ok');
        });
      }
    } catch (_) {}
    setTimeout(() => {
      if (voice.joined && voice.calls[id] === call && voice.linkState[id] !== 'ok') voiceRequestRelay(id);
    }, 6000);
    call.on('stream', (remote) => {
      if (voice.calls[id] !== call) return;
      if (voice.relayCalls[id]) voiceCloseRelay(id);   // সরাসরি সংযোগ হয়ে গেছে — রিলে লাগবে না
      voiceSetLink(id, 'ok');
      const pool = vEl('voice-audio-pool');
      if (!pool) return;
      let audio = document.getElementById('voice-audio-' + id);
      if (!audio) {
        audio = document.createElement('audio');
        audio.id = 'voice-audio-' + id;
        audio.autoplay = true;
        audio.setAttribute('playsinline', 'true');
        pool.appendChild(audio);
      }
      if (audio.srcObject !== remote) {
        audio.srcObject = remote;
        voiceAttachMeter(id, remote);
      }
      voice.remoteStreams[id] = remote;
      voiceTuneConnection(call);
      // কল চলাকালীন ক্যামেরা চালু থাকলে নতুন কলেও ভিডিও যাবে
      if (voice.camOn && voice.camTrack) {
        const vs = voiceVideoSender(call);
        if (vs && vs.track !== voice.camTrack) vs.replaceTrack(voice.camTrack).catch(() => {});
      }
      voiceRenderVideos();
      audio.muted = !voice.speakerOn;
      audio.volume = 1;
      const p = audio.play();
      if (p && p.catch) p.catch(() => voiceShowTapToHear());
    });
    // পুরোনো (বদলে যাওয়া) কল বন্ধ হলে নতুন কলের অডিও যেন মুছে না যায়
    call.on('close', () => { if (voice.calls[id] === call) voiceDropCall(id); });
    call.on('error', () => { if (voice.calls[id] === call) voiceDropCall(id); });
  }

  // ==================== কো-অর্ডিনেটরের মাধ্যমে অডিও রিলে ====================
  // দুই সদস্যের ফোনে সরাসরি সংযোগ না হলে, কো-অর্ডিনেটরের ফোন একজনের কথা অন্যজনকে পাঠিয়ে দেয় (কোনো সার্ভার লাগে না)
  // কার সাথে সরাসরি সংযোগ আছে, কো-অর্ডিনেটরকে জানানো (যাতে যে কাউকে রিলে বানানো যায়)
  function voiceOkLinks() {
    return Object.keys(voice.linkState).filter((pid) => voice.linkState[pid] === 'ok');
  }
  function voiceReportLinks() {
    if (!voice.joined) return;
    clearTimeout(voice._linkRepT);
    voice._linkRepT = setTimeout(() => {
      if (voice.isHost) voice.linkMap[voice.myId] = voiceOkLinks();
      else voiceSendToHost({ type: 'links', ok: voiceOkLinks() });
    }, 400);
  }
  function voiceHasLink(x, y) {
    if (x === voice.myId) return voice.linkState[y] === 'ok';
    const l = voice.linkMap[x];
    return !!(l && l.indexOf(y) >= 0);
  }

  function voiceRequestRelay(id) {
    if (!voice.joined || id === voice.myId || !voice.roster[id]) return;
    if (voice.relayCalls[id]) return;
    const now = Date.now();
    if (voice.relayAsked[id] && now - voice.relayAsked[id] < 10000) return;
    voice.relayAsked[id] = now;
    if (voice.isHost) voiceHostRelay(voice.myId, id);
    else voiceSendToHost({ type: 'relayReq', peer: id });
  }

  // a আর b-এর সংযোগ নেই: দুজনের সাথেই সংযুক্ত এমন যে কাউকে (সবচেয়ে কম ব্যস্ত) রিলে বানানো হয়
  function voiceHostRelay(a, b, attempt) {
    attempt = attempt || 0;
    if (!voice.isHost || !voice.roster[a] || !voice.roster[b] || a === b) return;
    voice.linkMap[voice.myId] = voiceOkLinks();
    const cands = Object.keys(voice.roster)
      .filter((r) => r !== a && r !== b && voiceHasLink(r, a) && voiceHasLink(r, b))
      .sort((x, y) => (voice.relayLoad[x] || 0) - (voice.relayLoad[y] || 0));
    const r = cands[0];
    if (!r) {
      // এখনো কারো সাথে দুজনের সংযোগ হয়নি — একটু পরে আবার দেখা
      if (attempt < 8) setTimeout(() => voiceHostRelay(a, b, attempt + 1), 2500);
      return;
    }
    voice.relayLoad[r] = (voice.relayLoad[r] || 0) + 1;
    if (r === voice.myId) {
      voiceRelayOne(a, b, 0);
      voiceRelayOne(b, a, 0);
    } else {
      const c = voice.conns[r];
      try { if (c && c.open) c.send({ type: 'doRelay', pairs: [[a, b], [b, a]] }); } catch (_) {}
    }
  }

  function voiceRelayOne(to, of, attempt) {
    if (!voice.joined || to === voice.myId || of === voice.myId) return;
    if (!voice.roster[to] || !voice.roster[of]) return;
    const key = to + '|' + of;
    if (voice.relays[key]) return;
    const rs = voice.remoteStreams[of];
    const tracks = rs ? rs.getAudioTracks() : [];
    if (!tracks.length) {
      if (attempt < 6) setTimeout(() => voiceRelayOne(to, of, attempt + 1), 3000);
      return;
    }
    try {
      const call = voice.peer.call(to, new MediaStream(tracks),
        Object.assign({}, VOICE_CALL_OPTS, { metadata: { relayOf: of } }));
      if (!call) return;
      voice.relays[key] = call;
      const done = () => { if (voice.relays[key] === call) delete voice.relays[key]; };
      call.on('close', done);
      call.on('error', done);
    } catch (_) {}
  }

  function voiceHostDropRelaysOf(peerId) {
    Object.keys(voice.relays || {}).forEach((key) => {
      const [to, of] = key.split('|');
      if (to === peerId || of === peerId) {
        const c = voice.relays[key];
        delete voice.relays[key];
        try { c.close(); } catch (_) {}
      }
    });
  }

  function voiceWireRelayCall(call) {
    const of = call.metadata.relayOf;
    if (!voice.joined || of === voice.myId || voice.linkState[of] === 'ok') { try { call.close(); } catch (_) {} return; }
    if (voice.relayCalls[of] && voice.relayCalls[of] !== call) voiceCloseRelay(of);
    voice.relayCalls[of] = call;
    try { call.answer(undefined, VOICE_CALL_OPTS); } catch (_) { try { call.answer(); } catch (__) {} }
    call.on('stream', (remote) => {
      if (voice.relayCalls[of] !== call) return;
      if (voice.linkState[of] === 'ok') { voiceCloseRelay(of); return; }
      const pool = vEl('voice-audio-pool');
      if (!pool) return;
      let audio = document.getElementById('voice-relay-' + of);
      if (!audio) {
        audio = document.createElement('audio');
        audio.id = 'voice-relay-' + of;
        audio.autoplay = true;
        audio.setAttribute('playsinline', 'true');
        pool.appendChild(audio);
      }
      audio.srcObject = remote;
      audio.muted = !voice.speakerOn;
      audio.volume = 1;
      call._live = true;
      voiceAttachMeter(of, remote);
      voiceSetLink(of, 'relay');
      const p = audio.play();
      if (p && p.catch) p.catch(() => voiceShowTapToHear());
    });
    const done = () => { if (voice.relayCalls[of] === call) voiceCloseRelay(of); };
    call.on('close', done);
    call.on('error', done);
  }

  function voiceCloseRelay(of) {
    const call = voice.relayCalls[of];
    delete voice.relayCalls[of];
    if (call) { call._live = false; try { call.close(); } catch (_) {} }
    const audio = document.getElementById('voice-relay-' + of);
    if (audio) { audio.srcObject = null; audio.remove(); }
    if (voice.linkState[of] === 'relay') { voice.linkState[of] = 'failed'; voiceRenderRoster(); }
    // রিলে বন্ধ হয়ে গেলে (রিলে-কারী চলে গেলে) অন্য কাউকে দিয়ে আবার চেষ্টা
    setTimeout(() => {
      if (voice.joined && voice.roster[of] && voice.linkState[of] !== 'ok' && !voice.relayCalls[of]) voiceRequestRelay(of);
    }, 1500);
  }

  function voiceDropCall(id) {
    const call = voice.calls[id];
    delete voice.calls[id];
    delete voice.linkState[id];
    delete voice.remoteStreams[id];
    voiceDetachMeter(id);
    voiceRenderVideos();
    if (call) { try { call.close(); } catch (_) {} }
    const audio = document.getElementById('voice-audio-' + id);
    if (audio) { audio.srcObject = null; audio.remove(); }
  }

  // ---------- কন্ট্রোল বাটন ----------
  function voiceToggleMic() {
    if (voice.locked) {
      voiceAlert('হোস্ট মাইক মিউট করে রেখেছেন — কথা বলতে ✋ হ্যান্ড রেইজ চাপুন');
      return;
    }
    voice.micOn = !voice.micOn;
    voiceApplyMicTrack();
    voiceUpdateControls();
    if (voice.isHost) voiceBroadcastRoster();
    else voiceSendToHost({ type: 'state', micOn: voice.micOn, camOn: voice.camOn });
  }

  function voiceToggleSpeaker() {
    voice.speakerOn = !voice.speakerOn;
    voiceResumeAllAudio();
    voiceUpdateControls();
  }

  function voiceToggleHand() {
    if (voiceIsController()) return;
    voice.handRaised = !voice.handRaised;
    if (voice.isHost) {
      if (voice.roster[voice.myId]) voice.roster[voice.myId].hand = voice.handRaised;
      voiceBroadcastRoster();
    } else {
      voiceSendToHost({ type: 'hand', raised: voice.handRaised });
    }
    voiceUpdateControls();
    voiceAlert(voice.handRaised ? '✋ হাত তোলা হয়েছে — হোস্ট জানতে পেরেছেন' : 'হাত নামানো হয়েছে');
  }

  function voiceUpdateControls() {
    const micOn = voice.micOn && !voice.locked;
    const micBtn = vEl('voice-mic-btn');
    if (micBtn) {
      micBtn.classList.toggle('active', micOn);
      micBtn.classList.toggle('locked', voice.locked);
    }
    if (vEl('voice-mic-icon')) vEl('voice-mic-icon').textContent = voice.locked ? '🔒' : (micOn ? '🎙️' : '🔇');
    if (vEl('voice-mic-label')) {
      vEl('voice-mic-label').textContent = voice.locked ? 'হোস্ট মিউট' : (micOn ? 'মাইক চালু' : 'মাইক বন্ধ');
    }
    const spBtn = vEl('voice-speaker-btn');
    if (spBtn) spBtn.classList.toggle('active', voice.speakerOn);
    if (vEl('voice-speaker-icon')) vEl('voice-speaker-icon').textContent = voice.speakerOn ? '🔊' : '🔈';
    if (vEl('voice-speaker-label')) vEl('voice-speaker-label').textContent = voice.speakerOn ? 'স্পিকার অন' : 'স্পিকার অফ';
    const handBtn = vEl('voice-hand-btn');
    if (handBtn) {
      handBtn.classList.toggle('hidden', voiceIsController());
      handBtn.classList.toggle('active', voice.handRaised);
    }
    if (vEl('voice-hand-label')) vEl('voice-hand-label').textContent = voice.handRaised ? 'হাত নামান' : 'হ্যান্ড রেইজ';
    if (vEl('voice-leave-label')) vEl('voice-leave-label').textContent = 'Leave Meeting';
    const hostBar = vEl('voice-host-controls');
    if (hostBar) hostBar.classList.toggle('hidden', !voiceIsController());
    if (voice.joined) {
      const ctrl = voice.controllerId && voice.roster[voice.controllerId];
      voiceSetStatus(voiceIsController() ? '👑 আপনি হোস্ট — লাইভ'
        : (ctrl ? `🟢 লাইভ · হোস্ট: ${ctrl.name}` : '🟢 লাইভ · এখন কোনো হোস্ট নেই'));
    }
    const camBtn = vEl('voice-cam-btn');
    if (camBtn) camBtn.classList.toggle('active', voice.camOn);
    if (vEl('voice-cam-icon')) vEl('voice-cam-icon').textContent = voice.camOn ? '📹' : '📷';
    if (vEl('voice-cam-label')) vEl('voice-cam-label').textContent = voice.camOn ? 'ক্যামেরা অন' : 'ক্যামেরা অফ';
  }

  function voiceEscape(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function voiceRenderRoster() {
    const list = vEl('voice-participants-list');
    const countEl = vEl('voice-participant-count');
    const ctrlId = voice.controllerId;
    const amCtrl = voiceIsController();
    const entries = Object.entries(voice.roster).sort((a, b) =>
      ((b[0] === ctrlId ? 2 : 0) + (b[0] === voice.myId ? 1 : 0)) -
      ((a[0] === ctrlId ? 2 : 0) + (a[0] === voice.myId ? 1 : 0)) ||
      ((a[1].seq || 0) - (b[1].seq || 0)));
    if (countEl) {
      countEl.textContent = toBengaliNumber(entries.length);
    }
    if (!list) return;
    list.innerHTML = entries.map(([id, p]) => {
      const isMe = id === voice.myId;
      const isCtrl = id === ctrlId;
      const speaking = p.micOn && !p.locked;
      const me = isMe ? ' (আপনি)' : '';
      const ls = voice.linkState[id];
      const link = isMe ? '' : (ls === 'ok' ? ' · 🔗 অডিও সংযুক্ত' : ls === 'relay' ? ' · 🔁 রিলে দিয়ে সংযুক্ত' : (ls === 'failed' ? ' · ❌ সংযোগ ব্যর্থ' : ' · ⏳ সংযোগ হচ্ছে'));
      // 👑 আইকন সবার নামের পাশে: নিজের আইকনে চাপলে হোস্ট হবেন (হোস্ট না থাকলে), আবার চাপলে ছেড়ে দেবেন
      let crown;
      if (isCtrl) {
        crown = isMe
          ? '<button type="button" class="voice-crown is-host mine" title="হোস্ট ছেড়ে দিন">👑 হোস্ট</button>'
          : '<span class="voice-crown is-host">👑 হোস্ট</span>';
      } else if (isMe && !ctrlId) {
        crown = '<button type="button" class="voice-crown mine claimable" title="হোস্ট হোন">👑</button>';
      } else {
        crown = `<span class="voice-crown${isMe ? ' mine' : ''}" title="${ctrlId ? 'অন্য কেউ হোস্ট আছেন' : 'হোস্ট হতে নিজের নামের পাশের 👑 চাপুন'}">👑</span>`;
      }
      const lowerHand = amCtrl && !isMe && p.hand
        ? `<button type="button" class="voice-p-lower" data-peer="${voiceEscape(id)}" title="হাত নামিয়ে দিন">✋✓</button>`
        : '';
      const hostCtrl = amCtrl && !isMe
        ? lowerHand + `<button type="button" class="voice-p-toggle ${p.locked ? 'is-locked' : ''}" data-peer="${voiceEscape(id)}">${p.locked ? '🎙️ আনমিউট' : '🔇 মিউট'}</button>`
        : '';
      return `
        <div class="voice-participant ${p.hand ? 'hand-up' : ''} ${isCtrl ? 'is-controller' : ''}" data-peer="${voiceEscape(id)}">
          ${voicePhotoOf(id) ? `<div class="voice-p-avatar" style="background:url('${voicePhotoOf(id)}') center/cover no-repeat"></div>` : `<div class="voice-p-avatar">${voiceEscape((p.name || '?').trim().charAt(0))}</div>`}
          <div class="voice-p-info">
            <div class="voice-p-name">${voiceEscape(p.name)}${me} ${crown}${p.hand ? ' <span class="voice-hand-tag">✋</span>' : ''} <span class="voice-speak-ind" title="কথা বলছেন">🎙️</span></div>
            <div class="voice-p-state">${p.hand ? '✋ কথা বলতে চাইছেন · ' : ''}${p.locked ? '🔒 হোস্ট মিউট' : (speaking ? '🎙️ মাইক চালু' : '🔇 মাইক বন্ধ')}${p.camOn ? ' · 📹' : ''}${link}</div>
          </div>
          ${hostCtrl}
        </div>`;
    }).join('');
    list.querySelectorAll('button.voice-crown.mine').forEach((btn) => {
      btn.addEventListener('click', voiceUiClaimHost);
    });
    list.querySelectorAll('span.voice-crown.mine').forEach((sp) => {
      sp.addEventListener('click', voiceUiClaimHost);
    });
    if (amCtrl) {
      list.querySelectorAll('.voice-p-toggle').forEach((btn) => {
        btn.addEventListener('click', () => voiceCtl('toggle', btn.getAttribute('data-peer')));
      });
      list.querySelectorAll('.voice-p-lower').forEach((btn) => {
        btn.addEventListener('click', () => voiceCtl('lowerHand', btn.getAttribute('data-peer')));
      });
    }
    voiceRefreshSpeakingMarks();
    voiceRenderVideos();
    voiceUpdateControls();
  }

  function voiceCleanup() {
    voiceStopMeetUi();
    voiceStopMeters();
    if (voice.camTrack) { try { voice.camTrack.stop(); } catch (_) {} }
    if (voice.placeholderVideo) { try { voice.placeholderVideo.stop(); } catch (_) {} }
    voice.camTrack = null;
    voice.placeholderVideo = null;
    voice.camOn = false;
    voice.sendStream = null;
    voice.remoteStreams = {};
    try { if (voice.anchor && !voice.anchor.destroyed) voice.anchor.destroy(); } catch (_) {}
    voice.anchor = null;
    voice.controllerId = null;
    voice._lastHands = {};
    voice.isOwnerHost = false;
    voice.ownerHash = '';
    voice.expectedHost = null;
    voice.handingOver = false;
    voice.pendingOwnerTakeover = false;
    Object.keys(voice.calls).forEach(voiceDropCall);
    Object.keys(voice.relayCalls || {}).forEach(voiceCloseRelay);
    Object.values(voice.relays || {}).forEach((c) => { try { c.close(); } catch (_) {} });
    voice.relays = {};
    voice.relayCalls = {};
    voice.relayAsked = {};
    voice.linkMap = {};
    voice.relayLoad = {};
    Object.values(voice.conns).forEach((c) => { try { c.close(); } catch (_) {} });
    try { if (voice.hostConn) voice.hostConn.close(); } catch (_) {}
    if (voice.localStream) {
      voice.localStream.getTracks().forEach((t) => t.stop());
    }
    try { if (voice.peer && !voice.peer.destroyed) voice.peer.destroy(); } catch (_) {}
    const pool = vEl('voice-audio-pool');
    if (pool) pool.innerHTML = '';
    voice.peer = null;
    voice.hostConn = null;
    voice.conns = {};
    voice.calls = {};
    voice.roster = {};
    voice.photos = {};
    voice.linkState = {};
    voice.localStream = null;
    voice.joined = false;
    voice.isHost = false;
    voice.locked = false;
    voice.allLocked = false;
    voice.handRaised = false;
  }

  function voiceLeave(silent) {
    voice.leaving = true;
    if (voice.isHost) {
      // হোস্ট বের হলেও মিটিং চলবে — বাকিরা নতুন হোস্ট বেছে নেবেন
      Object.values(voice.conns).forEach((c) => { try { if (c.open) c.send({ type: 'hostLeft' }); } catch (_) {} });
    }
    // মেসেজ পৌঁছানোর জন্য সামান্য অপেক্ষা
    setTimeout(() => {
      voiceCleanup();
      voice.leaving = false;
      voiceRenderRoster();
      voiceSetStatus('অডিও ভয়েস রুম');
      const strip = vEl('voice-alert-strip');
      if (strip) strip.classList.add('hidden');
      vEl('voice-lobby-view') && vEl('voice-lobby-view').classList.remove('hidden');
      vEl('voice-active-view') && vEl('voice-active-view').classList.add('hidden');
      voiceSetLobbyBusy(false);
      setTimeout(voiceProbeRoom, 2000);
      const bd = vEl('voice-room-backdrop');
      if (bd && !bd.classList.contains('hidden')) setTimeout(voiceStartProbing, 1500);
      if (!silent) showToast('আপনি মিটিং থেকে বের হয়েছেন');
    }, voice.isHost ? 300 : 0);
  }

  // ==================== পাটওয়ারী সংসদ — JaaS (8x8 Jitsi) মোড ====================
  // Apps Script-এর Script Properties-এ JAAS_APP_ID / JAAS_KID / JAAS_PRIVATE_KEY থাকলে
  // Join চাপলেই অ্যাপের ভেতরেই Jitsi মিটিং খুলবে (নতুন ট্যাব লাগবে না)।
  // না থাকলে আগের মতো নিজস্ব ভয়েস রুম (v18) চলবে।
  const JAAS_MODE_KEY = 'patwari_jaas_mode';
  const JAAS_CLIENT_KEY = 'patwari_jaas_client';
  const JAAS_ROOM = 'PatwariSangsad';
  const jaas = {
    mode: (() => { try { const v = localStorage.getItem(JAAS_MODE_KEY); return v === '1' ? true : (v === '0' ? false : null); } catch (_) { return null; } })(),
    joined: false,
    api: null,
    pingTimer: null,
    checking: false,
    name: '',
    isHost: false,
    hostName: '',
    switching: false
  };

  function jaasSetMode(on) {
    jaas.mode = !!on;
    try { localStorage.setItem(JAAS_MODE_KEY, on ? '1' : '0'); } catch (_) {}
  }

  function jaasClientId() {
    try {
      let id = localStorage.getItem(JAAS_CLIENT_KEY);
      if (!id) {
        id = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
        localStorage.setItem(JAAS_CLIENT_KEY, id);
      }
      return id;
    } catch (_) { return 'c' + Date.now().toString(36); }
  }

  async function jaasPost(body, timeoutMs) {
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const t = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs || 15000) : null;
    try {
      const res = await fetch(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(body),
        redirect: 'follow',
        signal: ctrl ? ctrl.signal : undefined
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } finally { if (t) clearTimeout(t); }
  }

  // মিটিং চলছে কি না (Apps Script থেকে) — হেডারের LIVE চিহ্নের জন্য
  async function jaasCheckStatus() {
    if (jaas.checking) return;
    jaas.checking = true;
    try {
      const res = await fetch(`${API_URL}?meet=1&t=${Date.now()}`, { method: 'GET', cache: 'no-store' });
      const json = await res.json();
      if (json && typeof json.configured === 'boolean') {
        jaasSetMode(json.configured);
        if (json.configured && !jaas.joined && !voice.joined) {
          voiceSetRoomLive(Number(json.count || 0) > 0);
          if (Number(json.count || 0) > 0) {
            voiceSetStatus(`🟢 মিটিং চলছে (${toBnDigits(json.count)} জন) — Join Meeting চাপুন`);
          }
        }
      }
    } catch (_) {
      // নেট না থাকলে চুপচাপ থাকবে
    } finally {
      jaas.checking = false;
    }
  }

  function toBnDigits(n) {
    return String(n).replace(/[0-9]/g, (d) => '০১২৩৪৫৬৭৮৯'[d]);
  }

  function jaasLoadScript(appId) {
    return new Promise((resolve, reject) => {
      if (typeof window.JitsiMeetExternalAPI === 'function') { resolve(); return; }
      const sc = document.createElement('script');
      sc.src = `https://8x8.vc/${appId}/external_api.js`;
      sc.async = true;
      sc.onload = () => resolve();
      sc.onerror = () => { try { sc.remove(); } catch (_) {} reject(new Error('script')); };
      document.head.appendChild(sc);
      setTimeout(() => reject(new Error('timeout')), 20000);
    });
  }

  function jaasBuildStage() {
    let stage = document.getElementById('jaas-stage');
    if (stage) stage.remove();
    stage = document.createElement('div');
    stage.id = 'jaas-stage';
    stage.className = 'jaas-stage';
    stage.innerHTML = `
      <div class="jaas-topbar">
        <span class="jaas-title">🎙️ পাটওয়ারী সংসদ <span id="jaas-live-dot" class="jaas-live-dot">LIVE</span></span>
        <span class="jaas-actions">
          <button id="jaas-host-btn" type="button" class="jaas-host-btn">👑 হোস্ট হন</button>
          <button id="jaas-leave-btn" type="button" class="jaas-leave-btn">✕ বের হন</button>
        </span>
      </div>
      <div id="jaas-frame" class="jaas-frame"><div class="jaas-loading">মিটিং খুলছে...</div></div>
      <div id="jaas-mini-cover" class="jaas-mini-cover"><span>🎙️ মিটিং চলছে</span></div>`;
    document.body.appendChild(stage);
    jaas.mini = false;
    document.body.classList.add('jaas-open');
    jaasBindMiniCover(document.getElementById('jaas-mini-cover'));
    jaasPushHistory();
    const hb = document.getElementById('jaas-host-btn');
    if (hb) hb.addEventListener('click', jaasClaimHost);
    jaasRenderHostBtn();
    const lb = document.getElementById('jaas-leave-btn');
    if (lb) lb.addEventListener('click', () => {
      try { if (jaas.api) jaas.api.executeCommand('hangup'); } catch (_) {}
      setTimeout(() => jaasEnd(false), 1200);
    });
    return document.getElementById('jaas-frame');
  }

  function jaasStartPing() {
    jaasStopPing();
    const ping = () => {
      jaasPost({ action: 'meetPing', clientId: jaasClientId(), name: jaas.name, host: !!jaas.isHost }, 10000)
        .then((st) => {
          if (st && st.status === 'success' && !jaas.isHost) { jaas.hostName = st.hostName || ''; jaasRenderHostBtn(); }
        })
        .catch(() => {});
    };
    ping();
    jaas.pingTimer = setInterval(ping, 45000);
  }

  function jaasStopPing() {
    if (jaas.pingTimer) { clearInterval(jaas.pingTimer); jaas.pingTimer = null; }
  }

  function jaasEnd(silent) {
    if (jaas.switching && jaas.api) return;
    jaas.switching = false;
    jaas.isHost = false;
    jaas.hostName = '';
    const wasIn = jaas.joined || !!jaas.api;
    jaasStopPing();
    if (jaas.joined) jaasPost({ action: 'meetLeave', clientId: jaasClientId() }, 8000).catch(() => {});
    jaas.joined = false;
    try { if (jaas.api) jaas.api.dispose(); } catch (_) {}
    jaas.api = null;
    const stage = document.getElementById('jaas-stage');
    if (stage) stage.remove();
    document.body.classList.remove('jaas-open');
    jaas.mini = false;
    if (jaas.histPushed) { jaas.histPushed = false; jaas.ignorePop = true; try { history.back(); } catch (_) { jaas.ignorePop = false; } }
    voiceSetLobbyBusy(false);
    voiceSetStatus('অডিও ভয়েস রুম');
    voiceSetRoomLive(false);
    setTimeout(jaasCheckStatus, 2500);
    if (wasIn && !silent) showToast('আপনি মিটিং থেকে বের হয়েছেন');
  }

  // ---------- মিটিং ছোট করা (মেসেঞ্জার/ইমুর মতো ভাসমান ছোট স্ক্রিন) ----------
  function jaasPushHistory() {
    if (jaas.histPushed) return;
    try { history.pushState({ jaasMeet: true }, ''); jaas.histPushed = true; } catch (_) {}
  }

  function jaasMinimize(fromButton) {
    const stage = document.getElementById('jaas-stage');
    if (!stage || jaas.mini) return;
    jaas.mini = true;
    stage.classList.add('mini');
    document.body.classList.remove('jaas-open');
    // ছোট স্ক্রিনে শুধু নিজের ছবি/ভিডিও
    try {
      if (jaas.api) {
        jaas.prevTile = !!jaas.tileOn;
        if (jaas.tileOn) jaas.api.executeCommand('setTileView', false);
        if (jaas.myId) { jaas.api.executeCommand('pinParticipant', jaas.myId); jaas.api.executeCommand('setLargeVideoParticipant', jaas.myId); }
      }
    } catch (_) {}
    if (fromButton && jaas.histPushed) { jaas.histPushed = false; jaas.ignorePop = true; try { history.back(); } catch (_) { jaas.ignorePop = false; } }
  }

  function jaasExpand() {
    const stage = document.getElementById('jaas-stage');
    if (!stage || !jaas.mini) return;
    jaas.mini = false;
    stage.classList.remove('mini');
    // বড় স্ক্রিনে আবার সবার
    try {
      if (jaas.api) {
        jaas.api.executeCommand('pinParticipant', null);
        if (jaas.prevTile) jaas.api.executeCommand('setTileView', true);
      }
    } catch (_) {}
    stage.style.left = ''; stage.style.top = ''; stage.style.right = ''; stage.style.bottom = '';
    document.body.classList.add('jaas-open');
    jaasPushHistory();
  }

  function jaasBindMiniCover(cover) {
    if (!cover) return;
    let sx = 0, sy = 0, ox = 0, oy = 0, moved = false, down = false;
    const stage = () => document.getElementById('jaas-stage');
    cover.addEventListener('pointerdown', (e) => {
      const st = stage(); if (!st || !jaas.mini) return;
      down = true; moved = false; sx = e.clientX; sy = e.clientY;
      const r = st.getBoundingClientRect(); ox = r.left; oy = r.top;
      try { cover.setPointerCapture(e.pointerId); } catch (_) {}
    });
    cover.addEventListener('pointermove', (e) => {
      if (!down) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (!moved && Math.abs(dx) + Math.abs(dy) < 8) return;
      moved = true;
      const st = stage(); if (!st) return;
      const w = st.offsetWidth, h = st.offsetHeight;
      const x = Math.max(4, Math.min(window.innerWidth - w - 4, ox + dx));
      const y = Math.max(4, Math.min(window.innerHeight - h - 4, oy + dy));
      st.style.left = x + 'px'; st.style.top = y + 'px'; st.style.right = 'auto'; st.style.bottom = 'auto';
    });
    const up = () => { if (!down) return; down = false; if (!moved) jaasExpand(); };
    cover.addEventListener('pointerup', up);
    cover.addEventListener('pointercancel', () => { down = false; });
  }

  // মোবাইলের মিডল (হোম) বাটন: অ্যাপে ফিরে এলে মিটিং ছোট অবস্থায় হোম পেজে থাকবে
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && document.getElementById('jaas-stage') && !jaas.mini) jaasMinimize(false);
  });

  // মোবাইলের ব্যাক বাটন: মিটিং থেকে বের না হয়ে ছোট হয়ে যাবে
  window.addEventListener('popstate', () => {
    if (jaas.ignorePop) { jaas.ignorePop = false; return; }
    if (!document.getElementById('jaas-stage')) { jaas.histPushed = false; return; }
    jaas.histPushed = false;
    if (!jaas.mini) jaasMinimize(false);
  });

  // অ্যাপ বন্ধ/রিফ্রেশ/ব্যাকগ্রাউন্ড থেকে মুছে দিলে মিটিং থেকে ঠিকভাবে বের হবে — ডুপ্লিকেট নাম থাকবে না
  function jaasHangupNow() {
    if (!jaas.api) return;
    try { jaas.api.executeCommand('hangup'); } catch (_) {}
    try {
      const body = JSON.stringify({ action: 'meetLeave', clientId: jaasClientId() });
      if (navigator.sendBeacon) navigator.sendBeacon(API_URL, new Blob([body], { type: 'text/plain;charset=utf-8' }));
    } catch (_) {}
    try { jaas.api.dispose(); } catch (_) {}
    jaas.api = null;
    jaas.joined = false;
  }
  window.addEventListener('pagehide', jaasHangupNow);
  window.addEventListener('beforeunload', jaasHangupNow);

  // Join বাটন: JaaS চালু থাকলে Jitsi, না থাকলে আগের ভয়েস রুম
  async function voiceSmartJoin() {
    if (voice.joined) return;
    if (jaas.api) { try { jaas.api.dispose(); } catch (_) {} jaas.api = null; }
    if (jaas.mode === false) { voiceStart(false); return; }
    const name = voiceReadName();
    if (!name) return;
    voiceLobbyError('');
    voiceStopProbing();
    voiceSetLobbyBusy(true);
    voiceSetStatus('মিটিংয়ে যুক্ত হচ্ছে...');
    jaas.name = name;

    let tok;
    try {
      tok = await jaasPost({ action: 'jaasToken', name, moderator: isAdmin(), clientId: jaasClientId() }, 20000);
    } catch (_) {
      tok = null;
    }
    if (!tok || tok.configured === undefined) {
      // পুরনো Apps Script (JaaS ছাড়া) বা নেট সমস্যা
      if (jaas.mode === true) {
        voiceSetLobbyBusy(false);
        voiceSetStatus('অডিও ভয়েস রুম');
        voiceLobbyError('সার্ভারে সংযোগ হয়নি। ইন্টারনেট চেক করে আবার Join চাপুন।');
        return;
      }
      voiceSetLobbyBusy(false);
      voiceStart(false);
      return;
    }
    if (tok.configured === false) {
      jaasSetMode(false);
      voiceSetLobbyBusy(false);
      voiceStart(false);
      return;
    }
    if (tok.status === 'error' || !tok.jwt || !tok.appId) {
      voiceSetLobbyBusy(false);
      voiceSetStatus('অডিও ভয়েস রুম');
      voiceLobbyError((tok && tok.message) || 'মিটিং টোকেন তৈরি হয়নি।');
      return;
    }
    jaasSetMode(true);

    try {
      await jaasLoadScript(tok.appId);
    } catch (_) {
      voiceSetLobbyBusy(false);
      voiceSetStatus('অডিও ভয়েস রুম');
      // 8x8 (JaaS) সার্ভিস বন্ধ/লোড হচ্ছে না — বিকল্প রুমে যুক্ত করা হচ্ছে
      try { navigator.sendBeacon && navigator.sendBeacon(API_URL, new Blob([JSON.stringify({ action: 'meetLeave', clientId: jaasClientId() })], { type: 'text/plain;charset=utf-8' })); } catch (_) {}
      showToast('মূল ভিডিও মিটিং সার্ভিস এখন বন্ধ আছে। বিকল্প মিটিং রুমে যুক্ত করা হচ্ছে...');
      voiceStart(false);
      return;
    }

    jaasApplyToken(tok);
    jaasOpen(tok, name);
  }

  function jaasOpen(tok, name) {
    if (jaas.api) { jaas.switching = true; try { jaas.api.dispose(); } catch (_) {} jaas.api = null; }
    const parent = jaasBuildStage();
    const bd = vEl('voice-room-backdrop');
    if (bd) bd.classList.add('hidden');
    if (parent) parent.innerHTML = '';

    try {
      const api = new window.JitsiMeetExternalAPI('8x8.vc', {
        roomName: `${tok.appId}/${JAAS_ROOM}`,
        jwt: tok.jwt,
        parentNode: parent,
        width: '100%',
        height: '100%',
        lang: 'en',
        userInfo: { displayName: name },
        configOverwrite: {
          prejoinConfig: { enabled: false },
          prejoinPageEnabled: false,
          startWithAudioMuted: false,
          startWithVideoMuted: true,
          disableDeepLinking: true,
          enableWelcomePage: false,
          enableClosePage: false,
          requireDisplayName: false,
          disableInviteFunctions: true,
          hideConferenceSubject: false,
          subject: 'পাটওয়ারী সংসদ',
          enableNoisyMicDetection: true,
          disableTileView: false,
          tileView: { numberOfVisibleTiles: 25 }
        },
        interfaceConfigOverwrite: {
          MOBILE_APP_PROMO: false,
          SHOW_JITSI_WATERMARK: false,
          SHOW_WATERMARK_FOR_GUESTS: false
        }
      });
      jaas.api = api;
      api.addListener('tileViewChanged', (e) => { if (!jaas.mini) jaas.tileOn = !!(e && e.enabled); });
      api.addListener('videoConferenceJoined', (e) => {
        jaas.myId = (e && e.id) || null;
        // হোয়াটসঅ্যাপের মতো সবাইকে গ্রিডে দেখাবে
        if (!jaas.mini) { try { api.executeCommand('setTileView', true); jaas.tileOn = true; } catch (_) {} }
        jaas.switching = false;
        jaas.joined = true;
        jaasRenderHostBtn();
        voiceSetRoomLive(true);
        jaasStartPing();
        const photo = voiceMyPhoto();
        if (photo) { try { api.executeCommand('avatarUrl', photo); } catch (_) {} }
      });
      api.addListener('readyToClose', () => { if (!jaas.switching) jaasEnd(false); });
      api.addListener('videoConferenceLeft', () => setTimeout(() => { if (jaas.api === api && !jaas.switching) jaasEnd(false); }, 600));
    } catch (err) {
      jaasEnd(true);
      voiceLobbyError('মিটিং খোলা যায়নি। আবার চেষ্টা করুন।');
      openVoiceRoom();
    }
    }

  // ---------- হোস্ট (মডারেটর): admin অথবা যখন কেউ হোস্ট নেই তখন যে কেউ ----------
  function jaasApplyToken(tok) {
    jaas.isHost = !!(tok && tok.moderator);
    jaas.hostName = (tok && tok.hostName) || '';
    jaasRenderHostBtn();
  }

  function jaasRenderHostBtn() {
    const b = document.getElementById('jaas-host-btn');
    if (!b) return;
    if (jaas.isHost) {
      b.textContent = '👑 হোস্ট ছাড়ুন';
      b.classList.add('is-host');
    } else {
      b.textContent = '👑 হোস্ট হন';
      b.classList.remove('is-host');
    }
  }

  // হোস্ট ছেড়ে দেওয়া — তারপর অন্য যে কেউ "হোস্ট হন" চাপতে পারবেন
  async function jaasReleaseHost() {
    if (!window.confirm('আপনি কি হোস্ট ছেড়ে দিতে চান? তারপর অন্য কেউ হোস্ট হতে পারবেন।')) return;
    showToast('হোস্ট ছাড়া হচ্ছে... কয়েক সেকেন্ড অপেক্ষা করুন');
    jaas.isHost = false;
    try { await jaasPost({ action: 'meetPing', clientId: jaasClientId(), name: jaas.name, host: false }, 10000); } catch (_) {}
    let tok = null;
    try {
      tok = await jaasPost({ action: 'jaasToken', name: jaas.name, moderator: false, clientId: jaasClientId() }, 20000);
    } catch (_) { tok = null; }
    if (!tok || !tok.jwt) { jaas.isHost = true; jaasRenderHostBtn(); showToast('এখন হোস্ট ছাড়া গেল না, আবার চেষ্টা করুন'); return; }
    tok.moderator = false;
    jaasApplyToken(tok);
    jaas.hostName = '';
    jaasOpen(tok, jaas.name);
    showToast('আপনি হোস্ট ছেড়ে দিয়েছেন');
  }

  async function jaasClaimHost() {
    if (jaas.isHost) { jaasReleaseHost(); return; }
    let tok = null;
    try {
      tok = await jaasPost({ action: 'jaasToken', name: jaas.name, moderator: isAdmin(), clientId: jaasClientId(), claim: true }, 20000);
    } catch (_) { tok = null; }
    if (!tok || !tok.jwt) { showToast('এখন হোস্ট হওয়া গেল না, আবার চেষ্টা করুন'); return; }
    if (!tok.moderator) {
      jaas.hostName = tok.hostName || jaas.hostName;
      jaasRenderHostBtn();
      showToast(`এখন ${tok.hostName || 'অন্য একজন'} হোস্ট আছেন। তিনি বের হলে আপনি হোস্ট হতে পারবেন`);
      return;
    }
    showToast('আপনি হোস্ট হচ্ছেন... কয়েক সেকেন্ড অপেক্ষা করুন');
    jaasApplyToken(tok);
    jaasOpen(tok, jaas.name);
  }

  function initVoiceRoom() {
    bindEvent('voice-close-lobby-btn', 'click', closeVoiceRoomPanel);
    bindEvent('voice-people-btn', 'click', () => voiceTogglePeople());
    bindEvent('voice-people-close', 'click', () => voiceTogglePeople(false));
    bindEvent('voice-join-btn', 'click', () => voiceSmartJoin());
    bindEvent('voice-lobby-photo', 'click', () => { const i = vEl('voice-lobby-photo-input'); if (i) i.click(); });
    bindEvent('voice-lobby-photo-input', 'change', voiceOnPhotoPicked);
    bindEvent('voice-lobby-photo-remove', 'click', voiceRemoveMyPhoto);
    bindEvent('voice-perm-btn', 'click', voiceAskPermission);
    bindEvent('voice-mic-btn', 'click', voiceToggleMic);
    bindEvent('voice-speaker-btn', 'click', voiceToggleSpeaker);
    bindEvent('voice-hand-btn', 'click', voiceToggleHand);
    bindEvent('voice-cam-btn', 'click', voiceToggleCamera);
    bindEvent('voice-leave-btn', 'click', () => voiceLeave(false));
    bindEvent('host-mute-all-btn', 'click', voiceUiMuteAll);
    bindEvent('host-allow-all-btn', 'click', voiceUiAllowAll);
    bindEvent('voice-room-backdrop', 'pointerdown', () => { if (voice.joined) voiceResumeAllAudio(); });
    bindEvent('voice-alert-strip', 'click', voiceResumeAllAudio);
    // ফোন লক/অ্যাপ বদলের পর ফিরে এলে অডিও আবার চালু
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && voice.joined) voiceResumeAllAudio();
    });
    window.addEventListener('pagehide', () => { if (voice.joined) voiceLeave(true); });
    voiceStartBackgroundProbe();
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

  // Wait briefly for Chrome's beforeinstallprompt (it can arrive a little late)
  function waitForInstallPrompt(timeoutMs) {
    return new Promise((resolve) => {
      const existing = deferredPrompt || window.__deferredInstallPrompt;
      if (existing) return resolve(existing);
      const started = Date.now();
      const timer = setInterval(() => {
        const p = deferredPrompt || window.__deferredInstallPrompt;
        if (p || Date.now() - started >= timeoutMs) {
          clearInterval(timer);
          resolve(p || null);
        }
      }, 150);
    });
  }

  async function triggerNativeInstall() {
    // If inside imo or another Android in-app WebView, open directly in Google Chrome
    if (isAndroidDevice() && isInAppBrowser()) {
      openInChrome();
      return;
    }

    // Keep within the click's user-activation window (~5s)
    const promptEvent = await waitForInstallPrompt(2500);
    if (promptEvent) {
      try {
        await promptEvent.prompt();
        const choiceResult = await promptEvent.userChoice;
        if (choiceResult && choiceResult.outcome === 'accepted') {
          state.appInstalledNow = true;
          hideInstallBanner();
        }
      } catch (_) {
      } finally {
        // A prompt event can be used only once
        deferredPrompt = null;
        window.__deferredInstallPrompt = null;
      }
      return;
    }

    openInstallGuideModal();
  }

  function openInstallGuideModal() {
    let steps;
    if (isIosDevice()) {
      steps = `
        <li>নিচের <b>Share</b> আইকনে (⬆️) চাপুন</li>
        <li><b>'Add to Home Screen'</b> সিলেক্ট করুন</li>
        <li>উপরের ডান দিকে <b>Add</b> চাপুন</li>`;
    } else if (/SamsungBrowser/i.test(navigator.userAgent)) {
      steps = `
        <li>নিচের <b>☰ মেনু</b>তে চাপুন</li>
        <li><b>'Add page to' → 'Home screen'</b> সিলেক্ট করুন</li>
        <li><b>Install / Add</b> চাপুন</li>`;
    } else if (isAndroidDevice()) {
      steps = `
        <li>Chrome-এর উপরের ডান কোণে <b>⋮</b> (তিন ডট) মেনুতে চাপুন</li>
        <li><b>'অ্যাপ ইনস্টল করুন'</b> বা <b>'Install app'</b> চাপুন</li>
        <li>আবার <b>Install</b> চাপুন — অ্যাপটি হোম স্ক্রিনে চলে আসবে</li>`;
    } else {
      steps = `
        <li>অ্যাড্রেস বারের ডান দিকে <b>ইনস্টল আইকনে</b> (🖥️⬇) চাপুন</li>
        <li>অথবা <b>⋮ মেনু → 'Install পাটওয়ারী ফান্ড'</b> চাপুন</li>`;
    }
    openModal(`
      <div class="modal-header">
        <span class="modal-title">অ্যাপ ইনস্টল করুন</span>
        <button type="button" class="modal-close-btn" id="modal-close-x">✕</button>
      </div>
      <div style="padding:4px 2px 8px;line-height:1.8;">
        <p style="margin:0 0 8px;">আপনার ব্রাউজার এই মুহূর্তে সরাসরি ইনস্টল চালু করতে দিচ্ছে না। নিচের ধাপগুলো অনুসরণ করুন:</p>
        <ol style="margin:0;padding-left:20px;">${steps}</ol>
      </div>
      <button type="button" class="btn btn-primary btn-full" id="install-guide-ok">ঠিক আছে</button>
    `);
    const x = document.getElementById('modal-close-x');
    const ok = document.getElementById('install-guide-ok');
    if (x) x.addEventListener('click', closeModal);
    if (ok) ok.addEventListener('click', closeModal);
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

      // Check for SW updates periodically
      setInterval(() => {
        reg.update().catch(() => {});
      }, 60 * 1000);
    }).catch(() => {});

    let refreshing = false;
    // Only reload when an OLD worker is replaced (an update), not on the very first install.
    // Reloading on first visit was resetting Chrome's install-eligibility timer.
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController && !state.swWaitingWorker) return;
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
  // Safe binder: a missing element must never crash init (that crash was logging users out on reload)
  function bindEvent(id, evt, fn) {
    const el = document.getElementById(id);
    if (el) el.addEventListener(evt, fn);
  }

  function init() {
    // Load cached data immediately
    const cached = loadJsonStorage(STORAGE.CACHE_DATA, null);
    if (cached) {
      state.members = Array.isArray(cached.members) ? cached.members : [];
      state.donations = Array.isArray(cached.donations) ? cached.donations : [];
      state.expenses = Array.isArray(cached.expenses) ? cached.expenses : [];
      state.polls = Array.isArray(cached.polls) ? cached.polls : [];
      state.recs = Array.isArray(cached.recs) ? cached.recs : [];
    }

    // Unlock audio on user gesture
    document.addEventListener('pointerdown', unlockAudio);
    document.addEventListener('keydown', unlockAudio);

    // Login listeners
    bindEvent('login-form', 'submit', (e) => {
      e.preventDefault();
      handleLoginSubmit(document.getElementById('pin-input').value);
    });

    bindEvent('toggle-pin-visibility', 'click', () => {
      const input = document.getElementById('pin-input');
      input.type = input.type === 'password' ? 'text' : 'password';
    });

    // Header actions
    bindEvent('sangsad-meet-btn', 'click', openMeetingModal);
    bindEvent('close-meeting-btn', 'click', closeMeetingModal);
    bindEvent('refresh-btn', 'click', () => fetchData(false));
    bindEvent('logout-btn', 'click', handleLogout);

    // PWA Install Prompt Banner & In-App Chrome Redirect actions
    bindEvent('pwa-install-btn', 'click', triggerNativeInstall);
    bindEvent('open-in-chrome-btn', 'click', (e) => {
      e.currentTarget.setAttribute('href', getChromeIntentUrl());
    });
    try {
      const dmQuery = window.matchMedia('(display-mode: standalone)');
      if (dmQuery.addEventListener) dmQuery.addEventListener('change', evaluateInstallBanner);
    } catch (_) {}

    // Top Summary cards -> Breakdown Modal
    bindEvent('card-total-donation', 'click', () => openBreakdownModal(0));
    bindEvent('card-total-expense', 'click', () => openBreakdownModal(1));
    bindEvent('card-balance', 'click', () => openBreakdownModal(2));

    // bKash Copy
    bindEvent('copy-bkash-btn', 'click', copyBkashNumber);

    // See More Members
    bindEvent('see-more-members-btn', 'click', () => {
      state.showAllMembers = true;
      renderMembersList();
    });

    // Admin trigger buttons
    bindEvent('header-add-member-btn', 'click', () => openMemberModal(null));
    bindEvent('fab-add-member', 'click', () => openMemberModal(null));
    bindEvent('header-add-expense-btn', 'click', () => openExpenseModal(null));
    bindEvent('fab-add-expense', 'click', () => openExpenseModal(null));
    bindEvent('header-add-poll-btn', 'click', () => openPollModal(null));

    // Close modal when tapping backdrop
    bindEvent('modal-backdrop', 'click', (e) => {
      if (e.target.id === 'modal-backdrop') closeModal();
    });

    // PWA reload button
    bindEvent('pwa-reload-btn', 'click', () => {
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

    try { initVoiceRoom(); } catch (_) {}

    registerServiceWorker();
    evaluateInstallBanner();
    showActiveView();

    if (state.isLoggedIn) {
      requestPersistentStorage();
      requestNotificationPermissionOnce();
      fetchData(false);
      startBackgroundPolling();
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
