// Суммы расходов. Присадка входит в топливо, но считается и отдельно.
function totals(records) {
  let fuel = 0;
  let additive = 0;
  let repair = 0;
  for (const r of records) {
    if (r.type === 'fuel') {
      fuel += (r.cost ?? 0) + (r.additivePrice ?? 0);
      additive += r.additivePrice ?? 0;
    } else if (r.type === 'repair') {
      repair += r.price ?? 0;
    }
  }
  return { fuel, additive, repair, total: fuel + repair };
}
