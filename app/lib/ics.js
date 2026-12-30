// Whole-day events as a calendar file (.ics) that Google Calendar, Apple Calendar and Outlook can open.
const clean = (s) => String(s || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
// The format allows 75 bytes a line. Longer ones carry on after a space.
function fold(line) {
  const out = [], enc = new TextEncoder();
  let part = "", size = 0;
  for (const c of line) { const n = enc.encode(c).length; if (size + n > 73) { out.push(part); part = " "; size = 1; } part += c; size += n; }
  return [...out, part].join("\r\n");
}
/** events: [{ id, day: "2027-01-12", title, note }] */
export function toIcs(events, now = new Date()) {
  const stamp = `${now.toISOString().slice(0, 19).replace(/[-:]/g, "")}Z`, flat = (d) => d.replace(/-/g, ""), next = (d) => new Date(Date.parse(`${d}T00:00:00Z`) + 86400e3).toISOString().slice(0, 10);
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//StockSkyline//Market events//EN", "CALSCALE:GREGORIAN",
    ...events.flatMap((e) => ["BEGIN:VEVENT", `UID:${clean(e.id)}@stockskyline`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${flat(e.day)}`, `DTEND;VALUE=DATE:${flat(next(e.day))}`, `SUMMARY:${clean(e.title)}`, ...(e.note ? [`DESCRIPTION:${clean(e.note)}`] : []), "TRANSP:TRANSPARENT", "END:VEVENT"]),
    "END:VCALENDAR", ""].map(fold).join("\r\n");
}
