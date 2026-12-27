// Only the static preview opts into browser-side calculation.
const preview = document.documentElement.hasAttribute("data-preview");
let snapshot;
async function getUsage(params) {
  if (preview) {
    const { prepare, report } = await import("./metrics.js");
    if (!snapshot) {
      const response = await fetch("./service-usage.json");
      if (!response.ok) throw Error("Unable to load the snapshot.");
      snapshot = prepare(await response.json());
    }
    return report(snapshot, params);
  }
  const res = await fetch("/api/usage?" + params);
  if (res.status === 400) return null;
  if (!res.ok) throw Error("Start node server.mjs and open the address it prints.");
  return res.json();
}

const $ = (selector) => document.querySelector(selector);
const form = $("#filters");
const { from, to, service } = form.elements;
const number = (n) => n.toLocaleString("en-US");
const pct = (n) => (n == null ? "—" : n.toFixed(2) + "%");
const day = (date) =>
  new Date(date).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
const escapeText = (s) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
let current,
  sequence = 0;

function chart(item) {
  const points = item.daily;
  const max = Math.max(1, Math.ceil(Math.max(...points.map((x) => x.rate))));
  const x = (i) =>
    points.length === 1 ? 333 : 46 + (i * 574) / (points.length - 1);
  const y = (rate) => 166 - (150 * rate) / max;
  const color = item.alert ? "#bc421c" : "#007861";
  const ticks = [0, max / 2, max].map(
    (v) =>
      '<text y="' +
      (y(v) + 4) +
      '">' +
      v +
      '%</text><path stroke="#d7e2de" d="M46 ' +
      y(v) +
      'H620"/>',
  );
  const dots = points.map((p, i) => {
    const a = x(i),
      b = y(p.rate);
    const label =
      points.length < 6 ||
      i === 0 ||
      i === points.length - 1 ||
      (i % 7 === 0 && i < points.length - 4)
        ? '<text x="' +
          a +
          '" y="193" text-anchor="middle">' +
          day(p.date) +
          "</text>"
        : "";
    if (p.rate === null) return label;
    const prev = points[i - 1];
    const line =
      prev?.rate != null
        ? '<line stroke="' +
          color +
          '" stroke-width="3" x1="' +
          x(i - 1) +
          '" y1="' +
          y(prev.rate) +
          '" x2="' +
          a +
          '" y2="' +
          b +
          '"/>'
        : "";
    return (
      label +
      line +
      '<circle cx="' +
      a +
      '" cy="' +
      b +
      '" r="4" fill="' +
      color +
      '"><title>' +
      day(p.date) +
      " · " +
      pct(p.rate) +
      "</title></circle>"
    );
  });
  return (
    '<svg role="img" aria-label="Daily error rates, values in table below" viewBox="0 0 650 202">' +
    ticks.join("") +
    dots.join("") +
    "</svg>"
  );
}

function focus(item) {
  const name = escapeText(item.service);
  const change =
    item.change === null
      ? "Weekly comparison needs 14 consecutive days with traffic."
      : "Error rate moved from " +
        pct(item.prior) +
        " to " +
        pct(item.recent) +
        " in the last two seven-day periods.";
  const title = item.alert ? "Investigate " + name : name;
  const action = item.alert
    ? "Check deployments and latency around the first spike."
    : item.rate === null
      ? "No measurable traffic. Check the data notes or expand the dates."
      : "";
  const rows = item.daily
    .map(
      (d) =>
        "<tr><td>" +
        day(d.date) +
        "</td><td>" +
        (d.present ? number(d.requests) : "—") +
        "</td><td>" +
        (d.present ? number(d.errors) : "—") +
        "</td><td>" +
        pct(d.rate) +
        "</td><td>" +
        (d.p95 ?? "—") +
        "</td></tr>",
    )
    .join("");
  $("#focus").innerHTML =
    '<div><em class="' +
    (item.alert ? "hot" : "") +
    '">' +
    (item.alert
      ? "NEEDS ATTENTION"
      : current.list.length === 1
        ? "SERVICE DETAIL"
        : "MOST ERRORS") +
    "</em><h2>" +
    title +
    "</h2><p>" +
    change +
    "</p><p>" +
    action +
    "</p></div>" +
    "<figure><figcaption>" +
    name +
    " · Daily error rate</figcaption>" +
    chart(item) +
    "</figure>" +
    '<details id="daily"><summary>Inspect daily values for ' +
    name +
    '</summary><p>p95 is the time within which 95% of requests completed. A dash means unavailable.</p><div class="scroll"><table><thead><tr><th>Day</th><th>Requests</th><th>Errors</th><th>Error rate</th><th>p95 (ms)</th></tr></thead><tbody>' +
    rows +
    "</tbody></table></div></details>";
}

