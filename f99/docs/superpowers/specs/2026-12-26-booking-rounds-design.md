# Booking rounds ("รอบจอง") - design

Owner, 2026-12-26: one website, many booking rounds, never two at the same time.

- Sheet `Rounds` (created on the first save): one row per round. `Products` / `Gift Rules` hold `{open, close}` id lists, `Targets` holds `[[name, goal]]`; blank = keep what is open / the goals in use.
- The current round is `Settings.CurrentRoundId`; its dates, name and bar text are also written to the old four Settings keys, so checkout, countdown and reports keep reading the same place.
- Switching has no time trigger: the first page load, checkout or visit to the rounds page after the start time does it, under the script lock. Settings (`CurrentRoundId` last) are written at the end, so a failure half way is simply repeated.
- On a switch the outgoing round keeps the products, gift rules and goals it really used; that is what old reports and "copy" read.
- Only statuses, goals and Settings change. Stock, orders, prices, banners, coupons and discounts are never touched.
- Rejected: a time trigger (needs an extra permission on every shop), a round column on every product (columns grow for ever), two rounds at once (owner does not need it).
