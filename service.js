// Расчёт обслуживания. Интервалы и пороги вводит только владелец машины.

// Та же дата через n месяцев; 31 января + 1 месяц = конец февраля
function addMonths(iso, months) {
  const [y, m, d] = iso.split('-').map(Number);
  const lastDay = new Date(y, m - 1 + months + 1, 0).getDate();
  return new Date(y, m - 1 + months, Math.min(d, lastDay));
}

const daysBetween = (from, to) => Math.round((to - from) / 86400000);

// item — пункт обслуживания, repairs — записи ремонта, связанные с ним.
// Возвращает состояние: bad (просрочено), warn (скоро), ok (норма), unknown (мало данных).
function serviceStatus(item, repairs, mileage, todayIso) {
  // «Делал в последний раз» — самое позднее из пункта и из записей ремонта
  const dates = [item.lastDate, ...repairs.map((r) => r.date)].filter(Boolean).sort();
  const kms = [item.lastKm, ...repairs.map((r) => r.mileage)].filter((n) => n != null);
  const lastDate = dates.at(-1);
  const lastKm = kms.length ? Math.max(...kms) : null;

  const limits = [];
  if (item.intervalKm && lastKm !== null && mileage !== null) {
    const left = lastKm + item.intervalKm - mileage;
    limits.push({ unit: 'км', left, soon: item.soonKm, used: 1 - left / item.intervalKm });
  }
  if (item.intervalMonths && lastDate) {
    const now = new Date(`${todayIso}T00:00:00`);
    const due = addMonths(lastDate, item.intervalMonths);
    const total = daysBetween(new Date(`${lastDate}T00:00:00`), due);
    const left = daysBetween(now, due);
    limits.push({ unit: 'дн.', left, soon: item.soonDays, used: 1 - left / total });
  }

  for (const limit of limits) {
    if (limit.left < 0) limit.state = 'bad';
    else if (limit.left === 0 || (limit.soon != null && limit.left <= limit.soon)) limit.state = 'warn';
    else limit.state = 'ok';
  }
  const rank = { bad: 2, warn: 1, ok: 0 };
  limits.sort((a, b) => rank[b.state] - rank[a.state] || b.used - a.used);

  return {
    state: limits[0]?.state ?? 'unknown',
    used: Math.min(1, Math.max(0, limits[0]?.used ?? 0)),
    limits, // первым идёт самое срочное
  };
}
