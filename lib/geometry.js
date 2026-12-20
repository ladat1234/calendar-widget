'use strict';

function snapBounds(b, wa, threshold) {
  let { x, y } = b;
  const { width, height } = b;
  if (Math.abs(x - wa.x) <= threshold) x = wa.x;
  else if (Math.abs(x + width - (wa.x + wa.width)) <= threshold) x = wa.x + wa.width - width;
  if (Math.abs(y - wa.y) <= threshold) y = wa.y;
  else if (Math.abs(y + height - (wa.y + wa.height)) <= threshold) y = wa.y + wa.height - height;
  return { x, y, width, height };
}

// Visible = at least 80×20 px of the top 40 px (the drag header) is inside some work area.
function ensureVisible(b, workAreas, defaultSize) {
  if (b) {
    for (const wa of workAreas) {
      const w = Math.min(b.x + b.width, wa.x + wa.width) - Math.max(b.x, wa.x);
      const h = Math.min(b.y + 40, wa.y + wa.height) - Math.max(b.y, wa.y);
      if (w >= 80 && h >= 20) return b;
    }
  }
  const wa = workAreas[0];
  const width = Math.min(b ? b.width : defaultSize.width, wa.width);
  const height = Math.min(b ? b.height : defaultSize.height, wa.height);
  return { x: wa.x + wa.width - width - 24, y: wa.y + 24, width, height };
}

// Compact mode: the thin bar the widget shrinks to. It sits at the top edge of the full widget, or at the
// bottom edge when the widget is in the lower half of the screen, so the month opens towards the middle.
function barBounds(full, wa, barHeight) {
  const bottom = full.y + full.height / 2 > wa.y + wa.height / 2;
  return { x: full.x, y: bottom ? full.y + full.height - barHeight : full.y, width: full.width, height: barHeight };
}

module.exports = { snapBounds, ensureVisible, barBounds };
