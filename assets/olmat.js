'use strict';

const Olmat = (() => {
  const START = '2026-11-22';
  const MAIN_END = '2027-02-14';
  const END = '2027-03-14';
  const NEW_PLAN = '2026-12-17';
  const FILE = 'data/olmat.json';
  const STORAGE = 'life-olmat-v1';
  const KEYS = ['days', 'webinars', 'stages', 'reviews', 'olympiads'];
  const NORMS = [
    { hours:3, label:'Минимум', color:'var(--z-red)' },
    { hours:5, label:'База', color:'var(--brand)' },
    { hours:8, label:'Цель', color:'var(--z-green)' }
  ];
  const STEPS = {
    day1:['День 1', 'Видео и 1–2 задачи ДЗ'],
    day2:['День 2', 'Остальные ДЗ и сложные задачи'],
    one:['За 1 день', 'Вебинар и все задачи ДЗ'],
    end:['Завершение', 'Завершить работу по теме']
  };
  const STATUS = {
    study:{unknown:'Не уточнено', pending:'В процессе', done:'Изучен'},
    homework:{unknown:'Не уточнено', pending:'Открыто', done:'Разобрано'}
  };
  const state = {
    base:null, data:null, pending:{}, imports:{}, open:new Set(), period:'all', mode:'bars',
    anchor:null, extended:false, selected:null, today:null, initialized:false, loading:true, syncing:false, localOK:true
  };
  const num = new Intl.NumberFormat('ru-RU', { maximumFractionDigits:2 });
  const fmtHours = value => value == null ? '—' : num.format(value);
  const shortDate = date => date.slice(8,10) + '.' + date.slice(5,7);
  const clampDate = date => date < START ? START : date > END ? END : date;
  const weekName = (from, to) => from === to ? long(from) : span(from, to);
  const place = id => document.getElementById(id);
  const changeKey = (section, id, field) => [section, id, field].join('/');
  const own = (obj, key) => obj != null && Object.hasOwn(obj, key) ? obj[key] : undefined;
  const object = value => value != null && typeof value === 'object' && !Array.isArray(value);
  const safeId = id => typeof id === 'string' && /^[a-z0-9][a-z0-9_-]{0,79}$/.test(id) && id !== 'constructor' && id !== 'prototype';
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const makeChange = (section, id, field, value) => ({section, id, field, value});
  const fields = (section, id, record) => Object.entries(record).map(([field, value]) => makeChange(section, id, field, value));
  const getField = (data, c) => own(own(data[c.section], c.id), c.field);
  const validPlanDate = date => typeof date === 'string' && date >= START && date <= END && validStoredDate(date);
  const validDate = date => typeof date === 'string' && validStoredDate(date);
  const titleValid = s => typeof s === 'string' && s.trim().length > 0 && s.length <= 200;
  const notesValid = (s, limit) => typeof s === 'string' && s.length <= limit;
  const optionalDate = value => value === null || validPlanDate(value);
  const trackedStatus = value => Object.hasOwn(STATUS.study, value);
  const trackedStudy = value => object(value) && trackedStatus(value.status) && optionalDate(value.date)
    && (value.status === 'done') === Boolean(value.date);
  const hourValue = value => value === null || (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 24);
  const trackedMove = move => object(move) && validPlanDate(move.from) && validPlanDate(move.to) && validDate(move.on);
  const trackedSchedule = value => object(value) && validPlanDate(value.date)
    && Array.isArray(value.moves) && value.moves.every(trackedMove);

  const SCHEMA = {
    days:{hours:hourValue, repeatTopic:s => notesValid(s, 200), repeatDone:b => typeof b === 'boolean'},
    webinars:{
      title:titleValid, study:trackedStudy, homework:trackedStatus,
      extra:b => typeof b === 'boolean', archive:b => typeof b === 'boolean'
    },
    stages:{
      webinar:safeId, kind:k => Object.hasOwn(STEPS, k), schedule:trackedSchedule, originalDate:validPlanDate,
      doneOn:optionalDate
    },
    reviews:{
      errors:v => Array.isArray(v) && v.length <= 3 && v.every(s => notesValid(s, 500)),
      tasks:s => notesValid(s, 2000), comment:s => notesValid(s, 2000)
    },
    olympiads:{title:titleValid, date:validDate, hidden:b => typeof b === 'boolean'}
  };

  function checkData(data) {
    if (!object(data) || data.version !== 1) throw new Error('Нужен JSON «Олмат» версии 1.');
    for (const section of KEYS) {
      if (!object(data[section])) throw new Error('Отсутствует раздел «' + section + '».');
      for (const [id, record] of Object.entries(data[section])) {
        const validId = section === 'days' ? validPlanDate(id)
          : section === 'reviews' ? validDate(id) && id === mondayOf(id) && addD(id, 6) >= START && id <= END
          : safeId(id);
        const validFields = object(record) && Object.entries(record).every(([name, value]) =>
          Object.hasOwn(SCHEMA[section], name) && SCHEMA[section][name](value));
        if (!validId || !validFields) throw new Error('Проверь запись ' + section + '/' + id + '.');
        if (section === 'webinars' && (!record.title || !record.study)) {
          throw new Error('Проверь название и статус вебинара ' + id + '.');
        }
        if (section === 'stages' && (!own(data.webinars, record.webinar) || !record.kind || !record.schedule || !record.originalDate)) {
          throw new Error('Проверь этап и связанный вебинар ' + id + '.');
        }
        if (section === 'olympiads' && (!record.title || !record.date)) throw new Error('Проверь дату олимпиады ' + id + '.');
      }
    }
    return data;
  }

  function applyChanges(base, changes) {
    const result = structuredClone(base);
    for (const {section, id, field, value} of Object.values(changes)) {
      if (!own(result[section], id)) result[section][id] = {};
      result[section][id][field] = value;
    }
    return result;
  }

  function saveLocal() {
    try {
      localStorage.setItem(STORAGE, JSON.stringify({base:state.base, pending:state.pending, imports:state.imports}));
      state.localOK = true;
    } catch {
      state.localOK = false;
    }
  }

  function useBase(base) {
    state.base = base;
    for (const [key, change] of Object.entries(state.pending)) {
      if (same(getField(base, change), change.value)) delete state.pending[key];
    }
    state.data = applyChanges(base, state.pending);
    saveLocal();
  }

  function edit(changes) {
    if (state.syncing) return;
    const pending = {...state.pending};
    for (const change of changes) {
      const key = changeKey(change.section, change.id, change.field);
      const before = getField(state.base, change);
      if (same(before, change.value)) delete pending[key];
      else pending[key] = {...change, before:own(pending, key) ? pending[key].before : before};
    }
    state.data = checkData(applyChanges(state.base, pending));
    state.pending = pending;
    saveLocal();
    drawStorage();
  }

  function loadLocal() {
    try {
      const stored = JSON.parse(localStorage.getItem(STORAGE) || 'null');
      if (!stored) return;
      const base = checkData(stored.base);
      const pending = {};
      const imports = {};
      for (const [target, source] of [[pending, stored.pending], [imports, stored.imports]]) {
        for (const item of Object.values(source || {})) {
          if (!object(item) || !KEYS.includes(item.section) || !safeId(item.id)
            || !Object.hasOwn(SCHEMA[item.section], item.field) || !SCHEMA[item.section][item.field](item.value)) {
            throw new Error('Повреждённая локальная запись.');
          }
          target[changeKey(item.section, item.id, item.field)] = item;
        }
      }
      const data = checkData(applyChanges(base, pending));
      Object.assign(state, {base, pending, imports, data});
    } catch (error) {
      state.localError = error.message;
    }
  }

  async function load() {
    loadLocal();
    if (state.data) draw();
    else place('olm-chart').textContent = 'Загружаю календарь…';
    let base;
    try {
      if (GH.token) {
        try { base = checkData((await ghRead(FILE)).data); }
        catch (error) {
          if (state.data) throw error;
        }
      }
      if (!base) {
        const response = await fetch(FILE, {cache:'no-store'});
        if (!response.ok) throw new Error('Не удалось загрузить календарь.');
        base = checkData(await response.json());
      }
      checkData(applyChanges(base, state.pending));
      useBase(base);
      draw();
    } catch (error) {
      if (!state.data) place('olm-chart').textContent = error.message;
      else {
        state.syncMessage = error.message;
        drawStorage();
      }
    } finally {
      state.loading = false;
      if (state.data) drawStorage();
    }
  }

  const syncConflicts = (base, pending) => Object.entries(pending).filter(([, c]) =>
    !same(getField(base, c), c.before) && !same(getField(base, c), c.value));

  async function sync() {
    if (!GH.token || state.loading || state.syncing || !Object.keys(state.pending).length) return;
    state.syncing = true;
    state.syncMessage = 'Синхронизация…';
    drawStorage();
    setEditing(false);
    let remote;
    try {
      const next = await ghSave(FILE, data => {
        remote = checkData(data);
        if (syncConflicts(remote, state.pending).length) throw new Error('Разреши расхождения перед синхронизацией.');
        return checkData(applyChanges(remote, state.pending));
      }, 'Олмат · обновить календарь и отметки', data => JSON.stringify(data, null, 2) + '\n');
      useBase(next);
      state.syncMessage = 'Изменения сохранены на GitHub.';
    } catch (error) {
      if (remote) useBase(remote);
      state.syncMessage = error.message;
    } finally {
      state.syncing = false;
      setEditing(true);
      draw();
    }
  }

  function setEditing(enabled) {
    for (const id of ['olm-weeks', 'olm-events', 'olm-archive', 'olm-conflicts']) place(id).inert = !enabled;
  }

  function exportData() {
    const blob = new Blob([JSON.stringify(state.data, null, 2) + '\n'], {type:'application/json'});
    const url = URL.createObjectURL(blob);
    const link = el('a');
    link.href = url;
    link.download = 'olmat-' + TODAY + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  async function importData(file) {
    if (!file || state.syncing) return;
    try {
      if (file.size > 1_000_000) throw new Error('Файл JSON превышает 1 МБ.');
      const incoming = checkData(JSON.parse(await file.text()));
      if (state.syncing) return;
      const changes = [];
      const imports = {...state.imports};
      for (const section of KEYS) {
        for (const [id, record] of Object.entries(incoming[section])) {
          for (const c of fields(section, id, record)) {
            const key = changeKey(section, id, c.field);
            const local = getField(state.data, c);
            if (same(local, c.value)) {
              delete imports[key];
              continue;
            }
            if (local === undefined) changes.push(c);
            else imports[key] = c;
          }
        }
      }
      edit(changes);
      state.imports = imports;
      state.syncMessage = Object.keys(imports).length ? 'Импорт добавил новые данные. Выбери значения для расхождений.' : 'JSON импортирован.';
      saveLocal();
      draw();
    } catch (error) {
      state.syncMessage = 'Импорт не выполнен. ' + error.message;
      drawStorage();
    }
  }

  function measure(from, to) {
    const hours = datesOf(from, to).map(date => state.data.days[date]?.hours).filter(value => value != null);
    return {
      total:hours.reduce((sum, value) => sum + value, 0),
      known:hours.length,
      counts:NORMS.map(norm => hours.filter(value => value >= norm.hours).length)
    };
  }

  function stageEntries(webinarId) {
    return Object.entries(state.data.stages).filter(([, stage]) => stage.webinar === webinarId)
      .sort(([, a], [, b]) => a.originalDate.localeCompare(b.originalDate));
  }

  function webinarCounts(from, to) {
    let studied = 0, planned = 0, extra = 0;
    for (const [id, webinar] of Object.entries(state.data.webinars)) {
      const dates = stageEntries(id).map(([, stage]) => stage.schedule.date).sort();
      if (dates.length && !webinar.extra && dates.at(-1) >= from && dates.at(-1) <= to) planned++;
      if (webinar.study.status === 'done' && webinar.study.date >= from && webinar.study.date <= to) {
        studied++;
        if (webinar.extra) extra++;
      }
    }
    return {studied, planned, extra};
  }

  function within(from, to, min, max) {
    return [from < min ? min : from, to > max ? max : to];
  }

  function chartRange() {
    const end = state.extended ? END : MAIN_END;
    const anchor = state.anchor > end ? end : state.anchor;
    if (state.period === 'all') return [START, end];
    if (state.period === 'month') return within(monStart(anchor), monEnd(anchor), START, end);
    const monday = mondayOf(anchor);
    return within(monday, addD(monday, 6), START, end);
  }

  function drawStats() {
    const [from, to] = chartRange();
    const range = measure(from, to);
    const monday = mondayOf(TODAY);
    const [weekFrom, weekTo] = [monday, addD(monday, 6)];
    const weekly = measure(weekFrom, weekTo);
    const webinars = webinarCounts(weekFrom, weekTo);
    const total = measure(START, END);
    const plan = weekFrom > '2027-01-03' ? Math.max(4, webinars.planned) : webinars.planned;
    const tile = (label, value, hint) => '<div class="olm-stat"><span>' + label + '</span><strong>' + value + '</strong><small>' + hint + '</small></div>';
    place('olm-stats').innerHTML = [
      tile('Часы за неделю', fmtHours(weekly.known ? weekly.total : null) + ' <sub>/ 56 ч</sub>', 'Минимум 21 ч · база 35 ч'),
      tile('Среднее за день', fmtHours(range.known ? range.total / range.known : null) + (range.known ? ' <sub>ч</sub>' : ''), 'Дней с отметками: ' + range.known),
      tile('Вебинары за неделю', webinars.studied + ' <sub>/ ' + plan + '</sub>', webinars.extra ? 'Сверх плана: ' + webinars.extra : weekName(weekFrom, weekTo)),
      tile('Всего с 22 ноября', fmtHours(total.total) + ' <sub>ч</sub>', 'Дней с отметками: ' + total.known),
      tile('Дни по нормам', '<span class="olm-thresholds">' + range.counts.map((n, i) =>
        '<b style="--olm-norm:' + NORMS[i].color + '">' + n + '<small>' + NORMS[i].hours + '+ ч</small></b>').join('') + '</span>', weekName(from, to))
    ].join('');
  }

  const action = (name, label, attrs = '') => '<button type="button" class="btn" data-action="' + name + '" ' + attrs + '>' + label + '</button>';
  const segment = (key, label, value, selected) => '<button type="button" class="quick__b' + (selected ? ' is-on' : '')
    + '" data-action="' + key + '" data-value="' + value + '" aria-pressed="' + selected + '">' + label + '</button>';

  function olympiads() {
    return Object.entries(state.data.olympiads).filter(([, event]) => !event.hidden)
      .sort(([, a], [, b]) => a.date.localeCompare(b.date));
  }

  function navigateChart(direction) {
    const [from, to] = chartRange();
    if (state.period === 'week') state.anchor = direction < 0 ? addD(from, -1) : addD(to, 1);
    else state.anchor = direction < 0 ? addD(monStart(from), -1) : addD(monEnd(to), 1);
    state.anchor = clampDate(state.anchor);
    drawOverview(true);
  }

  function drawOverview(resetScroll = false) {
    const [from, to] = chartRange();
    place('olm-horizon').textContent = long(START) + ' — ' + long(state.extended ? END : MAIN_END);
    drawStats();
    const panel = place('olm-chart');
    const scroll = $('.olm-scroll', panel)?.scrollLeft ?? 0;
    panel.innerHTML =
      '<div class="olm-chart-toolbar"><h2>Часы подготовки</h2><div class="olm-chart-buttons">'
      + '<div class="quick" role="group" aria-label="Период графика">'
      + [['all','Весь период'],['month','Месяц'],['week','Неделя']].map(([v, name]) => segment('period', name, v, v === state.period)).join('')
      + '</div><div class="quick" role="group" aria-label="Вид графика">'
      + segment('mode','Столбцы','bars',state.mode === 'bars') + segment('mode','Линия','line',state.mode === 'line') + '</div></div></div>'
      + '<div class="olm-range"><div class="olm-range-nav">'
      + (state.period === 'all' ? '' : action('previous','‹','aria-label="Предыдущий период"' + (from === START ? ' disabled' : '')))
      + '<strong>' + weekName(from, to) + '</strong>'
      + (state.period === 'all' ? '' : action('next','›','aria-label="Следующий период"' + (to === (state.extended ? END : MAIN_END) ? ' disabled' : '')))
      + '</div><div class="olm-legend">'
      + NORMS.map(norm => '<span style="--olm-norm:' + norm.color + '">' + norm.label + ' · ' + norm.hours + ' ч</span>').join('')
      + '</div></div>'
      + '<div class="olm-plot"><div class="olm-axis" aria-hidden="true"></div><div class="olm-scroll" tabindex="0"'
      + ' aria-label="Дни подготовки. Стрелки влево и вправо переключают дату." aria-describedby="olm-reading"></div></div>'
      + '<div class="olm-reading" id="olm-reading" aria-live="polite"></div>';
    drawPlot(from, to, resetScroll ? null : scroll);
  }

  function drawPlot(from, to, scroll) {
    const panel = place('olm-chart');
    const scroller = $('.olm-scroll', panel);
    if (!scroller) return;
    const dates = datesOf(from, to);
    const hours = dates.map(date => state.data.days[date]?.hours ?? null);
    const step = Math.max(25, (scroller.clientWidth - 14) / dates.length);
    const width = Math.ceil(step * dates.length + 14);
    const x = index => (index + .5) * step;
    const eventGroups = new Map();
    for (const [, event] of olympiads()) {
      if (event.date < from || event.date > to) continue;
      const group = eventGroups.get(event.date) || [];
      group.push(event.title.length > 24 ? event.title.slice(0, 23) + '…' : event.title);
      eventGroups.set(event.date, group);
    }
    const labels = [], lanes = [];
    for (const [date, titles] of eventGroups) {
      const cx = x(dates.indexOf(date));
      for (let i = 0; i < titles.length; i++) {
        const label = titles[i];
        const size = Math.ceil(label.length * 7.4 + 16);
        const left = Math.max(3, Math.min(width - size - 3, cx - size / 2));
        let lane = lanes.findIndex(end => end + 6 <= left);
        if (lane < 0) lane = lanes.length;
        lanes[lane] = left + size;
        labels.push({label, cx, left, size, lane});
      }
    }
    const top = Math.max(22, 11 + lanes.length * 23);
    const bottom = top + 222;
    const height = bottom + 32;
    const max = Math.max(10, Math.ceil(Math.max(...hours) / 2) * 2);
    const y = value => bottom - value / max * (bottom - top);
    const svg = mk('svg', {viewBox:'0 0 ' + width + ' ' + height, width, height, 'aria-hidden':'true'});
    const axis = mk('svg', {viewBox:'0 0 36 ' + height, width:36, height});
    const text = (value, x, y, attrs = {}) => {
      const node = mk('text', {x, y, ...attrs});
      node.textContent = value;
      return node;
    };
    axis.append(text('ч', 25, top - 8, {'text-anchor':'end', class:'olm-axis-text'}));
    for (let value = 0; value <= max; value += 2) {
      svg.append(mk('line', {x1:0, x2:width, y1:y(value), y2:y(value), class:'olm-gridline'}));
      axis.append(text(value, 25, y(value) + 4, {'text-anchor':'end', class:'olm-axis-text'}));
    }
    const highlight = mk('line', {x1:0, x2:0, y1:top, y2:bottom, class:'olm-cursor'});
    for (const norm of NORMS) {
      svg.append(mk('line', {x1:0, x2:width, y1:y(norm.hours), y2:y(norm.hours), stroke:norm.color, class:'olm-norm'}));
    }
    for (const label of labels) {
      const labelY = 3 + label.lane * 23;
      svg.append(mk('line', {x1:label.cx, x2:label.cx, y1:labelY + 20, y2:bottom, class:'olm-event-line'}));
    }
    if (state.mode === 'line') {
      let points = [];
      const flush = () => {
        if (points.length > 1) svg.append(mk('polyline', {points:points.join(' '), class:'olm-data-line'}));
        points = [];
      };
      hours.forEach((value, index) => {
        if (value == null) flush();
        else points.push(x(index) + ',' + y(value));
      });
      flush();
    }
    const dateEvery = Math.max(1, Math.ceil(50 / step));
    dates.forEach((date, index) => {
      const value = hours[index];
      if (value != null) {
        if (state.mode === 'bars') {
          const bar = Math.min(step * .65, 29);
          svg.append(mk('rect', {x:x(index) - bar / 2, y:Math.min(y(value), bottom - 3),
            width:bar, height:Math.max(3, bottom - y(value)), rx:3, class:'olm-bar'}));
        } else svg.append(mk('circle', {cx:x(index), cy:y(value), r:4, class:'olm-point'}));
      }
      if (index % dateEvery === 0 || (index === dates.length - 1 && index % dateEvery > .5 * dateEvery)) {
        svg.append(text(shortDate(date), x(index), bottom + 21, {'text-anchor':'middle', class:'olm-axis-text'}));
      }
    });
    for (const label of labels) {
      const labelY = 3 + label.lane * 23;
      svg.append(mk('rect', {x:label.left, y:labelY, width:label.size, height:20, rx:5, class:'olm-event-tag'}));
      svg.append(text(label.label, label.left + label.size / 2, labelY + 14, {'text-anchor':'middle', class:'olm-event-text'}));
    }
    svg.append(highlight);
    $('.olm-axis', panel).replaceChildren(axis);
    scroller.replaceChildren(svg);
    let index = dates.indexOf(state.selected);
    if (index < 0) index = Math.max(0, hours.findLastIndex(value => value != null));

    function show(next, scrollToPoint = false) {
      index = Math.max(0, Math.min(dates.length - 1, next));
      const date = dates[index];
      state.selected = date;
      highlight.setAttribute('x1', x(index));
      highlight.setAttribute('x2', x(index));
      const value = hours[index];
      const norm = NORMS.findLast(item => value >= item.hours);
      const description = value == null ? 'Часы не внесены' : fmtHours(value) + ' ч · '
        + (norm ? 'достигнут уровень «' + norm.label + '»' : 'меньше минимума');
      const events = olympiads().filter(([, event]) => event.date === date).map(([, event]) => event.title);
      place('olm-reading').textContent = long(date) + ' · ' + description + (events.length ? ' · ' + events.join(', ') : '');
      if (scrollToPoint && (x(index) < scroller.scrollLeft + step || x(index) > scroller.scrollLeft + scroller.clientWidth - step)) {
        scroller.scrollLeft = x(index) - scroller.clientWidth / 2;
      }
    }
    const pointAt = event => Math.floor((event.clientX - svg.getBoundingClientRect().left) / step);
    svg.addEventListener('pointermove', event => { if (event.pointerType === 'mouse' && pointAt(event) !== index) show(pointAt(event)); });
    svg.addEventListener('click', event => show(pointAt(event)));
    scroller.onkeydown = event => {
      if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      show(index + (event.key === 'ArrowLeft' ? -1 : 1), true);
    };
    if (scroll == null) scroller.scrollLeft = x(index) - scroller.clientWidth / 2;
    else scroller.scrollLeft = scroll;
    show(index);
  }

  function drawEvents() {
    const section = place('olm-events');
    const events = olympiads().filter(([, item]) => item.date >= TODAY || item.date > (state.extended ? END : MAIN_END));
    section.hidden = false;
    section.innerHTML = '<div class="olm-heading"><h2>Следующие олимпиады</h2><div class="olm-actions">'
      + action('extend', state.extended ? 'Горизонт до 14 февраля' : 'Расширить до 14 марта', 'aria-pressed="' + state.extended + '"')
      + action('edit-events', 'Изменить даты') + '</div></div>'
      + (events.length ? '<ul class="olm-events-list">' + events.map(([id, item]) =>
        '<li>' + action('event', '<time datetime="' + item.date + '">' + shortDate(item.date) + '</time><strong>' + esc(item.title) + '</strong>',
          'data-id="' + id + '"' + (item.date < START || item.date > END ? ' disabled' : '')) + '</li>').join('') + '</ul>'
        : '<p class="olm-muted">Ближайших олимпиад в списке нет.</p>');
  }

  function weekInfo(monday) {
    const [from, to] = within(monday, addD(monday, 6), START, END);
    const dates = datesOf(from, to);
    const hours = measure(from, to);
    const webinars = webinarCounts(from, to);
    const afterPlan = from > '2027-01-03';
    const plan = afterPlan ? Math.max(4, webinars.planned) : webinars.planned;
    const target = dates.length * 5;
    const status = !hours.known && !webinars.studied ? (from > TODAY ? 'В плане' : 'Ждёт отметок')
      : hours.total >= target ? 'База выполнена' : 'В работе';
    return {from, to, dates, hours, webinars, plan, target, status};
  }

  function summary(monday) {
    const week = weekInfo(monday);
    const active = monday === mondayOf(TODAY);
    return '<span class="olm-week-name"><strong>' + weekName(week.from, week.to) + '</strong>'
      + (active ? '<small>Текущая неделя</small>' : '') + '</span>'
      + '<span class="olm-week-metric"><b>' + fmtHours(week.hours.known ? week.hours.total : null) + ' / ' + week.target + ' ч</b><small>Часы</small></span>'
      + '<span class="olm-week-metric"><b>' + week.webinars.studied + ' / ' + week.plan + '</b><small>Вебинары</small></span>'
      + '<span class="olm-week-state' + (week.hours.total >= week.target ? ' is-done' : '') + '">' + week.status + '</span>'
      + '<span class="olm-chevron" aria-hidden="true"></span>';
  }

  function drawWeeks() {
    const weeks = place('olm-weeks');
    weeks.replaceChildren();
    for (let monday = mondayOf(START); monday <= END; monday = addD(monday, 7)) {
      const details = el('details', 'card olm-week');
      details.dataset.week = monday;
      details.open = state.open.has(monday);
      details.append(el('summary', 'olm-week-summary', summary(monday)), el('div', 'olm-week-body'));
      weeks.append(details);
      if (details.open) drawWeekBody(details, monday);
    }
    place('olm-schedule').hidden = false;
  }

  function refreshWeek(date) {
    const monday = mondayOf(date);
    const week = place('olm-weeks').querySelector('[data-week="' + monday + '"]');
    if (!week) return;
    $('summary', week).innerHTML = summary(monday);
    const foot = $('.olm-week-totals', week);
    if (foot) foot.innerHTML = weekTotals(monday);
  }

  function weekTotals(monday) {
    const {hours, webinars, plan, target, from} = weekInfo(monday);
    return '<strong>Итог</strong><span>Часы <b>' + fmtHours(hours.known ? hours.total : null) + ' / ' + target + '</b></span>'
      + '<span>Вебинары <b>' + webinars.studied + ' / ' + plan + '</b></span>'
      + (from > '2027-01-03' ? '<span>Запланировано <b>' + webinars.planned + ' из 4</b></span>' : '')
      + (webinars.extra ? '<span>Сверх плана <b>' + webinars.extra + '</b></span>' : '');
  }

  function repeatCard(date) {
    const {repeatTopic = '', repeatDone = false} = state.data.days[date] || {};
    return '<div class="olm-repeat' + (repeatDone ? ' is-done' : '') + '"><label for="olm-topic-' + date + '">'
      + dayName(date) + '</label><textarea class="inp olm-repeat-topic" id="olm-topic-' + date + '" data-topic="' + date
      + '" aria-label="Тема повторения за ' + long(date) + '" rows="2" placeholder="Тема повторения" maxlength="200">'
      + esc(repeatTopic) + '</textarea>'
      + '<label class="olm-check"><input type="checkbox" data-repeat="' + date + '" aria-label="Повторение за ' + long(date)
      + '"' + (repeatDone ? ' checked' : '') + '> 15 мин</label></div>';
  }

  function workRows(date) {
    const day = state.data.days[date] || {};
    const stages = Object.entries(state.data.stages).filter(([, stage]) => stage.schedule.date === date);
    const moved = Object.entries(state.data.stages).filter(([, stage]) => stage.schedule.date !== date
      && (stage.originalDate === date || stage.schedule.moves.some(move => move.from === date)));
    const movedMarkup = moved.map(([id, stage]) => '<div class="olm-moved">'
      + '<button type="button" class="olm-link" data-action="webinar" data-id="' + stage.webinar + '">'
      + esc(state.data.webinars[stage.webinar].title) + '</button> · перенесён на '
      + shortDate(stage.schedule.date) + '</div>').join('');
    const entries = stages.length ? stages : [[null, null]];
    return entries.map(([id, stage], index) => {
      const first = index === 0;
      const webinar = stage && state.data.webinars[stage.webinar];
      const title = webinar ? '<button type="button" class="olm-link olm-webinar" data-action="webinar" data-id="' + stage.webinar + '">'
        + esc(webinar.title) + '</button>' + (webinar.extra ? '<small class="olm-muted">Сверх плана</small>' : '')
        : '<span class="olm-muted">Свободно</span>';
      const work = stage ? '<strong class="olm-phase">' + STEPS[stage.kind][0] + '</strong><small>' + STEPS[stage.kind][1] + '</small>'
        + (stage.originalDate !== date ? '<small>В исходном плане ' + shortDate(stage.originalDate) + '</small>' : '') : '—';
      const hours = '<label class="olm-hours"><input class="inp" type="text" inputmode="decimal" placeholder="—" maxlength="5"'
        + ' data-hours="' + date + '" aria-label="Часы за ' + long(date) + '" value="' + (day.hours == null ? '' : fmtHours(day.hours)) + '"> ч</label>';
      const repeat = '<button class="olm-link olm-repeat-link" type="button" data-action="focus-repeat" data-id="' + date + '">'
        + (day.repeatDone ? 'Отмечено' : '15 мин') + '</button>';
      return '<tr class="' + (stage?.doneOn ? 'is-done ' : '') + (first ? 'olm-first' : 'olm-extra-row') + '">'
        + '<td class="olm-date"><time datetime="' + date + '"><b>' + dayName(date).split(',')[0] + '</b><small>' + shortDate(date) + '</small></time></td>'
        + '<td data-label="Вебинар">' + title + (first ? movedMarkup : '') + '</td><td data-label="Что делать">' + work + '</td>'
        + '<td class="olm-table-repeat" data-label="Повторение">' + (first ? repeat : '') + '</td>'
        + '<td class="olm-table-hours" data-label="Факт часов">' + (first ? hours : '') + '</td>'
        + '<td class="olm-check-cell" data-label="Выполнено">' + (stage ? '<input type="checkbox" data-stage="' + id
          + '" aria-label="' + esc(STEPS[stage.kind][0] + ' · ' + webinar.title + ' · ' + shortDate(date)) + '"' + (stage.doneOn ? ' checked' : '') + '>' : '—') + '</td></tr>';
    }).join('');
  }

  function drawWeekBody(details, monday) {
    const {dates} = weekInfo(monday);
    const review = state.data.reviews[monday] || {};
    const marker = dates.includes(NEW_PLAN);
    const body = $('.olm-week-body', details);
    body.innerHTML = '<section><h3 class="olm-section-label">Повторение · 15 минут</h3>'
      + '<div class="olm-repeats" style="--olm-days:' + dates.length + '">' + dates.map(repeatCard).join('') + '</div></section>'
      + '<section><div class="olm-heading olm-work-title"><h3>Основная работа</h3><div class="olm-actions">'
      + action('add-webinar','Запланировать','data-id="' + monday + '"')
      + action('add-extra','+ Сверх плана','data-id="' + monday + '"') + '</div></div>'
      + '<table class="olm-table"><thead><tr><th>Дата</th><th>Вебинар</th><th>Что делать</th><th>Повторение</th>'
      + '<th>Факт часов</th><th>Выполнено</th></tr></thead><tbody>'
      + dates.map(date => (marker && date === NEW_PLAN ? '<tr class="olm-plan-start"><th colspan="6">Новый план · Физтех и Росатом</th></tr>' : '')
        + workRows(date)).join('') + '</tbody></table></section>'
      + '<section class="olm-review"><h3 class="olm-section-label">Итоги недели</h3>'
      + '<div class="olm-week-totals">' + weekTotals(monday) + '</div>'
      + '<div class="olm-review-fields"><div><h4>Топ-3 ошибки</h4>'
      + [0, 1, 2].map(i => '<label class="olm-error"><span>' + (i + 1) + '</span><input class="inp" data-review="error-' + i
        + '" data-week="' + monday + '" aria-label="Ошибка ' + (i + 1) + '" maxlength="500" value="' + esc(review.errors?.[i] || '') + '"></label>').join('')
      + '</div><label>Задачи для возврата<textarea class="inp" data-review="tasks" data-week="' + monday
      + '" rows="3" maxlength="2000">' + esc(review.tasks || '') + '</textarea></label>'
      + '<label>Комментарий<textarea class="inp" data-review="comment" data-week="' + monday
      + '" rows="3" maxlength="2000">' + esc(review.comment || '') + '</textarea></label></div></section>';
  }

  function drawArchive() {
    const section = place('olm-archive');
    const archive = Object.entries(state.data.webinars).filter(([id, webinar]) => webinar.archive
      || webinar.homework === 'pending' && stageEntries(id).some(([, stage]) => stage.originalDate < NEW_PLAN));
    section.hidden = !archive.length;
    section.innerHTML = '<div class="olm-heading"><h2>ДЗ из архива</h2></div><ul class="olm-archive-list">'
      + archive.map(([id, item]) => '<li>' + action('webinar', esc(item.title), 'data-id="' + id + '"') + '</li>').join('') + '</ul>';
  }

  function drawStorage() {
    const section = place('olm-storage');
    section.hidden = false;
    const dirty = Object.keys(state.pending).length;
    const status = !state.localOK ? 'Браузер не сохранил изменения. Сделай резервную копию JSON.'
      : state.localError || (dirty ? 'Сохранено в этом браузере. Есть изменения для синхронизации.' : 'Данные доступны в этом браузере.');
    section.innerHTML = '<div class="olm-heading"><div><h2>Хранение данных</h2><p class="olm-muted" role="status">'
      + esc(state.syncMessage ? status + ' ' + state.syncMessage : status) + '</p></div><div class="olm-actions">'
      + action('export','Экспорт JSON') + action('import','Импорт JSON',state.syncing ? ' disabled' : '')
      + action('sync','Синхронизировать', !GH.token || !dirty || state.loading || state.syncing ? ' disabled' : '')
      + '</div></div><p class="olm-muted">Синхронизация записывает изменения в публичный репозиторий GitHub.'
      + (GH.token ? '' : ' Подключить ключ можно во вкладке <a href="#mark">«Трекер»</a>.') + '</p>';
    drawConflicts();
  }

  function displayValue(change, value) {
    if (value === undefined || value === null || value === '') return 'Пусто';
    if (change.field === 'hours') return fmtHours(value) + ' ч';
    if (change.field === 'study') return STATUS.study[value.status] + (value.date ? ' · ' + shortDate(value.date) : '');
    if (change.field === 'homework') return STATUS.homework[value];
    if (change.field === 'schedule') return long(value.date) + ' · переносов ' + value.moves.length;
    if (typeof value === 'boolean') return value ? 'Да' : 'Нет';
    return Array.isArray(value) ? value.join(' / ') : String(value);
  }

  function conflictLabel(c) {
    const labels = {hours:'Часы', repeatTopic:'Тема повторения', repeatDone:'Повторение', date:'Дата', title:'Название',
      study:'Изучение', homework:'ДЗ', doneOn:'Выполнение', schedule:'Плановая дата', errors:'Ошибки',
      tasks:'Задачи для возврата', comment:'Комментарий', extra:'Сверх плана', hidden:'Скрыто', originalDate:'Исходная дата'};
    const record = own(state.data[c.section], c.id);
    const entity = record?.title || own(state.data.webinars, record?.webinar)?.title
      || (validDate(c.id) ? long(c.id) : c.id);
    return esc(entity + ' · ' + (labels[c.field] || c.field));
  }

  function drawConflicts() {
    const section = place('olm-conflicts');
    const remote = syncConflicts(state.base, state.pending);
    const imported = Object.entries(state.imports);
    section.hidden = !remote.length && !imported.length;
    const line = ([key, change], source) => '<li><strong>' + conflictLabel(change) + '</strong>'
      + '<div><span>В браузере</span> ' + esc(displayValue(change, getField(state.data, change))) + '</div>'
      + '<div><span>' + (source === 'remote' ? 'На GitHub' : 'В файле') + '</span> '
      + esc(displayValue(change, source === 'remote' ? getField(state.base, change) : change.value)) + '</div>'
      + '<div class="olm-actions">' + action('resolve','Оставить в браузере','data-key="' + key + '" data-source="' + source + '"')
      + action('resolve', source === 'remote' ? 'Взять с GitHub' : 'Взять из файла',
        'data-key="' + key + '" data-source="' + source + '" data-accept') + '</div></li>';
    section.innerHTML = '<div class="olm-heading"><h2>Расхождения в данных</h2></div><ul class="olm-conflicts-list">'
      + remote.map(item => line(item, 'remote')).join('') + imported.map(item => line(item, 'file')).join('') + '</ul>';
  }

  function resolve(button) {
    const key = button.dataset.key, accept = button.hasAttribute('data-accept');
    if (button.dataset.source === 'file') {
      const change = state.imports[key];
      if (accept) edit([change]);
      delete state.imports[key];
    } else {
      const change = state.pending[key];
      if (accept) delete state.pending[key];
      else state.pending[key] = {...change, before:getField(state.base, change)};
    }
    useBase(state.base);
    draw();
  }

  function openDialog(title, contents, submit) {
    const dialog = place('olm-dialog');
    dialog.innerHTML = '<header class="olm-heading"><h2 id="olm-dialog-title">' + esc(title) + '</h2>'
      + action('close', '×', 'aria-label="Закрыть"') + '</header>' + contents
      + '<p class="olm-dialog-error" role="alert"></p>';
    dialog.onsubmit = event => {
      event.preventDefault();
      try {
        submit(new FormData(event.target), event.target.dataset.form);
        dialog.close();
        draw();
      } catch (error) {
        $('.olm-dialog-error', dialog).textContent = error.message;
      }
    };
    if (!dialog.open) dialog.showModal();
  }

  const saveButton = label => '<button class="btn btn--primary" type="submit">' + label + '</button>';
  const textField = (name, value = '', required = false) => '<input class="inp" name="' + name + '" value="' + esc(value)
    + '" maxlength="200"' + (required ? ' required' : '') + '>';
  const dateField = (name, date, {min = START, max = END, required = true} = {}) => '<input class="inp" type="date" name="' + name
    + '" value="' + (date || '') + '"' + (min ? ' min="' + min + '"' : '') + (max ? ' max="' + max + '"' : '') + (required ? ' required' : '') + '>';
  const selectStatus = (name, current) => '<select class="inp" name="' + name + '">'
    + Object.entries(STATUS[name]).map(([value, label]) => '<option value="' + value + '"' + (value === current ? ' selected' : '')
      + '>' + label + '</option>').join('') + '</select>';
  const newId = () => 'o-' + (crypto.randomUUID?.() || [...crypto.getRandomValues(new Uint32Array(4))].join('-'));
  const editDate = () => clampDate(TODAY);

  function showNewWebinar(monday, extra) {
    const week = weekInfo(monday);
    const date = TODAY >= week.from && TODAY <= week.to ? TODAY : week.from;
    openDialog(extra ? 'Сверхплановый вебинар' : 'Запланировать вебинар',
      '<form class="olm-form"><label>Название' + textField('title', '', true) + '</label>'
      + '<div class="olm-form-cols"><label>Первый день' + dateField('date', date) + '</label>'
      + '<label>Формат<select class="inp" name="duration"><option value="two">2 дня</option>'
      + '<option value="one">1 день</option></select></label></div><div class="olm-actions">'
      + saveButton('Добавить') + '</div></form>', form => {
        const date = form.get('date');
        const stages = form.get('duration') === 'two' ? ['day1', 'day2'] : ['one'];
        if (!validPlanDate(addD(date, stages.length - 1))) throw new Error('Последний этап должен быть не позже 14 марта.');
        const id = newId();
        const updates = fields('webinars', id, {title:form.get('title').trim(), study:{status:'unknown',date:null}, homework:'unknown', extra});
        stages.forEach((kind, i) => {
          const day = addD(date, i);
          updates.push(...fields('stages', id + '-' + kind, {webinar:id, kind, originalDate:day, schedule:{date:day,moves:[]}}));
        });
        state.open.add(mondayOf(date));
        edit(updates);
      });
  }

  function shift(stage, date) {
    const original = stage.schedule.date;
    return original === date ? stage.schedule
      : {date, moves:[...stage.schedule.moves, {from:original, to:date, on:TODAY}]};
  }

  function showWebinar(id) {
    const webinar = own(state.data.webinars, id);
    const entries = stageEntries(id);
    const unfinished = entries.filter(([, stage]) => !stage.doneOn)
      .sort(([, a], [, b]) => a.schedule.date.localeCompare(b.schedule.date));
    const history = entries.map(([stageId, stage]) => {
      const step = STEPS[stage.kind];
      const moves = stage.schedule.moves.map(move => '<li>' + shortDate(move.from) + ' → '
        + shortDate(move.to) + ' · изменено ' + shortDate(move.on) + '</li>').join('');
      return '<div class="olm-stage' + (stage.doneOn ? ' is-done' : '') + '"><div><strong class="olm-phase">'
        + step[0] + '</strong><p>' + step[1] + '</p><p class="olm-muted">Исходный план · ' + long(stage.originalDate)
        + '<br>Текущая дата · ' + long(stage.schedule.date)
        + (stage.doneOn ? '<br>Выполнено · ' + long(stage.doneOn) : '') + '</p>'
        + (moves ? '<ul class="olm-moves">' + moves + '</ul>' : '') + '</div>'
        + (!stage.doneOn ? '<form class="olm-move-form" data-form="' + stageId + '"><label>Новая дата'
          + dateField('date', stage.schedule.date) + '</label>' + saveButton('Перенести этап') + '</form>' : '') + '</div>';
    }).join('');
    const fast = entries.length > 1 && entries.some(([, stage]) => !stage.doneOn) && TODAY >= START
      ? '<form class="olm-move-form olm-fast" data-form="fast"><label>Дата завершения'
        + dateField('date', editDate(), {max:editDate()}) + '</label>' + saveButton('Закрыть этапы и ДЗ за день') + '</form>' : '';
    const moveAll = unfinished.length > 1
      ? '<form class="olm-move-form olm-fast" data-form="move-webinar"><label>Новая дата начала'
        + dateField('date', unfinished[0][1].schedule.date) + '</label>' + saveButton('Перенести незавершённые этапы') + '</form>' : '';
    const studyDate = webinar.study.date || editDate();
    openDialog(webinar.title, '<form class="olm-form" data-form="statuses"><div class="olm-form-cols">'
      + '<label>Изучение' + selectStatus('study', webinar.study.status) + '</label><label>Разбор ДЗ'
      + selectStatus('homework', webinar.homework || 'unknown') + '</label></div>'
      + '<label>Дата изучения' + dateField('studyDate', studyDate, {max:editDate(), required:false}) + '</label>'
      + '<div class="olm-actions">' + saveButton('Сохранить статусы') + '</div></form>'
      + (entries.length ? '<h3 class="olm-section-label">Этапы прохождения</h3>' + history : '') + moveAll + fast, (form, mode) => {
        if (mode === 'statuses') {
          const status = form.get('study');
          const date = status === 'done' ? form.get('studyDate') : null;
          if (status === 'done' && !validPlanDate(date)) throw new Error('Укажи дату изучения темы.');
          edit(fields('webinars', id, {study:{status, date}, homework:form.get('homework')}));
        } else if (mode === 'fast') {
          const date = form.get('date');
          const updates = fields('webinars', id, {study:{status:'done', date}, homework:'done'});
          for (const [stageId, stage] of unfinished) {
            updates.push(...fields('stages', stageId, {schedule:shift(stage, date), doneOn:date}));
          }
          state.open.add(mondayOf(date));
          edit(updates);
        } else if (mode === 'move-webinar') {
          const date = form.get('date');
          const first = unfinished[0][1].schedule.date;
          const updates = unfinished.map(([stageId, stage]) => {
            const nextDate = addD(date, daysIn(first, stage.schedule.date) - 1);
            if (!validPlanDate(nextDate)) throw new Error('Последний этап должен быть не позже 14 марта.');
            return makeChange('stages', stageId, 'schedule', shift(stage, nextDate));
          });
          edit(updates);
          state.open.add(mondayOf(date));
        } else {
          const stage = own(state.data.stages, mode);
          const date = form.get('date');
          edit([makeChange('stages', mode, 'schedule', shift(stage, date))]);
          state.open.add(mondayOf(date));
        }
      });
  }

  function editEvents() {
    const entries = Object.entries(state.data.olympiads).sort(([, a], [, b]) => a.date.localeCompare(b.date));
    const row = (id, item = {}) => '<div class="olm-form-cols olm-event-form"><label>Название'
      + textField(id + '-title', item.title, id !== '_new') + '</label><label>Дата'
      + dateField(id + '-date', item.date, {min:null, max:null, required:id !== '_new'}) + '</label>'
      + (id === '_new' ? '' : '<label class="olm-check"><input type="checkbox" name="' + id + '-hidden"'
        + (item.hidden ? ' checked' : '') + '> Скрыть</label>') + '</div>';
    openDialog('Календарь олимпиад', '<form class="olm-form">' + entries.map(([id, item]) => row(id, item)).join('')
      + '<h3 class="olm-section-label">Добавить олимпиаду</h3>' + row('_new')
      + '<div class="olm-actions">' + saveButton('Сохранить даты') + '</div></form>', form => {
        const updates = entries.flatMap(([id]) => fields('olympiads', id, {
          title:form.get(id + '-title').trim(), date:form.get(id + '-date'), hidden:form.has(id + '-hidden')
        }));
        const title = form.get('_new-title').trim(), date = form.get('_new-date');
        if (title || date) {
          if (!title || !date) throw new Error('Для новой олимпиады нужны и название, и дата.');
          updates.push(...fields('olympiads', newId(), {title, date}));
        }
        edit(updates);
      });
  }

  function handleAction(event) {
    const button = event.target.closest('button[data-action]');
    if (!button || !state.data) return;
    const {action:cmd, value, id} = button.dataset;
    switch (cmd) {
      case 'period': state.period = value; drawOverview(true); break;
      case 'mode': state.mode = value; drawOverview(); break;
      case 'next': navigateChart(1); break;
      case 'previous': navigateChart(-1); break;
      case 'extend':
        state.extended = !state.extended;
        drawOverview(true); drawEvents(); break;
      case 'event': {
        const date = state.data.olympiads[id].date;
        state.extended ||= date > MAIN_END;
        state.period = 'all';
        state.selected = date;
        drawOverview(true); drawEvents();
        place('olm-title').scrollIntoView({block:'start'});
        break;
      }
      case 'focus-repeat': place('olm-topic-' + id).focus(); break;
      case 'add-webinar': showNewWebinar(id, false); break;
      case 'add-extra': showNewWebinar(id, true); break;
      case 'webinar': showWebinar(id); break;
      case 'edit-events': editEvents(); break;
      case 'close': place('olm-dialog').close(); break;
      case 'sync': sync(); break;
      case 'export': exportData(); break;
      case 'import': place('olm-file').click(); break;
      case 'resolve': resolve(button); break;
    }
  }

  function handleChange(event) {
    const input = event.target;
    const {hours, repeat, stage} = input.dataset;
    if (hours) {
      const raw = input.value.trim();
      const value = raw === '' ? null : Number(raw.replace(',', '.'));
      if ((raw && !/^\d{1,2}(?:[.,]\d{1,2})?$/.test(raw)) || !hourValue(value)) {
        const old = state.data.days[hours]?.hours;
        input.value = old == null ? '' : fmtHours(old);
        toast('Введи от 0 до 24 часов. Например, 5,25.');
        return;
      }
      edit([makeChange('days', hours, 'hours', value)]);
      input.value = value == null ? '' : fmtHours(value);
      drawOverview();
      refreshWeek(hours);
    } else if (repeat) {
      edit([makeChange('days', repeat, 'repeatDone', input.checked)]);
      input.closest('.olm-repeat').classList.toggle('is-done', input.checked);
      const link = place('olm-weeks').querySelector('[data-action="focus-repeat"][data-id="' + repeat + '"]');
      if (link) link.textContent = input.checked ? 'Отмечено' : '15 мин';
    } else if (stage) {
      const date = state.data.stages[stage].schedule.date;
      const doneOn = input.checked ? (date > TODAY ? editDate() : date) : null;
      edit([makeChange('stages', stage, 'doneOn', doneOn)]);
      input.closest('tr').classList.toggle('is-done', input.checked);
    }
  }

  function handleText(event) {
    const input = event.target;
    const {topic, review, week} = input.dataset;
    if (topic) edit([makeChange('days', topic, 'repeatTopic', input.value)]);
    if (!review) return;
    if (review.startsWith('error-')) {
      const errors = Array.from({length:3}, (_, i) => state.data.reviews[week]?.errors?.[i] || '');
      errors[Number(review.at(-1))] = input.value;
      edit([makeChange('reviews', week, 'errors', errors)]);
    } else edit([makeChange('reviews', week, review, input.value)]);
  }

  function draw() {
    drawOverview();
    drawEvents();
    drawWeeks();
    drawArchive();
    drawStorage();
  }

  function render() {
    if (state.initialized) {
      if (!state.data) return;
      if (state.today !== TODAY) {
        const previous = mondayOf(state.today);
        const current = mondayOf(TODAY);
        if (previous !== current && state.open.delete(previous)) state.open.add(current);
        state.today = TODAY;
        draw();
      } else drawStorage();
      return;
    }
    state.initialized = true;
    state.today = TODAY;
    state.anchor = clampDate(TODAY);
    state.open.add(mondayOf(state.anchor));
    const root = place('view-olmat');
    root.addEventListener('click', handleAction);
    root.addEventListener('change', handleChange);
    root.addEventListener('input', handleText);
    root.addEventListener('keydown', event => {
      if (event.key === 'Enter' && event.target.dataset.hours) event.target.blur();
    });
    root.addEventListener('toggle', event => {
      const week = event.target.dataset.week;
      if (!week || !event.target.isConnected) return;
      if (event.target.open) {
        state.open.add(week);
        if (!$('.olm-week-body', event.target).childElementCount) drawWeekBody(event.target, week);
      } else state.open.delete(week);
    }, true);
    place('olm-file').onchange = event => {
      importData(event.target.files[0]);
      event.target.value = '';
    };
    new ResizeObserver(() => {
      const scroller = $('.olm-scroll', root);
      if (state.data && scroller?.clientWidth) drawPlot(...chartRange(), scroller.scrollLeft);
    }).observe(place('olm-chart'));
    load();
  }

  return {render};
})();
