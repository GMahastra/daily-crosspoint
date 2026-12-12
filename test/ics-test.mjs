// Tests for src/ics.js with Google-style and Outlook-style calendar text (no network).
import assert from 'node:assert/strict';
import { parseIcs, zonedToUtc, mapTz } from '../src/ics.js';

const TZ = 'Asia/Jakarta';
const J = (y, m, d, h = 0, mi = 0) => zonedToUtc(y, m, d, h, mi, 0, TZ);
const win = { tz: TZ, winStart: J(2026, 12, 1), winEnd: J(2026, 12, 31) };
const dates = (evs) => evs.map((e) => new Date(e.start + 7 * 3600000).toISOString().slice(0, 16).replace('T', ' '));

const google = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Google Inc//Google Calendar 70.9054//EN
BEGIN:VEVENT
DTSTART;TZID=Asia/Jakarta:20261212T090000
DTEND;TZID=Asia/Jakarta:20261212T103000
UID:single@google.com
SUMMARY:Delivery review\\, weekly
LOCATION:Ruang B
STATUS:CONFIRMED
BEGIN:VALARM
TRIGGER:-PT10M
ACTION:DISPLAY
DESCRIPTION:Reminder
END:VALARM
END:VEVENT
BEGIN:VEVENT
DTSTART;VALUE=DATE:20261213
DTEND;VALUE=DATE:20261215
UID:allday@google.com
SUMMARY:Company event (2 days)
END:VEVENT
BEGIN:VEVENT
DTSTART;TZID=Asia/Jakarta:20261102T100000
DTEND;TZID=Asia/Jakarta:20261102T110000
RRULE:FREQ=WEEKLY;BYDAY=MO,WE
EXDATE;TZID=Asia/Jakarta:20261209T100000
UID:weekly@google.com
SUMMARY:Standup
END:VEVENT
BEGIN:VEVENT
DTSTART;TZID=Asia/Jakarta:20261116T100000
DTEND;TZID=Asia/Jakarta:20261116T110000
RECURRENCE-ID;TZID=Asia/Jakarta:20261116T100000
UID:weekly@google.com
SUMMARY:Standup (moved)
END:VEVENT
BEGIN:VEVENT
DTSTART;TZID=Asia/Jakarta:20261214T150000
DTEND;TZID=Asia/Jakarta:20261214T160000
STATUS:CANCELLED
UID:cancelled@google.com
SUMMARY:Cancelled thing
END:VEVENT
END:VCALENDAR`;

const outlook = `BEGIN:VCALENDAR
PRODID:Microsoft Exchange Server 2010
VERSION:2.0
BEGIN:VEVENT
DTSTART;TZID=SE Asia Standard Time:20261215T140000
DTEND;TZID=SE Asia Standard Time:20261215T150000
SUMMARY:Outlook meeting
UID:o1
END:VEVENT
BEGIN:VEVENT
DTSTART:20261216T020000Z
DURATION:PT90M
SUMMARY:UTC meeting with 
 folded title
