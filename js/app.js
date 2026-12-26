/* Little by Little: screens. User text only ever reaches the page through textContent. */
(function () {
  'use strict';

  var L = window.WP.logic;
  var S = window.WP.store;
  var Art = window.WP.art;

  var main = document.getElementById('main');
  var nav = document.getElementById('nav');
  var live = document.getElementById('live');

  var loaded = S.load();
  var state = loaded.state;
  var storageOk = loaded.ok;
  var installPrompt = null;
  var isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var isInstalled = navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
  var inApp = L.inAppBrowser(navigator.userAgent);
  var shownDay = L.todayKey();

  var VIEWS = ['today', 'path', 'about'];
  var ui = {
    view: VIEWS.indexOf(location.hash.slice(1)) !== -1 ? location.hash.slice(1) : 'today',
    wizard: null,      // { step, draft, editing }
    audit: L.auditAreas(location.hash), // areas brought over by a link from the audit
    checkin: null,     // { answers: [], obstacle, result }
    skipping: false,   // reason picker open for today
    editDay: null,     // a past day being corrected
    editDaySkip: false,
    confirm: null,     // 'graduate' | 'wipe'
    fresh: false,      // just logged: animate the newest footprint
    message: '',
    link: '',          // the in-app note: '', 'copied' or 'manual'
    paste: ''          // text in the restore box
  };

  var REASON_LABELS = {
    forgot: 'I forgot', tired: 'Too tired', busy: 'No time', away: 'Away',
    unwell: 'Unwell', unwilling: 'Did not feel like it', nothing: 'Nothing much'
  };
  var SKIP_REASONS = ['forgot', 'tired', 'busy', 'away', 'unwell', 'unwilling'];

  var STATUS_WORDS = {
    done: 'done', tiny: 'small version done', rain: 'rain day', missed: 'not done',
    pending: 'not logged yet', rest: 'rest day', before: 'before you started', future: 'to come'
  };

  var EXAMPLES = [
    { action: 'Walk for 10 minutes', tiny: 'Put on shoes and step outside', cue: 'lunch', prep: 'shoes by the door' },
    { action: 'Read 10 pages', tiny: 'Read one page', cue: 'I get into bed', prep: 'the book on my pillow' },
    { action: 'Stretch for 5 minutes', tiny: 'Do one stretch', cue: 'I wake up', prep: 'a mat beside the bed' },
    { action: 'Drink a glass of water', tiny: 'Take three sips', cue: 'I start the coffee machine', prep: 'a glass next to the coffee machine' },
    { action: 'Write three lines in a journal', tiny: 'Write one word', cue: 'my morning coffee', prep: 'notebook and pen on the table' },
    { action: 'Practise a language for 10 minutes', tiny: 'Learn one word', cue: 'I sit down on the train', prep: 'the lesson app on my first screen' },
    { action: 'Message someone I care about', tiny: 'Send one kind word', cue: 'dinner', prep: 'their name on a note' }
  ];
  var STARTERS = ['Only the first step', 'Two minutes of it', 'Only get everything ready'];
  var ANCHORS = ['I wake up', 'I brush my teeth', 'my morning coffee', 'lunch', 'I get home', 'dinner', 'I get into bed'];
  var OBSTACLES = [
    { chip: 'I forget', obstacle: 'I forget', plan: 'do the small version the moment I remember' },
    { chip: 'Too tired', obstacle: 'I am too tired', plan: 'do only the small version' },
    { chip: 'Busy day', obstacle: 'the day fills up', plan: 'do the small version before bed' },
    { chip: 'Away from home', obstacle: 'I am away from home', plan: 'do a version I can do anywhere' },
    { chip: 'Not in the mood', obstacle: 'I do not feel like it', plan: 'start the small version, then decide' }
  ];

  var DONE_LINES = [
    'That one counts.', 'A little clearer.', 'You showed up.', 'Same time tomorrow.',
    'One more step along.', 'Kept.', 'Take one breath and notice you did it.'
  ];

  /* ---------- small DOM helpers ---------- */

  function h(tag, attrs) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k === 'value') el.value = v;
      else if (k === 'checked') el.checked = true;
      else el.setAttribute(k, v === true ? '' : v);
    });
    (function add(list) {
      list.forEach(function (c) {
        if (c === null || c === undefined || c === false) return;
        if (Array.isArray(c)) add(c);
        else el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
      });
    })(Array.prototype.slice.call(arguments, 2));
    return el;
  }

  function button(text, onclick, cls, attrs) {
    var a = attrs || {};
    a.type = a.type || 'button';
    a.class = 'btn ' + (cls || '');
    a.onclick = onclick;
    return h('button', a, text);
  }

  function chips(items, selected, onpick, label) {
    return h('div', { class: 'chips', role: 'group', 'aria-label': label },
      items.map(function (it) {
        var key = it.key !== undefined ? it.key : it;
        var text = it.text !== undefined ? it.text : it;
        return h('button', {
          type: 'button', class: 'chip', 'data-key': 'chip-' + key,
          'aria-pressed': selected === key ? 'true' : 'false',
          onclick: function () { onpick(key); }
        }, text);
      }));
  }

  function scene(extra) {
    var t = L.todayKey();
    var habit = state.habit;
    var reps = habit ? L.repetitions(state.log) : 0;
    var box = h('div', { class: 'scene-box' });
    box.innerHTML = Art.scene(Object.assign({
      reps: reps,
      wear: L.pathWear(reps),
      misses: habit ? L.missesInARow(habit, state.log, t) : 0,
      fresh: ui.fresh,
      graduated: state.graduated.length
    }, extra || {}));
    return box;
  }

  function niceDate(key, opts) {
    var p = key.split('-');
    return new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString('en-GB', opts || { weekday: 'long', day: 'numeric', month: 'long' });
  }

  function announce(text) {
    live.textContent = '';
    setTimeout(function () { live.textContent = text; }, 30);
  }

  function persist() {
    storageOk = S.save(state);
    if (!storageOk) announce('Your browser would not save that. Copy a backup from the About tab.');
  }

  /* ---------- rendering ---------- */

  function render(opts) {
    // keep the keyboard where it was when a screen redraws itself
    var activeKey = document.activeElement && document.activeElement.getAttribute && document.activeElement.getAttribute('data-key');

    var view;
    if (ui.wizard) view = wizardView();
    else if (ui.checkin) view = checkinView();
    else if (ui.audit.length) view = auditView();
    else if (ui.view === 'about') view = aboutView();
    else if (!state.habit) view = welcomeView();
    else if (ui.view === 'path') view = pathView();
    else view = todayView();

    var warn = !storageOk && h('p', { class: 'note warn' },
      'This browser is not saving data (private mode or blocked storage). What you log will be gone when you close the page.');
    main.replaceChildren.apply(main, [warn].concat(view).flat(Infinity).filter(Boolean));

    var showNav = !ui.wizard && !ui.checkin;
    nav.hidden = !showNav;
    Array.prototype.forEach.call(nav.querySelectorAll('a'), function (a) {
      if (a.getAttribute('href') === '#' + ui.view) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });

    if (opts && opts.focus) {
      window.scrollTo(0, 0);
      var head = main.querySelector('[data-focus]') || main.querySelector('h1, h2');
      if (head) { head.setAttribute('tabindex', '-1'); head.focus({ preventScroll: true }); }
    } else if (activeKey) {
      var again = main.querySelector('[data-key="' + activeKey.replace(/"/g, '') + '"]');
      if (again) again.focus({ preventScroll: true });
    }
    ui.fresh = false;
  }

  function go(view) {
    ui.view = view;
    ui.wizard = ui.checkin = ui.confirm = ui.editDay = null;
    ui.audit = [];
    ui.skipping = false;
    ui.message = '';
    if (location.hash !== '#' + view) history.replaceState(null, '', '#' + view);
    render({ focus: true });
  }

  /* ---------- inside Instagram or Facebook ---------- */

  function inAppNote() {
    if (!inApp) return null;
    return h('div', { class: 'note' },
      h('p', {}, h('strong', {}, 'Open this in your browser first. '),
        'You are inside ' + inApp + '\'s own browser, so a habit saved here will not show up in Safari or Chrome. ' +
        'Tap the three dots and choose to open in your browser, or copy the link and paste it there.'),
      button(ui.link === 'copied' ? 'Link copied' : 'Copy link', copyLink, 'ghost', { 'data-key': 'copy-link' }),
      ui.link === 'manual' && h('input', { type: 'text', readonly: true, value: location.href, 'aria-label': 'Link to this page',
        onfocus: function (e) { e.target.select(); } }));
  }

  function copyLink() {
    function manual() { ui.link = 'manual'; render(); announce('Select the link and copy it.'); }
    if (!navigator.clipboard) return manual();
    navigator.clipboard.writeText(location.href).then(function () { ui.link = 'copied'; render(); announce('Link copied.'); }, manual);
  }

  /* ---------- welcome ---------- */

  function welcomeView() {
    var next = state.graduated.length;
    return [
      scene(),
      h('h1', {}, next ? 'One habit is second nature. Ready for the next?' : 'One habit, little by little, until it is second nature.'),
      h('p', { class: 'lead' },
        'Pick one thing. Make it small. Tie it to your day. Each time you do it the path gets clearer, until you no longer need this app.'),
      inAppNote(),
      !inApp && isIOS && !isInstalled && h('p', { class: 'note' },
        h('strong', {}, 'On iPhone or iPad? '),
        'First tap Share, then Add to Home Screen, and set up your habit from the new icon. It keeps its own memory.'),
      button(next ? 'Choose my next habit' : 'Choose my habit', function () { startWizard(); }, 'primary wide'),
      h('p', { class: 'quiet center small' }, 'No account. What you write stays in this browser.'),
      h('p', { class: 'center small' }, h('a', { href: '#about' }, 'How it works'),
        !next && [' \u00b7 ', h('a', { href: '#about', onclick: function (e) { e.preventDefault(); openRestore(); } }, 'I have a backup')])
    ];
  }

  // "I have a backup" should land on the box to paste it into, not at the top of the page
  function openRestore() {
    go('about');
    var box = document.getElementById('f-restore');
    if (box) { box.scrollIntoView({ block: 'center' }); box.focus({ preventScroll: true }); }
  }

  /* ---------- arriving from the audit ---------- */

  // the chosen habit opens in the setup form with every known field filled in
  function startFromAudit(id) {
    var p = L.AUDIT_STARTS[id];
    history.replaceState(null, '', '#start=' + id);
    startWizard({ action: p.action, tiny: p.tiny, cueType: 'after', cue: p.cue, prep: p.prep });
    ui.wizard.area = p.area;
    render({ focus: true });
  }

  // one area in the link means the habit was already chosen on the results screen
  function openFromAudit(areas) {
    ui.audit = areas;
    if (areas.length === 1 && !state.habit) startFromAudit(areas[0]);
    else render({ focus: true });
  }

  function auditView() {
    var picks = ui.audit.map(function (id) { return L.AUDIT_STARTS[id]; });
    var names = picks.map(function (p) { return p.area; });
    var named = names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0];

    if (state.habit) {
      return [
        h('h1', {}, 'Your habit comes first'),
        h('p', { class: 'lead' }, 'Your audit pointed to ' + named + '. Keep that for later: one habit at a time, until this one runs by itself.'),
        h('div', { class: 'card habit-card' }, h('p', { class: 'sentence' }, L.sentence(state.habit))),
        button('Keep going with my habit', function () { go('today'); }, 'primary wide')
      ];
    }

    return [
      h('h1', {}, 'Start with one'),
      h('p', { class: 'lead' }, 'Your audit pointed to ' + named + '. ' + (picks.length > 1 ? 'Pick one habit to begin with.' : 'Here is a small way to start.') + ' You can change every word next.'),
      picks.map(function (p, i) {
        var id = ui.audit[i];
        var preset = { action: p.action, tiny: p.tiny, cueType: 'after', cue: p.cue, prep: p.prep };
        return h('div', { class: 'card habit-card' },
          h('p', { class: 'quiet small' }, p.area + (i === 0 ? ', your keystone move' : '')),
          h('p', { class: 'sentence' }, L.sentence(preset)),
          h('p', {}, h('strong', {}, 'On a hard day: '), p.tiny),
          button('Start with this one', function () { startFromAudit(id); }, i === 0 ? 'primary wide' : 'ghost wide'));
      }),
      h('p', { class: 'center small' },
        h('a', { href: '#today', onclick: function (e) { e.preventDefault(); startWizard(); } }, 'Choose a different habit')),
      h('p', { class: 'quiet center small' }, 'Only the area names came with this link, not your answers or scores. What you write stays in this browser.'),
      inAppNote(),
      !inApp && isIOS && !isInstalled && h('p', { class: 'note' },
        h('strong', {}, 'On iPhone or iPad? '), 'Safari and a Home Screen icon keep separate memories. Pick one and stay with it.')
    ];
  }

  /* ---------- setup wizard ---------- */

  var STEPS = ['action', 'tiny', 'cue', 'plan', 'details', 'review'];

  function blankDraft() {
    return {
      action: '', tiny: '', cueType: 'after', cue: '', place: '', prep: '', obstacle: '', plan: '', why: '',
      days: [0, 1, 2, 3, 4, 5, 6], startDate: L.todayKey()
    };
  }

  function startWizard(preset, editing) {
    ui.wizard = { step: 0, draft: Object.assign(blankDraft(), preset || {}), editing: !!editing };
    render({ focus: true });
  }

  function stepValid(step, d) {
    if (step === 'action') return !!d.action.trim();
    if (step === 'tiny') return !!d.tiny.trim();
    if (step === 'cue') return !!d.cue.trim();
    if (step === 'plan') return !d.obstacle.trim() === !d.plan.trim(); // both or neither
    if (step === 'details') return d.days.length > 0 && L.isKey(d.startDate);
    return true;
  }

  function wizardView() {
    var w = ui.wizard, d = w.draft, step = STEPS[w.step], nextBtn;

    function sync() { if (nextBtn) nextBtn.disabled = !stepValid(step, d); }

    function field(key, label, attrs, onchange) {
      var input = h('input', Object.assign({
        type: 'text', id: 'f-' + key, 'data-key': 'f-' + key, value: d[key], maxlength: 100, autocomplete: 'off',
        oninput: function (e) { d[key] = e.target.value; sync(); if (onchange) onchange(); }
      }, attrs || {}));
      return h('div', { class: 'field' }, h('label', { for: 'f-' + key }, label), input);
    }

    var body = [];

    if (step === 'action') {
      var reframe = h('p', { class: 'note', hidden: !L.looksLikeAvoidance(d.action) },
        'In a study of New Year\'s resolutions, people with goals about doing something reported success more often than people with goals about avoiding something. What will you do at that moment instead? Keep your wording if it is right for you.');
      body.push(
        h('h2', {}, 'What do you want to do?'),
        h('p', { class: 'quiet' }, 'One thing. You can add the next one when this one runs by itself.'),
        w.area && h('p', { class: 'note' }, 'Filled in from your audit (' + w.area + '). Change any word, or just tap Next.'),
        w.area && inAppNote(),
        w.area && !inApp && isIOS && !isInstalled && h('p', { class: 'note' },
          h('strong', {}, 'On iPhone or iPad? '), 'Safari and a Home Screen icon keep separate memories. Pick one and stay with it.'),
        field('action', 'My habit', { placeholder: 'Walk for 10 minutes' }, function () {
          reframe.hidden = !L.looksLikeAvoidance(d.action);
        }),
        reframe,
        h('p', { class: 'quiet small' }, 'Or start from one of these:'),
        chips(EXAMPLES.map(function (e) { return e.action; }), d.action, function (action) {
          var ex = EXAMPLES.filter(function (e) { return e.action === action; })[0];
          d.action = ex.action; d.tiny = ex.tiny; d.prep = ex.prep;
          // keep a moment the person chose; swap one that only came from another example
          if (!d.cue || EXAMPLES.some(function (e) { return e.cue === d.cue; })) d.cue = ex.cue;
          render();
        }, 'Example habits')
      );
    }

    if (step === 'tiny') {
      body.push(
        h('h2', {}, 'Now make it small enough for your worst day'),
        h('p', { class: 'quiet' }, 'This version counts just as much. If a tired, busy you could still do it, it is small enough.'),
        field('tiny', 'The small version', { placeholder: 'Put on shoes and step outside' }),
        chips(STARTERS, d.tiny, function (t) { d.tiny = t; render(); }, 'Ready-made small versions'),
        h('p', { class: 'quiet small' }, 'Your full habit stays: ' + d.action)
      );
    }

    if (step === 'cue') {
      var typeButtons = chips(
        [{ key: 'after', text: 'After something I already do' }, { key: 'time', text: 'At a set time' }],
        d.cueType,
        function (key) {
          if (d.cueType === key) return;
          d.cueType = key;
          d.cue = key === 'time' ? '08:00' : '';
          render();
        }, 'Kind of cue');
      typeButtons.className = 'segmented';
      body.push(
        h('h2', {}, 'When will it happen?'),
        h('p', { class: 'quiet' }, 'A routine you already have and a clock time both work. What matters is that it is the same moment each time.'),
        typeButtons,
        d.cueType === 'after'
          ? [field('cue', 'After', { placeholder: 'I brush my teeth' }),
             chips(ANCHORS, d.cue, function (a) { d.cue = a; render(); }, 'Common routines')]
          : field('cue', 'At', { type: 'time' }),
        field('place', 'Where (optional)', { placeholder: 'at the kitchen table', maxlength: 80 }),
        field('prep', 'What can you set out ahead? (optional)', { placeholder: 'shoes by the door', maxlength: 80 })
      );
    }

    if (step === 'plan') {
      body.push(
        h('h2', {}, 'What will probably get in the way?'),
        h('p', { class: 'quiet' }, 'Decide now, while it is calm. An if-then plan tends to work better than good intentions alone.'),
        chips(OBSTACLES.map(function (o) { return o.chip; }),
          (OBSTACLES.filter(function (o) { return o.obstacle === d.obstacle; })[0] || {}).chip,
          function (chip) {
            var o = OBSTACLES.filter(function (x) { return x.chip === chip; })[0];
            d.obstacle = o.obstacle; d.plan = o.plan;
            render();
          }, 'Common obstacles'),
        field('obstacle', 'If', { placeholder: 'it is raining' }),
        field('plan', 'then I will', { placeholder: 'walk the stairs instead' })
      );
    }

    if (step === 'details') {
      var order = [1, 2, 3, 4, 5, 6, 0];
      var dayButtons = h('div', { class: 'days', role: 'group', 'aria-label': 'Days of the week' },
        order.map(function (n) {
          var on = d.days.indexOf(n) !== -1;
          return h('button', {
            type: 'button', class: 'day-toggle', 'data-key': 'day-' + n,
            'aria-pressed': on ? 'true' : 'false', 'aria-label': L.WEEKDAYS[n],
            onclick: function () {
              d.days = on ? d.days.filter(function (x) { return x !== n; }) : d.days.concat(n).sort();
              render();
            }
          }, L.WEEKDAYS[n].slice(0, 2));
        }));
      body.push(
        h('h2', {}, 'Why does this matter to you?'),
        h('div', { class: 'field' },
          h('label', { for: 'f-why' }, 'In your own words (optional)'),
          h('textarea', {
            id: 'f-why', 'data-key': 'f-why', rows: 2, maxlength: 240,
            oninput: function (e) { d.why = e.target.value; }
          }, d.why)),
        h('h3', {}, 'Which days?'),
        h('p', { class: 'quiet small' }, 'Every day gives your cue the most chances to stick.'),
        dayButtons
      );
      if (!w.editing) {
        var today = L.todayKey();
        var starts = [{ key: today, text: 'Today' }, { key: L.addDays(today, 1), text: 'Tomorrow' }];
        var month = today.slice(5, 7), dayOfMonth = +today.slice(8);
        if (month === '12' && dayOfMonth >= 15 && dayOfMonth < 31) {
          starts.push({ key: (+today.slice(0, 4) + 1) + '-01-01', text: '1 January' });
        }
        body.push(h('h3', {}, 'When do you start?'),
          chips(starts, d.startDate, function (k) { d.startDate = k; render(); }, 'Start date'),
          h('p', { class: 'quiet small' }, 'Today is usually best. A date that means something is fine too.'));
      }
    }

    if (step === 'review') {
      body.push(
        h('h2', {}, 'Your path'),
        h('div', { class: 'card habit-card' },
          h('p', { class: 'sentence' }, L.sentence(d)),
          h('p', {}, h('strong', {}, 'On a hard day: '), d.tiny),
          L.ifThen(d) && h('p', {}, L.ifThen(d)),
          d.why && h('p', { class: 'why' }, d.why)),
        h('div', { class: 'note' },
          h('p', {}, h('strong', {}, 'Rehearse it once. '), 'Picture the moment: ' + L.lowerFirst(L.cueClause(d)) + '. See yourself starting. A few seconds is enough.'),
          h('p', {}, d.prep.trim() ? 'Then set it out: ' + d.prep.trim() + '.' : 'Then put what you need where you will see it at that moment.')),
        h('p', { class: 'quiet small' }, 'Two rain days a week are built in. A day off erases nothing.')
      );
    }

    var isLast = step === 'review';
    nextBtn = button(isLast ? (w.editing ? 'Save changes' : 'Start my path') : 'Next', null, 'primary', { type: 'submit' });
    nextBtn.disabled = !stepValid(step, d);

    return [h('form', {
      class: 'wizard', novalidate: true,
      onsubmit: function (e) {
        e.preventDefault();
        if (!stepValid(step, d)) return;
        if (isLast) return finishWizard();
        w.step++;
        render({ focus: true });
      }
    },
      h('div', { class: 'wizard-top' },
        h('span', { class: 'quiet small' }, isLast ? 'Ready' : 'Step ' + (w.step + 1) + ' of ' + (STEPS.length - 1)),
        button('Cancel', function () { ui.wizard = null; render({ focus: true }); }, 'link')),
      h('progress', { max: STEPS.length - 1, value: w.step, 'aria-label': 'Setup progress' }),
      body,
      h('div', { class: 'row end' },
        w.step > 0 && button('Back', function () { w.step--; render({ focus: true }); }, 'ghost'),
        nextBtn)
    )];
  }

  function finishWizard() {
    var w = ui.wizard, d = w.draft;
    ['action', 'tiny', 'cue', 'place', 'prep', 'obstacle', 'plan', 'why'].forEach(function (k) { d[k] = d[k].trim(); });
    d.id = d.id || 'h' + Date.now().toString(36);
    var wasEditing = w.editing;
    var back = ui.view;
    if (wasEditing && d.days.join() !== state.habit.days.join()) {
      state.log = L.freezePast(state.habit, state.log, L.todayKey());
    }
    state.habit = d;
    if (!wasEditing) {
      state.log = {};
      state.checkins = [];
      state.settings.setupSeen = false;
      if (d.cueType === 'time') state.settings.reminderTime = d.cue;
      // ask the browser not to throw this data away when space runs low
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
    }
    persist();
    go(wasEditing ? back : 'today');
    announce(wasEditing ? 'Changes saved.' : 'Your path has started.');
  }

  /* ---------- logging ---------- */

  function log(key, status, reason) {
    if (status === null) delete state.log[key];
    else {
      state.log[key] = { status: status };
      if (reason) state.log[key].reason = reason;
    }
    persist();
  }

  function markToday(status, reason) {
    var t = L.todayKey();
    var cameBack = L.missesInARow(state.habit, state.log, t) > 0;
    log(t, status, reason);
    ui.skipping = false;
    if (L.isRep(status)) {
      var n = L.repetitions(state.log);
      ui.fresh = true;
      ui.message = n === 1 ? 'The first step. The path starts here.'
        : cameBack ? 'You came back. That is the part that builds it.'
        : n % 10 === 0 ? n + ' times now. Look how the path has changed.'
        : DONE_LINES[n % DONE_LINES.length];
      if (navigator.vibrate) navigator.vibrate(30);
    }
    render();
    var card = main.querySelector('.status');
    if (card) { card.setAttribute('tabindex', '-1'); card.focus({ preventScroll: true }); }
    announce(status === null ? 'Undone.'
      : L.isRep(status) ? 'Logged. ' + ui.message
      : status === 'rain' ? 'Logged as a rain day.' : 'Logged.');
  }

  function reasonPicker(onpick, oncancel) {
    return h('div', { class: 'picker' },
      h('p', {}, 'What got in the way? It helps the app suggest a better fix.'),
      h('div', { class: 'chips' }, SKIP_REASONS.map(function (r) {
        return h('button', { type: 'button', class: 'chip', 'data-key': 'r-' + r, onclick: function () { onpick(r); } }, REASON_LABELS[r]);
      })),
      button('Cancel', oncancel, 'link'));
  }

  /* ---------- today ---------- */

  function habitCard() {
    var habit = state.habit;
    return h('section', { class: 'card habit-card' },
      h('h1', { class: 'sentence' }, L.sentence(habit)),
      h('dl', { class: 'details' },
        h('dt', {}, 'Hard day'), h('dd', {}, habit.tiny),
        L.ifThen(habit) && [h('dt', {}, 'If-then'), h('dd', {}, L.ifThen(habit))],
        habit.prep && [h('dt', {}, 'Set out'), h('dd', {}, habit.prep)],
        habit.why && [h('dt', {}, 'Why'), h('dd', {}, habit.why)]));
  }

  // Opens one step of the setup again, with the current habit filled in
  function redesign(step) {
    startWizard(Object.assign({}, state.habit, { days: state.habit.days.slice() }), true);
    ui.wizard.step = step;
    render({ focus: true });
  }

  // Logging the day after is easy to miss, so ask once instead of counting it against anyone
  function askAbout(key, today) {
    var name = key === L.addDays(today, -1) ? 'Yesterday' : niceDate(key, { weekday: 'long' });
    function answer(status) {
      log(key, status);
      render();
      announce(name + ' logged.');
    }
    return h('section', { class: 'card highlight' },
      h('p', { class: 'status-title' }, name + ' is not logged. Did you do it?'),
      h('div', { class: 'row wrap' },
        button('Yes', function () { answer('done'); }, 'ghost', { 'data-key': 'back-yes' }),
        button('Small version', function () { answer('tiny'); }, 'ghost'),
        button('No', function () { answer(L.skipStatus(state.log, key)); }, 'ghost')));
  }

  function nextTime(today) {
    var habit = state.habit;
    var next = L.nextPlannedDay(habit, today);
    if (!next) return '';
    var when = next === L.addDays(today, 1) ? 'tomorrow' : niceDate(next, { weekday: 'long' });
    return 'Next time: ' + when + ', ' + L.lowerFirst(L.cueClause(habit)) + '.';
  }

  // Shown once after starting: the two things that keep people from drifting off in week one
  function gettingStarted() {
    var reminders = reminderSection();
    reminders.className = 'plain';
    reminders.querySelector('h2').textContent = 'A reminder, for a while';
    // only shown if the browser refuses to copy, so the text can be copied by hand
    var box = h('textarea', { class: 'sr', readonly: true, rows: 3, 'aria-label': 'Backup text' });
    return h('section', { class: 'card' },
      h('h2', {}, isInstalled ? 'One thing that helps' : 'Two things that help'),
      reminders,
      !isInstalled && h('div', { class: 'step' },
        h('h3', {}, 'One tap away'),
        isIOS
          ? h('ol', { class: 'quiet' },
              h('li', {}, 'Copy the backup (the icon keeps its own memory).'),
              h('li', {}, 'Tap Share, then Add to Home Screen.'),
              h('li', {}, 'Open the icon and choose I have a backup.'))
          : h('p', { class: 'quiet' }, 'Add this page to your Home Screen, or install it from your browser menu.'),
        isIOS && box,
        h('div', { class: 'row stack' },
          isIOS && button(ui.message === 'Backup copied.' ? 'Copied' : 'Copy the backup', function () { copyBackup(box); }, 'ghost'),
          installPrompt && button('Install app', function () { installPrompt.prompt(); installPrompt = null; render(); }, 'ghost'))),
      h('p', { class: 'done-link' },
        button('Done, hide this', function () { state.settings.setupSeen = true; persist(); render(); }, 'link', { 'data-key': 'setup-done' })));
  }

  function statusBlock(today) {
    var habit = state.habit;
    var status = L.statusOn(habit, state.log, today, today);

    if (ui.skipping) {
      return h('section', { class: 'status card' }, reasonPicker(
        function (r) { markToday(L.skipStatus(state.log, today), r); },
        function () { ui.skipping = false; render(); }));
    }

    if (status === 'pending') {
      // while a past day is still unanswered, do not call it a miss
      var misses = L.unloggedDay(habit, state.log, today) ? 0 : L.missesInARow(habit, state.log, today);
      return h('section', { class: 'status', 'aria-label': 'Today' },
        misses === 1 && h('p', { class: 'note' }, 'The last one did not happen. One gap makes little difference and nothing resets. Today is the one that counts.'),
        misses > 1 && h('div', { class: 'note' },
          h('p', {}, 'A few got away from you. That usually means the moment or the size needs changing, not you.'),
          h('div', { class: 'row wrap' },
            button('Change the moment', function () { redesign(2); }, 'ghost'),
            button('Make it smaller', function () { redesign(1); }, 'ghost'))),
        button('I did it', function () { markToday('done'); }, 'primary wide big', { 'data-key': 'done' }),
        h('div', { class: 'row' },
          button('Small version', function () { markToday('tiny'); }, 'ghost grow', { 'data-key': 'tiny' }),
          button('Not today', function () { ui.skipping = true; render(); }, 'ghost', { 'data-key': 'skip' })));
    }

    if (status === 'rest') {
      return h('section', { class: 'status card' },
        h('p', { class: 'status-title' }, 'Rest day'),
        h('p', { class: 'quiet' }, 'Nothing is due today.'),
        button('I did it anyway', function () { markToday('done'); }, 'ghost', { 'data-key': 'done' }));
    }

    var left = L.rainLeft(state.log, today);
    var rainAfter = L.RAIN_DAYS_PER_WEEK - L.rainUsed(state.log, today) - (status === 'rain' ? 1 : 0);
    var text = {
      done: ['Done for today', ui.message || 'You showed up.'],
      tiny: ['Small version done', ui.message || 'It counts. Showing up is the point.'],
      rain: ['Rain day', Math.max(0, rainAfter) + ' left this week. Your path stays.'],
      missed: ['Not today', left > 0 ? 'Logged. Nothing resets.' : 'Logged. Both rain days are used this week. One gap still undoes very little.']
    }[status];

    return h('section', { class: 'status card ' + status },
      h('p', { class: 'status-title' }, text[0]),
      h('p', { class: 'quiet' }, text[1]),
      h('p', { class: 'small' }, nextTime(today)),
      button('Undo', function () { ui.message = ''; markToday(null); }, 'link', { 'data-key': 'undo' }));
  }

  function mark(status) {
    var glyph = { done: '\u2713', tiny: '\u2713', rain: '\u223C', missed: '\u2013' }[status] || '';
    return h('span', { class: 'mark ' + status, 'aria-hidden': 'true' }, glyph);
  }

  function dayEditor(key) {
    var current = state.log[key] && state.log[key].status;
    function set(status, reason) {
      log(key, status, reason);
      ui.editDay = null; ui.editDaySkip = false;
      render();
      announce(niceDate(key) + ' updated.');
    }
    return h('div', { class: 'card editor' },
      h('p', {}, h('strong', {}, niceDate(key))),
      ui.editDaySkip
        ? reasonPicker(function (r) { set(L.skipStatus(state.log, key), r); }, function () { ui.editDaySkip = false; render(); })
        : h('div', { class: 'row wrap' },
          button('Did it', function () { set('done'); }, 'ghost', { 'data-key': 'ed-done' }),
          button('Small version', function () { set('tiny'); }, 'ghost'),
          button('Did not happen', function () { ui.editDaySkip = true; render(); }, 'ghost'),
          current && button('Clear', function () { set(null); }, 'link'),
          button('Close', function () { ui.editDay = null; render(); }, 'link')));
  }

  function openDay(key) {
    ui.editDay = ui.editDay === key ? null : key;
    ui.editDaySkip = false;
    render();
  }

  function dayCell(key, today, withName) {
    var habit = state.habit;
    var status = L.statusOn(habit, state.log, key, today);
    var editable = key >= habit.startDate && key < today;
    var label = niceDate(key) + ': ' + STATUS_WORDS[status] + (editable ? '. Press to change.' : '');
    var inner = [
      withName && h('span', { class: 'cell-name', 'aria-hidden': 'true' }, L.WEEKDAYS[L.weekday(key)].slice(0, 2)),
      !withName && h('span', { class: 'cell-date', 'aria-hidden': 'true' },
        key.slice(8) === '01' ? niceDate(key, { month: 'short' }) : +key.slice(8)),
      mark(status)
    ];
    var cls = 'cell ' + status + (key === today ? ' today' : '') + (ui.editDay === key ? ' open' : '');
    if (!editable) return h('span', { class: cls, role: 'img', 'aria-label': label }, inner);
    return h('button', { type: 'button', class: cls, 'data-key': 'cell-' + key, 'aria-label': label, onclick: function () { openDay(key); } }, inner);
  }

  function weekStrip(today) {
    var cells = [];
    for (var i = 6; i >= 0; i--) cells.push(dayCell(L.addDays(today, -i), today, true));
    return h('section', {},
      h('h2', { class: 'small-head' }, 'Last seven days'),
      h('div', { class: 'week' }, cells),
      ui.editDay && ui.view === 'today' && dayEditor(ui.editDay));
  }

  function todayView() {
    var habit = state.habit;
    var today = L.todayKey();

    if (habit.startDate > today) {
      return [
        habitCard(),
        scene(),
        h('section', { class: 'card' },
          h('p', { class: 'status-title' }, 'Your path starts ' + niceDate(habit.startDate)),
          h('p', { class: 'quiet' }, 'Until then, set out what you need so it is waiting for you.'),
          button('Start today instead', function () {
            habit.startDate = today; persist(); render({ focus: true });
          }, 'ghost'))
      ];
    }

    var grad = L.graduation(habit, state.log, state.checkins, today);
    return [
      h('p', { class: 'date' }, niceDate(today),
        grad.daysIn <= 7 && h('span', { class: 'week-one' }, 'Day ' + grad.daysIn + ' of week one. Just show up at your moment.')),
      habitCard(),
      L.unloggedDay(habit, state.log, today) && askAbout(L.unloggedDay(habit, state.log, today), today),
      statusBlock(today),
      scene(),
      !state.settings.setupSeen && gettingStarted(),
      grad.ready && h('section', { class: 'card highlight' },
        h('p', { class: 'status-title' }, 'This looks like second nature now'),
        h('p', {}, 'You are consistent and it feels automatic. You may not need to track it any more.'),
        button('See what is next', function () { ui.view = 'path'; ui.confirm = 'graduate'; history.replaceState(null, '', '#path'); render({ focus: true }); }, 'ghost')),
      L.checkinDue(habit, state.checkins, today) && h('section', { class: 'card highlight' },
        h('p', { class: 'status-title' }, 'Weekly check-in'),
        h('p', {}, 'Four quick questions show whether this is starting to run by itself.'),
        button('Start check-in', startCheckin, 'ghost', { 'data-key': 'checkin' })),
      weekStrip(today)
    ];
  }

  /* ---------- weekly check-in ---------- */

  var ITEMS = [
    'I do automatically.',
    'I do without having to consciously remember.',
    'I do without thinking.',
    'I start doing before I realise I am doing it.'
  ];

  function startCheckin() {
    ui.checkin = { answers: [], obstacle: L.topReason(state.log, L.todayKey(), 7) || null, result: null };
    render({ focus: true });
  }

  function checkinView() {
    var c = ui.checkin;
    if (c.result) return checkinResult(c.result);

    var save = button('Save check-in', null, 'primary', { type: 'submit' });
    function ready() { return c.answers.filter(Boolean).length === 4; }
    save.disabled = !ready();

    var questions = ITEMS.map(function (item, i) {
      return h('fieldset', { class: 'scale' },
        h('legend', {}, '"' + state.habit.action + '" is something ' + item),
        h('div', { class: 'scale-row' }, [1, 2, 3, 4, 5, 6, 7].map(function (n) {
          return h('label', {},
            h('input', {
              type: 'radio', name: 'q' + i, value: n, checked: c.answers[i] === n,
              'aria-label': n + (n === 1 ? ', strongly disagree' : n === 7 ? ', strongly agree' : n === 4 ? ', neither' : ''),
              onchange: function () { c.answers[i] = n; save.disabled = !ready(); }
            }),
            h('span', { 'aria-hidden': 'true' }, n));
        })),
        h('div', { class: 'scale-ends', 'aria-hidden': 'true' }, h('span', {}, 'Strongly disagree'), h('span', {}, 'Strongly agree')));
    });

    return [h('form', {
      class: 'wizard', novalidate: true,
      onsubmit: function (e) {
        e.preventDefault();
        if (!ready()) return;
        var today = L.todayKey();
        var previous = state.checkins.length ? state.checkins[state.checkins.length - 1] : null;
        var entry = { date: today, answers: c.answers.slice(), score: L.automaticity(c.answers) };
        if (c.obstacle) entry.obstacle = c.obstacle;
        state.checkins = state.checkins.filter(function (x) { return x.date !== today; }).concat(entry);
        persist();
        c.result = { score: entry.score, previous: previous && previous.date !== today ? previous.score : null, obstacle: c.obstacle };
        render({ focus: true });
      }
    },
      h('div', { class: 'wizard-top' }, h('span', { class: 'quiet small' }, 'About one minute'),
        button('Later', function () { ui.checkin = null; render({ focus: true }); }, 'link')),
      h('h2', {}, 'Weekly check-in'),
      h('p', { class: 'quiet' }, 'Answer for how the last week felt. A low score early on is normal.'),
      questions,
      h('h3', {}, 'What got in the way most this week?'),
      chips(SKIP_REASONS.concat('nothing').map(function (r) { return { key: r, text: REASON_LABELS[r] }; }),
        c.obstacle, function (r) { c.obstacle = r; render(); }, 'Biggest obstacle'),
      h('div', { class: 'row end' }, save))];
  }

  function checkinResult(result) {
    var tip = L.coachTip(result.obstacle);
    var trend = result.previous === null ? 'This is your starting point.'
      : result.score > result.previous ? 'Up from ' + result.previous + ' last time.'
      : result.score < result.previous ? 'Down from ' + result.previous + '. Weeks vary. Look at the direction over a month.'
      : 'Same as last time. The curve often climbs in fits and starts.';
    var fix = { cue: ['Change my cue', 2], tiny: ['Make it smaller', 1], plan: ['Edit my if-then plan', 3], habit: ['Rethink the habit', 0] }[tip.action];
    return [
      h('h2', {}, 'Automaticity: ' + result.score + ' of 7'),
      h('p', {}, trend),
      h('section', { class: 'card' },
        h('p', { class: 'status-title' }, tip.title),
        h('p', {}, tip.body),
        fix && button(fix[0], function () {
          ui.checkin = null;
          startWizard(Object.assign({}, state.habit, { days: state.habit.days.slice() }), true);
          ui.wizard.step = fix[1];
          render({ focus: true });
        }, 'ghost')),
      h('div', { class: 'row end' }, button('Back to today', function () { go('today'); }, 'primary'))
    ];
  }

  /* ---------- the path (progress) ---------- */

  function stat(value, label, hint) {
    return h('div', { class: 'stat' }, h('span', { class: 'stat-value' }, value), h('span', { class: 'stat-label' }, label),
      hint && h('span', { class: 'stat-hint' }, hint));
  }

  function chart() {
    var list = state.checkins.slice(-12);
    var W = 320, H = 162, left = 22, right = 10, top = 22, bottom = 20;
    var NS = 'http://www.w3.org/2000/svg';
    function el(tag, attrs, text) {
      var n = document.createElementNS(NS, tag);
      Object.keys(attrs).forEach(function (k) { n.setAttribute(k, attrs[k]); });
      if (text !== undefined) n.textContent = text;
      return n;
    }
    function x(i) { return list.length === 1 ? (left + W - right) / 2 : left + (i * (W - left - right)) / (list.length - 1); }
    function y(v) { return top + ((7 - v) * (H - top - bottom)) / 6; }

    var svg = el('svg', {
      viewBox: '0 0 ' + W + ' ' + H, class: 'chart', role: 'img',
      'aria-label': 'Automaticity by check-in, from 1 to 7: ' + list.map(function (c) { return niceDate(c.date, { day: 'numeric', month: 'short' }) + ' ' + c.score; }).join(', ')
    });
    svg.appendChild(el('rect', { class: 'c-zone', x: left, y: y(7), width: W - left - right, height: y(L.GRADUATION.minAutomaticity) - y(7) }));
    svg.appendChild(el('text', { class: 'c-text', x: left, y: 10 }, 'Shaded band: feels automatic'));
    [1, 4, 7].forEach(function (v) {
      svg.appendChild(el('line', { class: 'c-grid', x1: left, x2: W - right, y1: y(v), y2: y(v) }));
      svg.appendChild(el('text', { class: 'c-text', x: 6, y: y(v) + 3 }, v));
    });
    if (list.length > 1) {
      svg.appendChild(el('polyline', { class: 'c-line', points: list.map(function (c, i) { return x(i) + ',' + y(c.score); }).join(' ') }));
    }
    list.forEach(function (c, i) {
      var dot = el('circle', { class: 'c-dot', cx: x(i), cy: y(c.score), r: 4 });
      dot.appendChild(el('title', {}, niceDate(c.date) + ': ' + c.score));
      svg.appendChild(dot);
      if (i === list.length - 1) {
        svg.appendChild(el('text', { class: 'c-value', x: x(i), y: y(c.score) - 9, 'text-anchor': list.length > 1 ? 'end' : 'middle' }, c.score));
      }
      if (i === 0 || i === list.length - 1) {
        svg.appendChild(el('text', { class: 'c-text', x: x(i), y: H - 5, 'text-anchor': i === 0 && list.length > 1 ? 'start' : i ? 'end' : 'middle' },
          niceDate(c.date, { day: 'numeric', month: 'short' })));
      }
    });
    return svg;
  }

  function calendar(today) {
    var habit = state.habit;
    var start = L.addDays(L.weekStart(today), -7 * 7);
    var first = L.weekStart(habit.startDate);
    if (first > start) start = first;
    var cells = [1, 2, 3, 4, 5, 6, 0].map(function (n) {
      return h('span', { class: 'cal-head', 'aria-hidden': 'true' }, L.WEEKDAYS[n].slice(0, 2));
    });
    var end = L.addDays(L.weekStart(today), 6);
    for (var k = start; k <= end; k = L.addDays(k, 1)) cells.push(dayCell(k, today, false));
    return h('div', { class: 'calendar' }, cells);
  }

  function graduate() {
    var old = state.habit;
    state.graduated.push({ habit: old, log: state.log, checkins: state.checkins, graduatedOn: L.todayKey() });
    state.habit = null;
    state.log = {};
    state.checkins = [];
    persist();
    ui.confirm = null;
    // stack the next habit on the one that now runs by itself
    startWizard({ cue: 'I ' + L.lowerFirst(old.action) });
    announce('Second nature. Choose your next habit.');
  }

  function pathView() {
    var habit = state.habit;
    var today = L.todayKey();
    var reps = L.repetitions(state.log);
    var c = L.consistency(habit, state.log, today, 28);
    var grad = L.graduation(habit, state.log, state.checkins, today);

    function criterion(ok, text) {
      return h('li', { class: ok ? 'ok' : '' }, h('span', { 'aria-hidden': 'true', class: 'tick' }, ok ? '\u2713' : ''),
        h('span', {}, text), h('span', { class: 'sr' }, ok ? ' (met)' : ' (not yet)'));
    }

    var nextCheckin = state.checkins.length
      ? L.addDays(state.checkins[state.checkins.length - 1].date, 7)
      : L.addDays(habit.startDate, 6);

    return [
      h('h1', {}, 'Your path'),
      h('p', { class: 'quiet' }, L.sentence(habit)),
      h('div', { class: 'stats' },
        stat(reps, reps === 1 ? 'time done' : 'times done'),
        stat(c.ratio === null ? '\u2013' : Math.round(c.ratio * 100) + '%', 'of planned days', 'last 28 days, rain days aside'),
        stat(L.comebacks(habit, state.log, today), 'comebacks', 'returned after a gap'),
        stat(grad.daysIn, grad.daysIn === 1 ? 'day in' : 'days in')),

      h('section', {},
        h('h2', {}, 'How automatic it feels'),
        state.checkins.length
          ? chart()
          : h('p', { class: 'quiet' }, 'Your first check-in opens ' + (nextCheckin > today ? 'on ' + niceDate(nextCheckin) : 'now') + '.'),
        L.checkinDue(habit, state.checkins, today)
          ? button('Start check-in', startCheckin, 'ghost')
          : state.checkins.length ? h('p', { class: 'quiet small' }, 'Next check-in: ' + niceDate(nextCheckin) + '.') : null),

      h('section', {},
        h('h2', {}, 'Days'),
        calendar(today),
        h('p', { class: 'legend quiet small' }, mark('done'), ' done ', mark('rain'), ' rain day ', mark('missed'), ' not done'),
        ui.editDay && dayEditor(ui.editDay)),

      h('section', { class: 'card' },
        h('h2', {}, 'When is it yours?'),
        h('p', { class: 'quiet' }, 'Our rule of thumb, not a scientific line:'),
        h('ul', { class: 'criteria' },
          criterion(grad.timeOk, 'At least 4 weeks on the path'),
          criterion(grad.consistencyOk, 'Done on 80% of planned days in the last 28, rain days aside'),
          criterion(grad.automaticityOk, 'Two check-ins in a row at 5.5 or higher')),
        ui.confirm === 'graduate'
          ? h('div', {},
            h('p', {}, 'Mark this one as second nature and choose your next habit? Keep doing it. The app just stops asking about it.'),
            h('div', { class: 'row' }, button('Yes, it is mine', graduate, 'primary'), button('Not yet', function () { ui.confirm = null; render(); }, 'ghost')))
          : grad.ready
            ? button('Call it second nature', function () { ui.confirm = 'graduate'; render(); }, 'primary', { 'data-key': 'pave' })
            : null),

      state.graduated.length ? h('section', {},
        h('h2', {}, 'Now second nature'),
        h('ul', { class: 'paved' }, state.graduated.map(function (g) {
          return h('li', {}, h('strong', {}, g.habit.action), h('span', { class: 'quiet' },
            ' ' + L.repetitions(g.log) + ' times, since ' + niceDate(g.graduatedOn, { day: 'numeric', month: 'short', year: 'numeric' })));
        }))) : null
    ];
  }

  /* ---------- about, settings, backup ---------- */

  var SCIENCE = [
    ['It takes longer than you have heard',
      'In the best-known study, the time to level off ranged from 18 to 254 days (the longest figures are projections). A 2024 review put the median near two months, with people anywhere from 4 to 335 days. The 21-day rule does not hold.',
      [['Lally et al., 2010', 'https://doi.org/10.1002/ejsp.674'], ['Singh et al., 2024', 'https://doi.org/10.3390/healthcare12232488']]],
    ['A plan beats a wish',
      'Deciding in advance "if this happens, then I will do that" had a medium-to-large effect on reaching goals across 94 tests.',
      [['Gollwitzer and Sheeran, 2006', 'https://doi.org/10.1016/S0065-2601(06)38002-1']]],
    ['One at a time',
      'In one set of experiments, the help that planning gives a single goal did not carry over to several goals at once.',
      [['Dalton and Spiller, 2012', 'https://doi.org/10.1086/664500']]],
    ['Writing it down helps',
      'Across 138 studies, checking progress improved results, more so when it was physically recorded.',
      [['Harkin et al., 2016', 'https://doi.org/10.1037/bul0000025']]],
    ['A skipped day is not a failure',
      'Missing a single chance did not materially affect how the habit formed. That is why nothing here resets to zero.',
      [['Lally et al., 2010', 'https://doi.org/10.1002/ejsp.674']]],
    ['Coming back is the skill',
      'Among 54 programmes tested on 61,293 gym members, the most effective gave a tiny reward for returning after a missed workout.',
      [['Milkman et al., 2021', 'https://doi.org/10.1038/s41586-021-04128-4']]],
    ['Why the reminders stop',
      'In a 4-week study, leaning on reminders kept people repeating a behaviour but held back the habit. Cues tied to events built more automaticity.',
      [['Stawarz et al., 2015', 'https://doi.org/10.1145/2702123.2702230']]],
    ['What the check-in measures',
      'Four questions on automaticity, a short and tested version of a longer habit scale.',
      [['Gardner et al., 2012', 'https://doi.org/10.1186/1479-5868-9-102']]]
  ];

  function download(name, type, text) {
    var url = URL.createObjectURL(new Blob([text], { type: type }));
    var a = h('a', { href: url, download: name });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function copyBackup(box) {
    var text = JSON.stringify(state);
    function manual() {
      box.classList.remove('sr'); box.value = text; box.select();
      announce('Press copy on your keyboard to copy the selected backup.');
    }
    if (!navigator.clipboard) return manual();
    navigator.clipboard.writeText(text).then(function () { announce('Backup copied.'); ui.message = 'Backup copied.'; render(); }, manual);
  }

  function restore(text) {
    var next = S.parse(text);
    if (!next) { ui.paste = text; ui.message = 'That is not a Little by Little backup.'; announce(ui.message); render(); return; }
    var wasEmpty = !state.habit;
    state = next;
    persist();
    ui.paste = '';
    ui.message = 'Backup restored.';
    announce(ui.message);
    if (wasEmpty && state.habit) go('today');
    else render();
  }

  function reminderSection() {
    var habit = state.habit;
    var today = L.todayKey();
    var link = h('a', { class: 'btn ghost', target: '_blank', rel: 'noopener noreferrer', href: L.googleCalendarUrl(habit, state.settings.reminderTime, today) }, 'Add to Google Calendar');
    return h('section', { class: 'card' },
      h('h2', {}, 'Training-wheel reminders'),
      h('p', { class: 'quiet' }, 'Your calendar reminds you ' + L.REMINDER_COUNT + ' times, then stops. By then your cue should be doing the work.'),
      h('div', { class: 'field inline' }, h('label', { for: 'f-time' }, 'Remind me at'),
        h('input', {
          type: 'time', id: 'f-time', value: state.settings.reminderTime,
          onchange: function (e) {
            if (!e.target.value) return;
            state.settings.reminderTime = e.target.value.slice(0, 5);
            persist();
            link.setAttribute('href', L.googleCalendarUrl(habit, state.settings.reminderTime, today));
          }
        })),
      h('div', { class: 'row stack' }, link,
        button('Apple or Outlook file', function () {
          download('little-by-little-reminder.ics', 'text/calendar', L.icsFor(habit, state.settings.reminderTime, L.todayKey()));
        }, 'ghost')),
      h('p', { class: 'quiet small' }, 'Google Calendar opens with your habit filled in, so Google receives that sentence and your small version.'));
  }

  function aboutView() {
    var box = h('textarea', { id: 'f-restore', rows: 3, placeholder: 'Paste a backup here', 'data-key': 'f-restore' }, ui.paste);
    var picker = h('input', {
      type: 'file', accept: '.json,application/json', id: 'f-file',
      onchange: function (e) {
        var file = e.target.files && e.target.files[0];
        if (file) file.text().then(restore);
      }
    });

    return [
      h('h1', {}, 'How habits form'),
      h('p', { class: 'lead' }, 'A habit is an action your surroundings start for you. You build it by doing the same small thing at the same moment, many times.'),
      h('div', { class: 'facts' }, SCIENCE.map(function (s) {
        return h('details', { class: 'fact' }, h('summary', {}, h('h2', {}, s[0])), h('p', {}, s[1]),
          h('p', { class: 'sources' }, s[2].map(function (src) {
            return h('a', { href: src[1], target: '_blank', rel: 'noopener noreferrer' }, src[0]);
          })));
      })),

      state.habit && reminderSection(),

      state.habit && h('section', { class: 'card' },
        h('h2', {}, 'Your habit'),
        h('p', {}, L.sentence(state.habit)),
        h('div', { class: 'row wrap' },
          button('Edit', function () { startWizard(Object.assign({}, state.habit, { days: state.habit.days.slice() }), true); }, 'ghost'))),

      h('section', { class: 'card' },
        h('h2', {}, 'Your data'),
        h('p', {}, 'No account and no tracking. Everything stays in this browser, so keep a backup now and then.'),
        h('p', { class: 'quiet small' }, 'On iPhone or iPad, Safari can clear a website\'s saved data after seven days of Safari use without a visit. A Home Screen icon counts its own days, but starts empty, so bring your backup across.'),
        h('div', { class: 'row wrap' },
          button('Download backup', function () { download('little-by-little-backup.json', 'application/json', JSON.stringify(state, null, 2)); }, 'ghost'),
          button('Copy backup', function () { copyBackup(box); }, 'ghost'),
          installPrompt && button('Install app', function () { installPrompt.prompt(); installPrompt = null; render(); }, 'ghost')),
        h('div', { class: 'field' }, h('label', { for: 'f-file' }, 'Restore from a file'), picker),
        h('div', { class: 'field' }, h('label', { for: 'f-restore' }, 'Or paste it'), box,
          button('Restore', function () { restore(box.value); }, 'ghost')),
        ui.message && h('p', { class: 'note', role: 'status' }, ui.message),
        ui.confirm === 'wipe'
          ? h('div', {}, h('p', {}, 'Delete your habit and all its history from this browser? This cannot be undone.'),
            h('div', { class: 'row' },
              button('Delete everything', function () {
                S.clear(); state = S.empty(); ui.confirm = null; go('today'); announce('Everything deleted.');
              }, 'danger'),
              button('Keep it', function () { ui.confirm = null; render(); }, 'ghost')))
          : button('Delete everything', function () { ui.confirm = 'wipe'; render(); }, 'link')),

      h('p', { class: 'quiet small center' }, 'Little by Little is an O!Sapiens education tool for everyday routines. It is not medical advice. If a habit touches your health or a condition, check with a qualified professional. The app collects nothing: what you type stays in this browser. It is hosted on GitHub Pages, and GitHub logs visitors\' IP addresses for security.')
    ];
  }

  /* ---------- life cycle ---------- */

  nav.addEventListener('click', function (e) {
    var a = e.target.closest('a');
    if (!a) return;
    e.preventDefault();
    go(a.getAttribute('href').slice(1));
  });

  window.addEventListener('hashchange', function () {
    var areas = L.auditAreas(location.hash);
    if (areas.length) {
      if (!ui.wizard && !ui.checkin) openFromAudit(areas);
      return;
    }
    var v = location.hash.slice(1);
    if (VIEWS.indexOf(v) !== -1 && v !== ui.view) go(v);
  });

  // tapping Today while a check-in result is up should leave it, though the address does not change
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href="#today"]');
    if (a && ui.checkin && ui.checkin.result) go('today');
  });

  // another tab changed the data
  window.addEventListener('storage', function (e) {
    if (e.key !== S.KEY && e.key !== null) return;
    state = S.load().state;
    if (!ui.wizard && !ui.checkin) render();
  });

  // left open overnight: move on to the new day
  function checkDay() {
    var t = L.todayKey();
    if (t === shownDay) return;
    shownDay = t;
    ui.message = ''; ui.skipping = false; ui.editDay = null;
    if (!ui.wizard && !ui.checkin) render();
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) checkDay(); });
  setInterval(checkDay, 60000);

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    installPrompt = e;
    if (ui.view === 'about' && !ui.wizard) render();
  });

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }

  if (loaded.damaged) announce('Saved data could not be read. A copy was kept, and you are starting fresh.');

  if (ui.audit.length) openFromAudit(ui.audit);
  else render();
})();
