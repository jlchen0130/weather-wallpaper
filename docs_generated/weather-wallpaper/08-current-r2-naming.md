# Current R2 Naming Rule

All wallpaper assets are manually uploaded PNG files.

```text
wallpaper/<style>/<character>/<festival>_<city>_<character>_<period>_<weather>.png
```

Rules:

- `style`: `knitted` or `colored_pencil`.
- `character`: `person`, `cat`, `dog`, `hamster_chinchilla`, or `parrot`.
- `festival`: `none` or a normalized festival name.
- `city`: normalized city-level name such as `Kaohsiung`.
- `period`: `sunrise`, `morning`, `afternoon`, `sunset`, `night`, `midnight`, or `all_day`.
- `weather`: `sunny`, `partly_cloudy`, `cloudy`, `overcast`, `light_rain`, `heavy_rain`, `typhoon`, `fog`, `haze`, `strong_wind`, `thunder_shower`, `thunderstorm`, `heatwave`, or `cold_wave`.
- For `knitted/person`, `sunny` and `partly_cloudy` use six time periods. Severe weather (`heavy_rain`, `typhoon`, `fog`, `haze`, `strong_wind`, `thunder_shower`, `thunderstorm`, `heatwave`, `cold_wave`) uses four periods: `morning`, `afternoon`, `sunset`, and `midnight`, including festival assets. `sunrise` maps to `morning`; `night` maps to `midnight`.
- For `knitted/person`, `cloudy`, `overcast`, and `light_rain` continue to use `all_day`.
- `torrential_rain` is an input alias for `heavy_rain`, not a stored category.
- Adverse weather lookups normalize `sunrise`/`morning` → `morning`, `afternoon` → `afternoon`, `sunset` → `sunset`, and `night`/`midnight` → `midnight`. Legacy client lookups that send `all_day` use the current four-period slot. New adverse uploads using `all_day` are rejected and must select one of the four named periods.
- Transitional fallback: when a four-period adverse asset (festival or `none`) is missing, the Worker serves the legacy `<festival>_<city>_person_all_day_<weather>.png` if it still exists in R2. Legacy all_day adverse objects are kept until every city has a qualified four-period set. Upload the qualified set with `tools/Upload-AdverseFourPeriodR2.ps1` (dry run by default; `-Execute` uploads; it never deletes).
- `HsinchuCity`, `HsinchuCounty`, `ChiayiCity`, and `ChiayiCounty` are distinct city identifiers.
- Keep underscores in weather and `all_day`; do not parse filenames by fixed underscore positions.
- Extension is always `.png`.

Example:

```text
wallpaper/knitted/cat/none_Kaohsiung_cat_sunrise_sunny.png
```

The Worker validates the upload token, PNG MIME type, PNG signature and 12 MiB size limit before writing to R2. Existing matching PNG files are reused without a daily-expiration requirement.

Lookup prefers the current festival asset and falls back to the matching `none` asset when the festival asset is absent. Older non-knitted-person collections may also use their legacy `rainy`, `thunder`, and combined city/county keys; the qualified knitted-person collection never falls back to those obsolete combinations.
- With `CWA_API_KEY` set, weather is measured data from the Central Weather Administration: rain from the three nearest rain gauges (10 km), sky from the nearest station. The sources below are only the fallback.
- Fallback weather comes from OpenWeather when `OPENWEATHER_API_KEY` is set, otherwise from Open-Meteo (no key; its free tier is for non-commercial use, so set the key before the Google Play launch).
- `light_rain` lookups use the same-period `heavy_rain` image while R2 has no `light_rain` images.