UID:o2
END:VEVENT
BEGIN:VEVENT
DTSTART;TZID=SE Asia Standard Time:20261201T080000
DTEND;TZID=SE Asia Standard Time:20261201T083000
RRULE:FREQ=MONTHLY;BYDAY=2TU
SUMMARY:Second Tuesday
UID:o3
END:VEVENT
BEGIN:VEVENT
DTSTART;TZID=SE Asia Standard Time:20261201T170000
DTEND;TZID=SE Asia Standard Time:20261201T173000
RRULE:FREQ=DAILY;COUNT=3
SUMMARY:Three days only
UID:o4
END:VEVENT
BEGIN:VEVENT
DTSTART;VALUE=DATE:20250120
RRULE:FREQ=YEARLY;UNTIL=20271231
SUMMARY:Birthday
UID:o5
END:VEVENT
BEGIN:VEVENT
DTSTART;VALUE=DATE:20260101
RRULE:FREQ=MONTHLY;BYMONTHDAY=-1
SUMMARY:Month end
UID:o6
END:VEVENT
BEGIN:VEVENT
DTSTART;TZID=SE Asia Standard Time:20260105T090000
DTEND;TZID=SE Asia Standard Time:20260105T093000
RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO;UNTIL=20261207T000000Z
SUMMARY:Biweekly until early December
UID:o7
END:VEVENT
END:VCALENDAR`;

// ---- Google-style ----
{
  const ev = parseIcs(google, win);
  const byTitle = (t) => ev.filter((e) => e.title === t);
  assert.deepEqual(dates(byTitle('Delivery review, weekly')), ['2026-12-12 09:00'], 'single timed event, escaped comma');
  assert.equal(byTitle('Delivery review, weekly')[0].location, 'Ruang B');
  assert.equal(ev.filter((e) => e.title === 'Reminder').length, 0, 'VALARM text ignored');
  const ad = byTitle('Company event (2 days)')[0];
  assert.ok(ad.allDay && ad.end - ad.start === 2 * 86400000, 'two-day all-day event');
  // weekly MO,WE from 2 Nov: Dec 2,7,14,16,21,23,28,30 (Dec 9 excluded, Nov 16 not in window)
  assert.deepEqual(dates(byTitle('Standup')), [
    '2026-12-02 10:00', '2026-12-07 10:00', '2026-12-14 10:00', '2026-12-16 10:00',
    '2026-12-21 10:00', '2026-12-23 10:00', '2026-12-28 10:00', '2026-12-30 10:00',
  ]);
  assert.equal(ev.filter((e) => e.title === 'Cancelled thing').length, 0, 'cancelled skipped');
}

// ---- override replaces its occurrence ----
{
  const ev = parseIcs(google, { tz: TZ, winStart: J(2026, 11, 14), winEnd: J(2026, 11, 20) });
  assert.equal(ev.filter((e) => e.title === 'Standup').length, 1, 'only Wed Nov 18 remains of the series; Mon Nov 16 replaced');
  assert.equal(ev.filter((e) => e.title === 'Standup (moved)').length, 1);
}

// ---- Outlook-style ----
{
  const ev = parseIcs(outlook, win);
  const byTitle = (t) => ev.filter((e) => e.title === t);
  assert.deepEqual(dates(byTitle('Outlook meeting')), ['2026-12-15 14:00'], 'Windows TZID mapped');
  const u = byTitle('UTC meeting with folded title')[0];
  assert.ok(u, 'folded line joined');
  assert.equal(new Date(u.start + 7 * 3600000).toISOString().slice(11, 16), '09:00', '02:00Z is 09:00 WIB');
  assert.equal(u.end - u.start, 90 * 60000, 'DURATION used');
  assert.deepEqual(dates(byTitle('Second Tuesday')), ['2026-12-08 08:00'], 'second Tuesday of December');
}
{
  // COUNT: series starts Dec 1, count 3 => Dec 1,2,3 only
  const ev = parseIcs(outlook, win).filter((e) => e.title === 'Three days only');
  assert.equal(ev.length, 3, 'COUNT=3');
}
{
  const ev = parseIcs(outlook, win);
  assert.equal(ev.filter((e) => e.title === 'Birthday').length, 0, 'birthday is 20 Jan, not in December');
  const jan = parseIcs(outlook, { tz: TZ, winStart: J(2027, 1, 1), winEnd: J(2027, 2, 1) });
  assert.equal(jan.filter((e) => e.title === 'Birthday').length, 1, 'yearly all-day within UNTIL');
  const later = parseIcs(outlook, { tz: TZ, winStart: J(2028, 1, 1), winEnd: J(2028, 2, 1) });
  assert.equal(later.filter((e) => e.title === 'Birthday').length, 0, 'after UNTIL');
  assert.equal(ev.filter((e) => e.title === 'Month end').length, 0, 'Dec 31 is outside the [Dec 1, Dec 31) window');
  const m = parseIcs(outlook, { tz: TZ, winStart: J(2026, 12, 31), winEnd: J(2027, 1, 1) });
  assert.equal(m.filter((e) => e.title === 'Month end').length, 1, 'BYMONTHDAY=-1 gives Dec 31');
  // biweekly Mondays from Jan 5: ..., Nov 23, Dec 7 (UNTIL 7 Dec 00:00Z = 07:00 WIB, so Dec 7 09:00 WIB is after it)
  const bw = ev.filter((e) => e.title === 'Biweekly until early December');
  assert.equal(bw.length, 0, 'last occurrence is before December');
  const nov = parseIcs(outlook, { tz: TZ, winStart: J(2026, 11, 1), winEnd: J(2026, 12, 1) }).filter((e) => e.title === 'Biweekly until early December');
  assert.deepEqual(dates(nov), ['2026-11-09 09:00', '2026-11-23 09:00']);
}

// ---- time zone helpers ----
assert.equal(mapTz('SE Asia Standard Time', 'X'), 'Asia/Jakarta');
assert.equal(mapTz('Nonexistent/Zone', 'Asia/Jakarta'), 'Asia/Jakarta');
assert.equal(zonedToUtc(2026, 12, 12, 9, 0, 0, 'Asia/Jakarta'), Date.UTC(2026, 11, 12, 2, 0, 0));
// DST zone sanity: New York 09:00 in July is 13:00Z, in January 14:00Z
assert.equal(zonedToUtc(2026, 7, 1, 9, 0, 0, 'America/New_York'), Date.UTC(2026, 6, 1, 13, 0, 0));
assert.equal(zonedToUtc(2026, 1, 15, 9, 0, 0, 'America/New_York'), Date.UTC(2026, 0, 15, 14, 0, 0));

console.log('ics: all assertions passed');
