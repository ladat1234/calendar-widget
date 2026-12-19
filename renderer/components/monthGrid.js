window.MonthGrid = {
  render(daysEl, weekdaysEl, { year, month, todayKey, selectedKey, eventsByDay }, onSelect) {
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
      el.className = 'day' + (c.inMonth ? '' : ' out') + (c.isToday ? ' today' : '') + (c.key === selectedKey ? ' selected' : '');
      const num = document.createElement('span');
      num.className = 'num';
      num.textContent = c.day;
      el.appendChild(num);
      const evs = eventsByDay[c.key];
      if (evs && evs.length) {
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
