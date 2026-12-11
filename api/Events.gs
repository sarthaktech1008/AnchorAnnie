/**
 * Event rules shared by the import and (from Phase 4) the push op.
 */

/**
 * The next generated id for a year: highest NNN among ids with that year's
 * prefix, plus one; 100 when the year has none. Filling a gap never moves the
 * counter; jumping ahead moves it for good. Call inside the script lock.
 */
function events_nextId(existingIds, year) {
  const prefix = String(year) + '/';
  let max = 99;
  existingIds.forEach(function (id) {
    const m = /^(\d{4})\/(\d+)$/.exec(String(id).trim());
    if (m && m[1] === String(year)) max = Math.max(max, parseInt(m[2], 10));
  });
  return prefix + (max + 1);
}

/** total minus advance; blank when no total was entered (blank is not zero). */
function events_balance(total, advance) {
  if (total === '' || total === null || total === undefined) return '';
  return Number(total) - (advance === '' || advance === null || advance === undefined ? 0 : Number(advance));
}
