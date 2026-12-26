# Google Health

Three tools read your data from the Google Health app: `list_data_types`,
`get_health_data` and `get_daily_summary`.

- The server asks Google for read-only access to your health data. <!-- req: health, access, scopes -->
- All three tools are marked read-only to the chat app. <!-- req: health, access, tools -->

## Data types

- `list_data_types` groups the readable types by category and gives the modes of each. <!-- req: health, types, list -->
- An unknown type fails with a message that points to `list_data_types`. <!-- req: health, types, unknown -->

## Reading one type

`get_health_data` reads one type over a date range, in one of these modes:

- `raw`: each point as recorded, with the device that recorded it. <!-- req: health, data, raw: raw gives each point with its device -->
- `merged`: one set of points across all devices. <!-- req: health, data, merged: merged gives one set of points across devices -->
- `daily`: one total per day. <!-- req: health, data, daily: daily gives one total per day -->
- `total`: one total for the whole range. <!-- req: health, data, total: total gives one total for the range -->

Which one you get:

- A mode the type does not have fails, and the message names the ones it has. <!-- req: health, data, unsupported mode -->
- With `auto`, the default, a range of more than 2 days gives daily totals for a type measured over time, such as steps. <!-- req: health, data, auto, long range -->
- `auto` gives merged points in every other case, or daily totals when the type has no merged points. <!-- req: health, data, auto, otherwise -->

Exercise and sleep are sessions, with no daily totals, so `auto` always gives their merged points.

The range and the result:

- A date means the whole day in your timezone, and the `to` date is included. <!-- req: health, data, dates -->
- A date with a time is used as given, in your timezone. <!-- req: health, data, times -->
- A reversed range or an invalid date fails before anything is sent to Google. <!-- req: health, data, invalid range -->
- A sleep session belongs to the day it ends. <!-- req: health, data, sleep day -->
- A range with no data says so in a note. <!-- req: health, data, empty -->
- A large result gives a `nextPageToken`; pass it back to read the next page. <!-- req: health, data, paging -->

## Daily summary

- `get_daily_summary` covers steps, distance, exercise, sleep, resting heart rate, heart rate variability, weight and hydration for one day. <!-- req: health, summary, metrics -->
- Without a date, the day is today in your timezone. <!-- req: health, summary, today -->
- Metrics with no data are listed as missing. <!-- req: health, summary, missing -->
- A metric that fails is reported with its error, and the others still come back. <!-- req: health, summary, failures -->
- Of several weights in a day, only the latest is given. <!-- req: health, summary, weight -->
- When Google access has ended, the whole summary fails with the message to reconnect. <!-- req: health, summary, access ended -->

## Spec

- When Google denies a type, the error names the scope that the type needs. <!-- req: health, errors, scope -->
- A request that Google rate limits or answers with a server error is tried once more. <!-- req: health, errors, retry -->
- A page holds up to 500 points, or 25 for exercise and sleep. <!-- req: health, data, page size -->
- `total` covers the real length of the range, such as 23 hours on the day the clocks go forward. <!-- req: health, data, total, clock change -->
- Points are returned without Google's internal names. <!-- req: health, data, trimmed -->
- Each type names its own Google scope, which can differ from the scope of its category. <!-- req: health, types, scope -->

The list of types is kept by hand in `src/sources/google-health/catalog.ts`, because the
API has no way to list them.
