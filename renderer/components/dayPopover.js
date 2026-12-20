// The card that opens while the pointer rests on a day in the month grid: every event of that day with
// its details and edit / delete buttons, plus a button for a new event on that day.
window.DayPopover = (() => {
  const SHOW_DELAY = 450; // ms the pointer must rest on a day before the card opens
  const SWITCH_DELAY = 150; // moving to another day while a card is open
  const HIDE_DELAY = 250; // grace period for moving the pointer from the day onto the card
  let el = null;
  let opts = null; // { root, daysEl, ctx, getData }
  let openKey = null;
  let showTimer = null, hideTimer = null;

  function init(o) {
    opts = o;
    el = document.createElement('div');
    el.className = 'day-pop';
    el.hidden = true;
    el.addEventListener('mouseenter', () => { clearTimeout(hideTimer); clearTimeout(showTimer); });
    el.addEventListener('mouseleave', scheduleHide);
    opts.root.appendChild(el);

    opts.daysEl.addEventListener('mouseover', (e) => {
      const cell = e.target.closest('.day');
      if (cell) hover(cell.dataset.key);
    });
    opts.daysEl.addEventListener('mouseleave', () => { clearTimeout(showTimer); scheduleHide(); });
  }

  function hover(key) {
    clearTimeout(hideTimer);
    if (key === openKey) return;
    clearTimeout(showTimer);
    showTimer = setTimeout(() => show(key), openKey ? SWITCH_DELAY : SHOW_DELAY);
  }
  function scheduleHide() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(hide, HIDE_DELAY);
  }
  function hide() {
    clearTimeout(showTimer);
    clearTimeout(hideTimer);
    openKey = null;
    if (el) { el.hidden = true; el.replaceChildren(); }
  }

  function build(key) {
    const { events, todayKey, hebrew } = opts.getData(key);
    const c = opts.ctx;
    const frag = document.createDocumentFragment();
    const head = document.createElement('div');
    head.className = 'pop-head';
    const label = document.createElement('div');
    label.className = 'pop-day' + (key === todayKey ? ' is-today' : '');
    label.textContent = Dates.dayLabel(key, todayKey) + (hebrew ? ' · ' + HebrewDate.hebrewDateLabel(Dates.keyToDate(key)) : '');
    const add = document.createElement('button');
    add.className = 'icon-btn';
    add.title = 'אירוע חדש ביום זה';
    add.appendChild(EventDialog.svg('plus'));
    add.addEventListener('click', () => EventDialog.showForm({ mode: 'create', date: key }, c));
    head.append(label, add);
    frag.appendChild(head);

    if (!events.length) {
      const empty = document.createElement('div');
      empty.className = 'pop-empty';
      empty.textContent = 'אין אירועים ביום זה';
      frag.appendChild(empty);
    }
    for (const ev of events) {
      const card = EventDialog.buildCard(ev, { c, onChanged: hide });
      card.classList.add('in-pop');
      card.addEventListener('click', (e) => { if (!e.target.closest('button')) EventDialog.showDetails(ev, c); });
      frag.appendChild(card);
    }
    return frag;
  }

  function show(key) {
    if (EventDialog.isOpen()) return;
    const cell = opts.daysEl.querySelector(`.day[data-key="${key}"]`);
    if (!cell) return hide();
    openKey = key;
    el.replaceChildren(build(key));
    el.hidden = false;
    place(cell);
  }

  function place(cell) {
    const root = opts.root.getBoundingClientRect();
    const a = cell.getBoundingClientRect();
    const margin = 8, gap = 4;
    const width = Math.min(root.width - margin * 2, 320);
    el.style.width = width + 'px';
    el.style.maxHeight = '';
    const center = a.left + a.width / 2 - root.left;
    const left = Math.max(margin, Math.min(root.width - width - margin, center - width / 2));
    const below = root.bottom - a.bottom - gap - margin;
    const above = a.top - root.top - gap - margin;
    const natural = el.scrollHeight;
    const down = natural <= below || below >= above;
    const maxH = Math.max(80, down ? below : above);
    const height = Math.min(natural, maxH);
    el.style.maxHeight = maxH + 'px';
    el.style.left = left + 'px';
    el.style.top = (down ? a.bottom - root.top + gap : a.top - root.top - gap - height) + 'px';
  }

  // The grid is redrawn on every sync; keep an open card in step with it.
  function refresh() {
    if (!openKey || !el || el.hidden) return;
    if (el.contains(document.activeElement) || el.querySelector('.confirm-text')) return;
    const key = openKey;
    openKey = null;
    show(key);
  }

  return { init, hide, refresh };
})();