function table() {
  const list = current.list.filter((x) =>
    x.service.includes($("#find").value.trim().toLowerCase()),
  );
  $("#empty").hidden = !!list.length;
  $("#body").innerHTML = list
    .map((x) => {
      const delta =
        x.change === null
          ? "—"
          : (x.change > 0 ? "+" : "") + x.change.toFixed(2);
      const label = x.alert
        ? '<strong class="hot">Investigate</strong>'
        : x.change === null
          ? "Insufficient data"
          : "No flag";
      return (
        "<tr><td><button>" +
        escapeText(x.service) +
        "</button></td><td>" +
        (x.daily.some((d) => d.present)
          ? number(x.requests) + "</td><td>" + number(x.errors)
          : "—</td><td>—") +
        "</td><td>" +
        pct(x.rate) +
        "</td><td>" +
        delta +
        "</td><td>" +
        label +
        "</td></tr>"
      );
    })
    .join("");
}

async function load(reset = false) {
  const id = ++sequence;
  $("#results").hidden = true;
  $("#status").textContent = "Loading usage…";
  try {
    const params = reset ? new URLSearchParams() : new URLSearchParams(new FormData(form));
    const r = await getUsage(params);
    if (!r) throw Error("Check the service and dates. Start must be on or before end.");
    if (id !== sequence) return;
    current = r;
    if (reset) {
      service.length = 1;
      r.services.forEach((s) => service.add(new Option(s, s)));
      for (const field of [from, to]) {
        field.min = r.from;
        field.max = r.to;
      }
      from.value = r.from;
      to.value = r.to;
    }
    $("#status").textContent =
      (r.list.length === 1 ? r.list[0].service : "All services") +
      " · " +
      r.from +
      " to " +
      r.to +
      " · " +
      r.observed +
      " of " +
      r.expected +
      " service-days included";
    $("#metrics").innerHTML =
      "<div>Requests<b>" +
      (r.observed ? number(r.requests) : "—") +
      "</b></div><div>Errors<b>" +
      (r.observed ? number(r.errors) : "—") +
      "</b></div><div>Error rate<b>" +
      pct(r.rate) +
      "</b></div>";
    $("#quality summary").textContent =
      r.notes.length +
      " data notes · " +
      (r.expected - r.observed) +
      " service-days unavailable";
    $("#quality ul").replaceChildren(
      ...r.notes.map((x) => {
        const li = document.createElement("li");
        li.textContent = day(x.date) + " · " + x.service + " · " + x.reason;
        return li;
      }),
    );
    $("#quality").hidden = !r.notes.length;
    $("#find").value = "";
    focus(r.list[0]);
    table();
    $("#results").hidden = false;
  } catch (e) {
    if (id === sequence) $("#status").textContent = e.message;
  }
}
form.onsubmit = (e) => {
  e.preventDefault();
  load();
};
$("#reset").onclick = () => load(true);
$("#find").oninput = table;
$("#body").onclick = (e) => {
  if (e.target.tagName === "BUTTON") {
    service.value = e.target.textContent;
    form.requestSubmit();
    form.scrollIntoView();
  }
};
load(true);
