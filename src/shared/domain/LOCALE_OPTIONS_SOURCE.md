# Table locale options

`localeOptions.json` contains 560 language and region entries. Each entry stores its BCP 47 locale tag, language label, and country label. The empty value is reserved for the browser language setting and is not a catalog entry.

Locale formatting uses the browser's `Intl` data. Table dates use the Gregorian calendar to keep display and input aligned with stored ISO dates.
