/* Little by Little: storage. Everything stays in this browser. Survives blocked or full storage. */
(function (root) {
  'use strict';

  var KEY = 'littlebylittle.v1';
  var STATUSES = ['done', 'tiny', 'rain', 'missed', 'rest'];
  var REASONS = ['forgot', 'tired', 'busy', 'away', 'unwell', 'unwilling', 'nothing'];

  var L = typeof module !== 'undefined' && module.exports ? require('./logic.js') : root.WP.logic;

  function empty() {
    return { version: 1, habit: null, log: {}, checkins: [], graduated: [], settings: { reminderTime: '08:00', setupSeen: false } };
  }

  /* ---------- validation: an imported or damaged file must never break the app ---------- */

  function str(v, max) { return typeof v === 'string' ? v.slice(0, max || 160) : ''; }
  function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }

  function cleanHabit(h) {
    if (!isObj(h) || !str(h.action).trim() || !L.isKey(h.startDate)) return null;
    var days = Array.isArray(h.days)
      ? h.days.filter(function (d, i, a) { return d === Math.floor(d) && d >= 0 && d <= 6 && a.indexOf(d) === i; })
      : [];
    return {
      id: str(h.id, 40).replace(/[^a-z0-9-]/gi, '') || 'habit',
      action: str(h.action),
      tiny: str(h.tiny) || str(h.action),
      cueType: h.cueType === 'time' ? 'time' : 'after',
      cue: str(h.cue),
      place: str(h.place, 80),
      obstacle: str(h.obstacle),
      plan: str(h.plan),
      why: str(h.why, 240),
      prep: str(h.prep, 80),
      days: days.length ? days : [0, 1, 2, 3, 4, 5, 6],
      startDate: h.startDate,
      lang: h.lang === 'ru' ? 'ru' : 'en'
    };
  }

  function cleanLog(log) {
    var out = {};
    if (!isObj(log)) return out;
    Object.keys(log).forEach(function (k) {
      var e = log[k];
      if (!L.isKey(k) || !isObj(e) || STATUSES.indexOf(e.status) === -1) return;
      out[k] = { status: e.status };
      if (REASONS.indexOf(e.reason) !== -1) out[k].reason = e.reason;
    });
    return out;
  }

  function cleanCheckins(list) {
    if (!Array.isArray(list)) return [];
    return list.filter(function (c) {
      return isObj(c) && L.isKey(c.date) && Array.isArray(c.answers) && c.answers.length === 4 &&
        c.answers.every(function (a) { return a === Math.floor(a) && a >= 1 && a <= 7; });
    }).map(function (c) {
      var out = { date: c.date, answers: c.answers.slice(), score: L.automaticity(c.answers) };
      if (REASONS.indexOf(c.obstacle) !== -1) out.obstacle = c.obstacle;
      return out;
    }).sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  }

  // Returns a clean state, or null if the input is not a Little by Little file at all
  function normalize(raw) {
    if (!isObj(raw) || raw.version !== 1) return null;
    var state = empty();
    state.habit = cleanHabit(raw.habit);
    state.log = state.habit ? cleanLog(raw.log) : {};
    state.checkins = state.habit ? cleanCheckins(raw.checkins) : [];
    state.graduated = (Array.isArray(raw.graduated) ? raw.graduated : []).map(function (g) {
      var habit = isObj(g) && cleanHabit(g.habit);
      if (!habit || !L.isKey(g.graduatedOn)) return null;
      return { habit: habit, log: cleanLog(g.log), checkins: cleanCheckins(g.checkins), graduatedOn: g.graduatedOn };
    }).filter(Boolean);
    var time = isObj(raw.settings) ? str(raw.settings.reminderTime, 5) : '';
    if (/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) state.settings.reminderTime = time;
    state.settings.setupSeen = isObj(raw.settings) && raw.settings.setupSeen === true;
    return state;
  }

  function parse(text) {
    try { return normalize(JSON.parse(text)); } catch (e) { return null; }
  }

  /* ---------- browser persistence ---------- */

  function load(storage) {
    try {
      var text = (storage || root.localStorage).getItem(KEY);
      if (!text) return { state: empty(), ok: true };
      var state = parse(text);
      if (state) return { state: state, ok: true };
      // keep the unreadable copy so nothing is lost by saving over it
      (storage || root.localStorage).setItem(KEY + '.damaged', text);
      return { state: empty(), ok: true, damaged: true };
    } catch (e) {
      return { state: empty(), ok: false };
    }
  }

  function save(state, storage) {
    try {
      (storage || root.localStorage).setItem(KEY, JSON.stringify(state));
      return true;
    } catch (e) {
      return false;
    }
  }

  function clear(storage) {
    try { (storage || root.localStorage).removeItem(KEY); return true; } catch (e) { return false; }
  }

  var api = { KEY: KEY, REASONS: REASONS, empty: empty, normalize: normalize, parse: parse, load: load, save: save, clear: clear };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WP.store = api;
})(typeof window !== 'undefined' ? window : this);
