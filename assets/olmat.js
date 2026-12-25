'use strict';

const Olmat = (() => {
  const START = '2026-12-24';
  // First publication date used by the saved checkbox IDs for repeated tasks.
  const REVIEW_ID_START = '2026-12-25';
  const FILE = 'data/olmat.json';
  const PREVIOUS_STORAGE = 'life-olmat-v1';
  const STORAGE = 'life-olmat-repeat-v1';
  const DAY_FIELDS = new Set(['egePlan', 'egeDone', 'repeatTopic', 'repeatDone']);
  const list = () => document.getElementById('olm-days');
  let started = false;
  let cachedDays = null;
  let marks = new Set();

  function readLocal(key) {
    try { return JSON.parse(localStorage.getItem(key)); }
    catch { return null; }
  }

  function savedMarks() {
    const value = readLocal(STORAGE)?.marks;
    return new Set(Array.isArray(value) ? value : []);
  }

  function saveLocal() {
    localStorage.setItem(STORAGE, JSON.stringify({days:cachedDays, marks:[...marks]}));
  }

  function studyDays(days) {
    return Object.fromEntries(Object.entries(days || {}).filter(([date]) => validStoredDate(date))
      .map(([date, day]) => [date, Object.fromEntries(Object.entries(day || {}).filter(([key]) => DAY_FIELDS.has(key)))]));
  }

  function mergeDays(previous, remote) {
    const saved = studyDays(previous?.base?.days);
    for (const [date, day] of Object.entries(studyDays(remote))) {
      saved[date] = {...saved[date], ...day};
    }
    for (const change of Object.values(previous?.pending || {})) {
      if (change?.section !== 'days' || !validStoredDate(change.id) || !DAY_FIELDS.has(change.field)) continue;
      const day = saved[change.id] ??= {};
      day[change.field] = change.value;
    }
    return saved;
  }

  function buildPlan(days) {
    const ege = [];
    const topics = [];
    const videoNotes = /(?:^|·\s*)видео[\s-]*конспект/i;
    for (const date of Object.keys(days).sort()) {
      const {egePlan, egeDone, repeatTopic, repeatDone} = days[date];
      if (Array.isArray(egePlan?.tasks) && !videoNotes.test(egePlan.section)) {
        const isRepetition = /^повторение/i.test(egePlan.section);
        const isStereometry = /стереометрия/i.test(egePlan.section);
        const label = isRepetition
          ? (isStereometry ? 'Повторение стереометрии' : 'Повторение параметров ЕГЭ')
          : (isStereometry ? 'Стереометрия ЕГЭ' : 'Параметры ЕГЭ');
        const parts = egePlan.tasks.flatMap((caption, index) => typeof caption === 'string' && !videoNotes.test(caption)
          ? [{id:'ege-' + date + '-' + index, text:caption}]
          : []);
        if (parts.length) ege.push({parts, label, done:egeDone === true});
      }
      if (typeof repeatTopic === 'string' && repeatTopic.trim()) {
        topics.push({parts:[{id:'topic-' + date, text:repeatTopic.trim()}], label:'Повторение темы', done:repeatDone === true});
      }
    }

    const egeQueue = ege.filter(item => !item.done);
    const topicQueue = topics.filter(item => !item.done);
    const count = Math.max(egeQueue.length, topicQueue.length);
    const rotation = items => [...new Map(items.map(item => [item.parts.map(part => part.text).join('\n'), item])).values()];

    function task(queue, pool, index) {
      const scheduled = queue[index];
      if (scheduled) return scheduled;
      const item = pool[(index - queue.length) % pool.length];
      const prefix = 'review-' + addD(REVIEW_ID_START, index) + '-';
      return {label:item.label, parts:item.parts.map(part => ({...part, id:prefix + part.id}))};
    }

    if (!ege.length || !topics.length) return [];
    const egePool = rotation(egeQueue.length ? egeQueue : ege);
    const topicPool = rotation(topicQueue.length ? topicQueue : topics);

    return Array.from({length:count}, (_, index) => {
      const date = addD(START, index);
      return {date, tasks:[
        task(egeQueue, egePool, index),
        task(topicQueue, topicPool, index)
      ]};
    });
  }

  function draw(days) {
    const plan = buildPlan(days);
    if (!plan.length) {
      list().innerHTML = '<p class="card olm-message">Нет заданий для повторения.</p>';
      return;
    }

    list().innerHTML = plan.map(({date, tasks}) =>
      '<section class="card olm-day"><h2><time datetime="' + date + '">' + dayName(date) + '</time></h2>'
      + tasks.map(({label, parts}) => {
        const group = parts.length > 1;
        return '<label class="olm-task' + (group ? ' olm-task--group' : '') + '"><input type="checkbox" data-task="'
          + parts.map(part => part.id).join(' ') + '"><span><span class="olm-task-kind">' + label + '</span>'
          + '<span' + (group ? ' role="list" class="olm-task-list"' : '') + '>'
          + parts.map(({id, text}) => '<span' + (group ? ' role="listitem"' : '') + ' class="olm-task-title" data-part="' + id + '">'
            + esc(text) + '</span>').join('') + '</span></span></label>';
      }).join('')
      + '</section>').join('');
    list().querySelectorAll('[data-task]').forEach(updateMark);
  }

  function updateMark(input) {
    const ids = input.dataset.task.split(' ');
    input.checked = ids.every(id => marks.has(id));
    input.indeterminate = !input.checked && ids.some(id => marks.has(id));
    input.closest('.olm-task').querySelectorAll('[data-part]').forEach(part => {
      part.classList.toggle('is-done', marks.has(part.dataset.part));
    });
  }

  async function fetchDays() {
    if (GH.token) {
      try { return (await ghRead(FILE)).data.days; }
      catch { /* The published calendar can still be read without a token. */ }
    }
    const response = await fetch(FILE, {cache:'no-store'});
    if (!response.ok) throw new Error();
    return (await response.json()).days;
  }

  async function load() {
    const previous = readLocal(PREVIOUS_STORAGE);
    let days;
    try {
      days = await fetchDays();
    } catch {
      days = readLocal(STORAGE)?.days || previous?.base?.days;
    }
    if (!days) {
      list().innerHTML = '<p class="card olm-message">Не удалось загрузить план. <button class="btn" type="button" data-retry>Повторить</button></p>';
      return;
    }
    cachedDays = mergeDays(previous, days);
    marks = savedMarks();
    draw(cachedDays);
    try { saveLocal(); } catch { /* The calendar remains available in this tab. */ }
  }

  function render() {
    if (started) return;
    started = true;
    marks = savedMarks();
    list().addEventListener('click', event => {
      if (event.target.closest('[data-retry]')) load();
    });
    list().addEventListener('change', event => {
      const input = event.target;
      if (!input.dataset.task) return;
      marks = savedMarks();
      for (const id of input.dataset.task.split(' ')) {
        if (input.checked) marks.add(id);
        else marks.delete(id);
      }
      try {
        saveLocal();
      } catch {
        marks = savedMarks();
        toast('Не удалось сохранить отметку в браузере.');
      }
      updateMark(input);
    });
    addEventListener('storage', event => {
      if (event.key !== STORAGE) return;
      marks = savedMarks();
      list().querySelectorAll('[data-task]').forEach(updateMark);
    });
    load();
  }

  return {render};
})();
