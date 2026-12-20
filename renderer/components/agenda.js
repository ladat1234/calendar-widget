window.Agenda = {
  render(container, { groups, todayKey, now, selectedKey, hebrew }, onEventClick) {
    const label = (key) => Dates.dayLabel(key, todayKey) + (hebrew ? ' · ' + HebrewDate.hebrewDateLabel(Dates.keyToDate(key)) : '');
    container.replaceChildren();
    if (!groups.length) {
      if (selectedKey) {
        const h = document.createElement('h3');
        h.textContent = label(selectedKey);
        const sec = document.createElement('div');
        sec.className = 'agenda-day';
        sec.appendChild(h);
        container.appendChild(sec);
      }
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = selectedKey ? 'אין אירועים ביום זה' : 'אין אירועים קרובים';
      container.appendChild(empty);
      return;
    }
    for (const g of groups) {
      const sec = document.createElement('div');
      sec.className = 'agenda-day';
      const h = document.createElement('h3');
      h.textContent = label(g.key);
      if (g.key === todayKey) h.classList.add('is-today');
      sec.appendChild(h);
      for (const ev of g.events) {
        const row = document.createElement('div');
        row.className = 'event';
        const span = Dates.eventSpan(ev);
        if (!span.allDay && span.end < now) row.classList.add('past');
        const bar = document.createElement('span');
        bar.className = 'bar';
        bar.style.background = ev.color;
        const body = document.createElement('div');
        body.className = 'body';
        const title = document.createElement('div');
        title.className = 'title';
        title.textContent = ev.summary || '(ללא כותרת)';
        const time = document.createElement('div');
        time.className = 'time';
        time.textContent = Dates.formatEventTime(ev, g.key);
        body.append(title, time);
        row.append(bar, body);
        row.addEventListener('click', () => onEventClick(ev));
        sec.appendChild(row);
      }
      container.appendChild(sec);
    }
  },
};
