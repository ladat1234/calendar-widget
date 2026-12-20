window.MonthGrid = {
  render(daysEl, weekdaysEl, { year, month, todayKey, selectedKey, eventsByDay, showEvents, hebrew }, onSelect) {
    daysEl.classList.toggle('with-events', !!showEvents);
    if (!weekdaysEl.childElementCount) {
      for (const d of Dates.DAY_SHORT) {
        const el = document.createElement('div');
        el.textContent = d;
        weekdaysEl.appendChild(el);
      }
    }
    let cells = Dates.buildMonthGrid(year, month, todayKey);
    while (cells.slice(-7).every((c) => !c.inMonth)) cells = cells.slice(0, -7);
    daysEl.replaceChildren(...cells.map((c) => {
      const el = document.createElement('div');
      el.dataset.key = c.key;
      el.className = 'day' + (c.inMonth ? '' : ' out') + (c.isToday ? ' today' : '') + (c.key === selectedKey ? ' selected' : '');
      const num = document.createElement('span');
      num.className = 'num';
      num.textContent = c.day;
      const head = document.createElement('span');
      head.className = 'head';
      head.appendChild(num);
      if (hebrew) {
        const heb = document.createElement('span');
        heb.className = 'heb';
        heb.textContent = HebrewDate.hebrewDay(Dates.keyToDate(c.key));
        head.appendChild(heb);
      }
      el.appendChild(head);
      const evs = eventsByDay[c.key];
      if (showEvents) {
        const list = document.createElement('span');
        list.className = 'chips';
        const max = evs && evs.length > 2 ? 1 : 2;
        for (const ev of (evs || []).slice(0, max)) {
          const chip = document.createElement('span');
          chip.className = 'chip';
          chip.style.setProperty('--c', ev.color);
          chip.textContent = ev.summary || '(ללא כותרת)';
          list.appendChild(chip);
        }
        if (evs && evs.length > max) {
          const more = document.createElement('span');
          more.className = 'more';
          more.textContent = `+${evs.length - max}`;
          list.appendChild(more);
        }
        el.appendChild(list);
      } else if (evs && evs.length) {
        const dots = document.createElement('span');
        dots.className = 'dots';
        for (const color of [...new Set(evs.map((e) => e.color))].slice(0, 3)) {
          const dot = document.createElement('i');
          dot.style.background = color;
          dots.appendChild(dot);
        }
        el.appendChild(dots);
      }
      el.addEventListener('click', () => onSelect(c.key));
      return el;
    }));
  },
};
