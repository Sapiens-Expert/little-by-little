/* Little by Little: pure logic. No DOM, no storage. Runs in the browser and in node tests. */
(function (root) {
  'use strict';

  var DAY_MS = 86400000;
  var WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var BYDAY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
  var DAY_STARTS_AT_HOUR = 3; // a bedtime habit logged at 00:30 belongs to the day just ended
  var RAIN_DAYS_PER_WEEK = 2;
  var GRADUATION = { minDays: 28, minRatio: 0.8, minAutomaticity: 5.5 };

  /* ---------- dates: everything is a local 'YYYY-MM-DD' key ---------- */

  function pad(n) { return n < 10 ? '0' + n : String(n); }

  function dateKey(date) {
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  }

  function toUTC(key) {
    var p = key.split('-');
    return Date.UTC(+p[0], +p[1] - 1, +p[2]);
  }

  function fromUTC(ms) {
    var d = new Date(ms);
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  }

  function isKey(key) {
    return typeof key === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(key) && fromUTC(toUTC(key)) === key;
  }

  function addDays(key, n) { return fromUTC(toUTC(key) + n * DAY_MS); }
  function diffDays(a, b) { return Math.round((toUTC(b) - toUTC(a)) / DAY_MS); }
  function weekday(key) { return new Date(toUTC(key)).getUTCDay(); }

  function todayKey(now, dayStartHour) {
    var shift = (dayStartHour === undefined ? DAY_STARTS_AT_HOUR : dayStartHour) * 3600000;
    return dateKey(new Date((now || new Date()).getTime() - shift));
  }

  // Monday of the week that contains key
  function weekStart(key) { return addDays(key, -((weekday(key) + 6) % 7)); }

  /* ---------- days and status ---------- */

  function isScheduled(habit, key) {
    return key >= habit.startDate && habit.days.indexOf(weekday(key)) !== -1;
  }

  function isRep(status) { return status === 'done' || status === 'tiny'; }

  // before | rest | future | pending | done | tiny | rain | missed
  function statusOn(habit, log, key, today) {
    if (log[key]) return log[key].status;
    if (key < habit.startDate) return 'before';
    if (!isScheduled(habit, key)) return 'rest';
    if (key > today) return 'future';
    if (key === today) return 'pending';
    return 'missed';
  }

  function rainUsed(log, key) {
    var start = weekStart(key);
    var used = 0;
    for (var i = 0; i < 7; i++) {
      var k = addDays(start, i);
      if (k !== key && log[k] && log[k].status === 'rain') used++;
    }
    return used;
  }

  function rainLeft(log, key) { return Math.max(0, RAIN_DAYS_PER_WEEK - rainUsed(log, key)); }

  // What "not today" becomes: a rain day while the week has slack, otherwise a miss
  function skipStatus(log, key) { return rainLeft(log, key) > 0 ? 'rain' : 'missed'; }

  /* ---------- progress ---------- */

  function repetitions(log) {
    return Object.keys(log).reduce(function (n, k) { return n + (isRep(log[k].status) ? 1 : 0); }, 0);
  }

  // Before the chosen days change, write down every past day as it was, so editing never rewrites history
  function freezePast(habit, log, today) {
    var out = Object.assign({}, log);
    for (var k = habit.startDate; k < today; k = addDays(k, 1)) {
      if (!out[k]) out[k] = { status: statusOn(habit, log, k, today) };
    }
    return out;
  }

  // Share of planned days done in the last `windowDays`. Rain days are planned slack, so they are left out.
  function consistency(habit, log, today, windowDays) {
    var from = addDays(today, -((windowDays || 28) - 1));
    if (from < habit.startDate) from = habit.startDate;
    var done = 0, counted = 0;
    for (var k = from; k <= today; k = addDays(k, 1)) {
      var s = statusOn(habit, log, k, today);
      if (isRep(s)) done++;
      else if (s !== 'missed') continue;
      counted++;
    }
    return { done: done, counted: counted, ratio: counted ? done / counted : null };
  }

  // Times the person came back after at least one planned day that did not happen
  function comebacks(habit, log, today) {
    var gap = false, count = 0;
    for (var k = habit.startDate; k <= today; k = addDays(k, 1)) {
      var s = statusOn(habit, log, k, today);
      if (s === 'missed' || s === 'rain') gap = true;
      else if (isRep(s) && gap) { count++; gap = false; }
    }
    return count;
  }

  // Unplanned misses in a row, counting back from yesterday. Rest days are skipped, rain days end the run.
  function missesInARow(habit, log, today) {
    var n = 0;
    for (var k = addDays(today, -1); k >= habit.startDate; k = addDays(k, -1)) {
      var s = statusOn(habit, log, k, today);
      if (s === 'rest') continue;
      if (s !== 'missed') break;
      n++;
    }
    return n;
  }

  function topReason(log, today, days) {
    var from = addDays(today, -((days || 7) - 1));
    var tally = {}, best = null;
    Object.keys(log).forEach(function (k) {
      var r = log[k].reason;
      if (!r || k < from || k > today) return;
      tally[r] = (tally[r] || 0) + 1;
      if (!best || tally[r] > tally[best]) best = r;
    });
    return best;
  }

  // Path wear follows a curve that rises fast and then levels off, like automaticity does
  function pathWear(reps) { return 1 - Math.exp(-reps / 24); }

  /* ---------- weekly check-in (four automaticity items) ---------- */

  function automaticity(answers) {
    var sum = answers.reduce(function (a, b) { return a + b; }, 0);
    return Math.round((sum / answers.length) * 10) / 10;
  }

  function checkinDue(habit, checkins, today) {
    if (diffDays(habit.startDate, today) < 6) return false;
    if (!checkins.length) return true;
    return diffDays(checkins[checkins.length - 1].date, today) >= 7;
  }

  /* ---------- graduation: our rules of thumb, not a scientific cut-off ---------- */

  function graduation(habit, log, checkins, today) {
    var daysIn = Math.max(0, diffDays(habit.startDate, today) + 1);
    var ratio = consistency(habit, log, today, 28).ratio;
    var last = checkins.slice(-2);
    var high = last.length === 2 && last.every(function (c) { return c.score >= GRADUATION.minAutomaticity; });
    var result = {
      daysIn: daysIn,
      ratio: ratio,
      timeOk: daysIn >= GRADUATION.minDays,
      consistencyOk: ratio !== null && ratio >= GRADUATION.minRatio,
      automaticityOk: high
    };
    result.ready = result.timeOk && result.consistencyOk && result.automaticityOk;
    return result;
  }

  /* ---------- the coach: plain rules, no guessing ---------- */

  var TIPS = {
    forgot: {
      title: 'Move the cue into your way',
      body: 'Tie it to something that happens every day without fail, and put what you need where you will see it at that moment.',
      action: 'cue'
    },
    tired: {
      title: 'Lower the bar for this week',
      body: 'Let the small version be the whole habit for seven days. Showing up in the same moment matters more than how much you do.',
      action: 'tiny'
    },
    busy: {
      title: 'Find a calmer moment, or shrink it',
      body: 'If the cue keeps landing in your busiest stretch, move it. If it cannot move, make the small version smaller.',
      action: 'cue'
    },
    away: {
      title: 'Write a travel version',
      body: 'Decide now what you will do away from home. A plan made in advance beats one made at the airport.',
      action: 'plan'
    },
    unwell: {
      title: 'Rest is allowed',
      body: 'Use a rain day. Come back with the small version when you are ready. Nothing is reset.',
      action: null
    },
    unwilling: {
      title: 'Put something you enjoy next to it',
      body: 'Save a podcast, a playlist or a good cup for this moment only. If it still feels like a fight, you may have picked a habit you do not want.',
      action: 'habit'
    },
    nothing: {
      title: 'Keep everything the same',
      body: 'Same cue, same place, again and again. That sameness is what builds it, so resist upgrading the habit for now.',
      action: null
    }
  };

  function coachTip(reason) { return TIPS[reason] || TIPS.nothing; }

  /* ---------- wording ---------- */

  function looksLikeAvoidance(text) {
    // no \b for Russian: it does not see Cyrillic letters as part of a word
    return /^\s*(stop|quit|no more|no |don'?t|do not|never|less |avoid|give up|cut )/i.test(text || '') ||
      /^\s*(не |перестать|бросить|прекратить|отказаться|меньше |избегать|хватит )/i.test(text || '');
  }

  function lowerFirst(s) {
    if (!s) return s;
    // keep "I", names in capitals and acronyms as they are
    if (/^(I\b|[A-ZА-ЯЁ]{2,})/.test(s)) return s;
    return s.charAt(0).toLowerCase() + s.slice(1);
  }

  function upperFirst(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }

  function trimEnd(s) { return String(s || '').trim().replace(/[.!?;,]+$/, ''); }

  // A habit keeps the language it was written in, so its own words and ours always match.
  // Russian uses "moment — action", which stays grammatical whatever the person types.
  function cueClause(habit) {
    var ru = habit.lang === 'ru';
    if (habit.cueType === 'time') return (ru ? 'В ' : 'At ') + trimEnd(habit.cue);
    if (ru) return upperFirst(trimEnd(habit.cue));
    return 'After ' + lowerFirst(trimEnd(habit.cue).replace(/^after\s+/i, ''));
  }

  function sentence(habit) {
    var place = trimEnd(habit.place);
    return cueClause(habit) + (habit.lang === 'ru' ? ' — ' : ', I will ') + lowerFirst(trimEnd(habit.action)) +
      (place ? ' (' + place + ')' : '') + '.';
  }

  function ifThen(habit) {
    if (!habit.obstacle || !habit.plan) return '';
    if (habit.lang === 'ru') {
      return 'Если ' + lowerFirst(trimEnd(habit.obstacle).replace(/^если\s+/i, '')) +
        ', то ' + lowerFirst(trimEnd(habit.plan).replace(/^то\s+/i, '')) + '.';
    }
    return 'If ' + lowerFirst(trimEnd(habit.obstacle).replace(/^if\s+/i, '')) +
      ', then I will ' + lowerFirst(trimEnd(habit.plan).replace(/^(then\s+)?(i will\s+)?/i, '')) + '.';
  }

  /* ---------- the days either side of today ---------- */

  // The last planned day before today, when it alone is unaccounted for. A longer gap is
  // not a forgotten tap, so the comeback message handles it instead.
  function unloggedDay(habit, log, today) {
    var last = null;
    for (var i = 1; i <= 14; i++) {
      var k = addDays(today, -i);
      if (k < habit.startDate) break;
      if (habit.days.indexOf(weekday(k)) === -1) continue;
      if (last) return log[k] ? last : null;
      if (log[k]) return null;
      last = k;
    }
    return last;
  }

  function nextPlannedDay(habit, today) {
    for (var i = 1; i <= 7; i++) {
      var k = addDays(today, i);
      if (habit.days.indexOf(weekday(k)) !== -1) return k;
    }
    return null;
  }

  /* ---------- reminders that expire ---------- */

  var REMINDER_COUNT = 21;

  function firstScheduled(habit, from) {
    var k = from < habit.startDate ? habit.startDate : from;
    for (var i = 0; i < 14; i++, k = addDays(k, 1)) {
      if (habit.days.indexOf(weekday(k)) !== -1) return k;
    }
    return k;
  }

  function rrule(habit) {
    if (habit.days.length === 7) return 'FREQ=DAILY;COUNT=' + REMINDER_COUNT;
    var by = habit.days.slice().sort().map(function (d) { return BYDAY[d]; }).join(',');
    return 'FREQ=WEEKLY;BYDAY=' + by + ';COUNT=' + REMINDER_COUNT;
  }

  function stamp(key, time) { return key.replace(/-/g, '') + 'T' + time.replace(':', '') + '00'; }

  function plusMinutes(time, mins) {
    var p = time.split(':');
    var total = Math.min(23 * 60 + 59, +p[0] * 60 + +p[1] + mins);
    return pad(Math.floor(total / 60)) + ':' + pad(total % 60);
  }

  function icsText(s) {
    return String(s).replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
  }

  // RFC 5545 wants lines of at most 75 bytes. Russian letters take two bytes each, so count bytes.
  function bytes(c) { var n = c.codePointAt(0); return n < 0x80 ? 1 : n < 0x800 ? 2 : n < 0x10000 ? 3 : 4; }

  function fold(line) {
    var out = [''], size = 0;
    Array.from(line).forEach(function (c) {
      if (size + bytes(c) > 72) { out.push(''); size = 0; }
      out[out.length - 1] += c;
      size += bytes(c);
    });
    return out.join('\r\n ');
  }

  function smallLine(habit) { return (habit.lang === 'ru' ? 'Малая версия тоже считается: ' : 'Small version counts: ') + habit.tiny; }

  function icsFor(habit, time, today, nowISO) {
    var day = firstScheduled(habit, today);
    var created = (nowISO || new Date().toISOString()).replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    return [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//O!Sapiens//Little by Little//EN',
      'BEGIN:VEVENT',
      'UID:' + habit.id + '@littlebylittle',
      'DTSTAMP:' + created,
      'DTSTART:' + stamp(day, time),
      'DTEND:' + stamp(day, plusMinutes(time, 10)),
      'RRULE:' + rrule(habit),
      'SUMMARY:' + icsText(sentence(habit)),
      'DESCRIPTION:' + icsText(smallLine(habit)),
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      'DESCRIPTION:' + icsText(sentence(habit)),
      'TRIGGER:PT0M',
      'END:VALARM',
      'END:VEVENT',
      'END:VCALENDAR'
    ].map(fold).join('\r\n') + '\r\n';
  }

  function googleCalendarUrl(habit, time, today) {
    var day = firstScheduled(habit, today);
    var q = [
      'action=TEMPLATE',
      'text=' + encodeURIComponent(sentence(habit)),
      'details=' + encodeURIComponent(smallLine(habit)),
      'dates=' + stamp(day, time) + '/' + stamp(day, plusMinutes(time, 10)),
      'recur=' + encodeURIComponent('RRULE:' + rrule(habit))
    ];
    return 'https://calendar.google.com/calendar/render?' + q.join('&');
  }

  /* ---------- arriving from the Biological Debt Audit ---------- */

  // One starter habit for each of the audit's ten systems: its "keystone move", made small.
  var AUDIT_STARTS = {
    sleep: { area: 'Sleep', action: 'Get up straight away', tiny: 'Put both feet on the floor', cue: 'my alarm rings', prep: 'the alarm across the room, set for the same time every day' },
    nutrition: { area: 'Nutrition', action: 'Eat some protein first', tiny: 'Take one bite of protein first', cue: 'I sit down to my first meal', prep: 'something with protein ready the night before' },
    movement: { area: 'Movement', action: 'Walk for 20 minutes', tiny: 'Put on shoes and step outside', cue: 'lunch', prep: 'shoes by the door' },
    stress: { area: 'Stress Regulation', action: 'Do three rounds of a double breath in and a long breath out', tiny: 'Do one round', cue: 'I close my laptop', prep: 'a small note on the laptop' },
    social: { area: 'Social Connection', action: 'Check in with one person I care about', tiny: 'Send one kind word', cue: 'lunch', prep: 'three names on a note' },
    light: { area: 'Light Exposure', action: 'Step outside into daylight', tiny: 'Stand in the open doorway for one minute', cue: 'I get up', prep: 'shoes and a coat by the door' },
    agency: { area: 'Agency', action: 'Spend five minutes on something I chose', tiny: 'Write down the one thing I choose', cue: 'I wake up', prep: 'the phone out of reach' },
    meaning: { area: 'Meaning', action: 'Read my line on why I do this work, and keep it true', tiny: 'Read it once', cue: 'my morning coffee', prep: 'a card that starts "The reason I do what I do is"' },
    rest: { area: 'Rest', action: 'Eat one meal with no screens', tiny: 'Keep the phone face down for the first five minutes', cue: 'I sit down for dinner', prep: 'a spot for the phone away from the table' },
    curiosity: { area: 'Curiosity', action: 'Spend 15 minutes on something outside my work', tiny: 'Open it and look for one minute', cue: 'dinner', prep: 'a short list of things I want to explore' }
  };

  // "#start=sleep,stress,light": area names only, never scores. It sits after the #, so no server sees it.
  function auditAreas(hash) {
    var m = /^#start=([a-z,]+)$/.exec(hash || '');
    if (!m) return [];
    var out = [];
    m[1].split(',').forEach(function (id) {
      if (Object.prototype.hasOwnProperty.call(AUDIT_STARTS, id) && out.indexOf(id) === -1) out.push(id);
    });
    return out.slice(0, 3);
  }

  // These apps open links in a browser of their own, which keeps its own saved data.
  // Telegram's looks like an ordinary browser and only gives itself away through an object it adds to the page.
  function inAppBrowser(ua, win) {
    if (/Instagram/.test(ua || '')) return 'Instagram';
    if (/FBAN|FBAV|FB_IAB/.test(ua || '')) return 'Facebook';
    if (/LinkedInApp/i.test(ua || '')) return 'LinkedIn';
    if (win && ('TelegramWebview' in win || 'TelegramWebviewProxy' in win || 'TelegramWebviewProxyProto' in win)) return 'Telegram';
    return '';
  }

  var api = {
    inAppBrowser: inAppBrowser,
    AUDIT_STARTS: AUDIT_STARTS,
    auditAreas: auditAreas,
    WEEKDAYS: WEEKDAYS,
    RAIN_DAYS_PER_WEEK: RAIN_DAYS_PER_WEEK,
    REMINDER_COUNT: REMINDER_COUNT,
    GRADUATION: GRADUATION,
    dateKey: dateKey, isKey: isKey, addDays: addDays, diffDays: diffDays, weekday: weekday,
    todayKey: todayKey, weekStart: weekStart,
    isScheduled: isScheduled, isRep: isRep, statusOn: statusOn, freezePast: freezePast,
    rainUsed: rainUsed, rainLeft: rainLeft, skipStatus: skipStatus,
    repetitions: repetitions, consistency: consistency, comebacks: comebacks,
    missesInARow: missesInARow, topReason: topReason, pathWear: pathWear,
    automaticity: automaticity, checkinDue: checkinDue, graduation: graduation,
    coachTip: coachTip, looksLikeAvoidance: looksLikeAvoidance,
    cueClause: cueClause, sentence: sentence, ifThen: ifThen, lowerFirst: lowerFirst,
    unloggedDay: unloggedDay, nextPlannedDay: nextPlannedDay, firstScheduled: firstScheduled, icsFor: icsFor, googleCalendarUrl: googleCalendarUrl
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else {
    root.WP = root.WP || {};
    root.WP.logic = api;
  }
})(typeof window !== 'undefined' ? window : this);
