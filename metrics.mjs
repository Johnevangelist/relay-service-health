const dayMs = 86400000;
export function dates(from, to) {
  const result = [];
  for (let t = Date.parse(from); t <= Date.parse(to); t += dayMs)
    result.push(new Date(t).toISOString().slice(0, 10));
  return result;
}

export function prepare(raw) {
  const groups = new Map(),
    notes = [],
    rows = [];
  for (const item of raw) {
    const { date, region, requests, errors, p95_ms, cost_usd } = item;
    const service = item.service.trim().toLowerCase();
    if (
      !service ||
      !region ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      dates(date, date)[0] !== date ||
      ![requests, errors].every(Number.isSafeInteger) ||
      errors < 0 ||
      requests < errors
    )
      throw Error("Invalid usage row: " + service + " " + date);
    const key = JSON.stringify([service, region, date]);
    if (!groups.has(key)) groups.set(key, new Map());
    const variants = groups.get(key);
    const row = { date, service, region, requests, errors, p95_ms, cost_usd };
    const signature = JSON.stringify(row);
    if (variants.has(signature))
      notes.push({ date, service, reason: "Duplicate copy removed" });
    variants.set(signature, row);
  }
  for (const variants of groups.values()) {
    const [row] = variants.values();
    const { service, date, p95_ms, cost_usd } = row;
    if (variants.size > 1) {
      notes.push({
        date,
        service,
        reason: variants.size + " conflicting rows withheld",
      });
      continue;
    }
    if (!Number.isFinite(p95_ms) || p95_ms < 0) {
      row.p95_ms = null;
      notes.push({ date, service, reason: "No valid p95 latency" });
    }
    if (!Number.isFinite(cost_usd) || cost_usd < 0)
      notes.push({
        date,
        service,
        reason: "Check cost (USD " + cost_usd + ")",
      });
    rows.push(row);
  }
  const services = [
    ...new Set(raw.map((x) => x.service.trim().toLowerCase())),
  ].sort();
  const days = raw.map((x) => x.date).sort();
  const calendar = dates(days[0], days.at(-1));
  for (const service of services)
    for (const date of calendar)
      if (
        !raw.some(
          (x) => x.date === date && x.service.trim().toLowerCase() === service,
        )
      )
        notes.push({ date, service, reason: "No source record" });
  return { rows, notes, services, calendar };
}

export function totals(rows) {
  const requests = rows.reduce((a, x) => a + x.requests, 0);
  const errors = rows.reduce((a, x) => a + x.errors, 0);
  return {
    requests,
    errors,
    rate: requests ? (100 * errors) / requests : null,
  };
}

function breakdown(service, rows, days) {
  const daily = days.map((date) => {
    const batch = rows.filter((x) => x.date === date);
    return {
      date,
      ...totals(batch),
      present: !!batch.length,
      p95: batch.length === 1 ? batch[0].p95_ms : null,
    };
  });
  const window = daily.slice(-14);
  const complete = window.length === 14 && window.every((x) => x.rate !== null);
  const recent = complete ? totals(window.slice(7)).rate : null;
  const prior = complete ? totals(window.slice(0, 7)).rate : null;
  const change = complete ? recent - prior : null;
  return {
    service,
    daily,
    ...totals(rows),
    recent,
    prior,
    change,
    alert: complete && change >= 0.5 && recent >= 2 * prior,
  };
}

export function report(data, params) {
  const { calendar, services, notes, rows } = data;
  const from = params.get("from") ?? calendar[0];
  const to = params.get("to") ?? calendar.at(-1);
  const service = params.get("service") || "";
  if (
    !calendar.includes(from) ||
    !calendar.includes(to) ||
    from > to ||
    (service && !services.includes(service))
  )
    return null;
  const matches = (x) =>
    x.date >= from && x.date <= to && (!service || x.service === service);
  const days = calendar.filter((date) => date >= from && date <= to);
  const selected = rows.filter(matches);
  const list = (service ? [service] : services).map((s) =>
    breakdown(
      s,
      selected.filter((x) => x.service === s),
      days,
    ),
  );
  list.sort((a, b) => Number(b.alert) - Number(a.alert) || b.errors - a.errors);
  return {
    calendar,
    services,
    from,
    to,
    notes: notes.filter(matches),
    list,
    ...totals(selected),
    expected: days.length * list.length,
    observed: list.flatMap((x) => x.daily).filter((x) => x.present).length,
  };
}
