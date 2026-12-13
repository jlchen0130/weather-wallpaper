import assert from "node:assert/strict";
import test from "node:test";

import worker from "./amigurumi-theme-server-worker.js";

class MemoryR2 {
  constructor() {
    this.objects = new Map();
    this.headKeys = [];
    this.putKeys = [];
  }

  async get(key) {
    return this.objects.get(key) || null;
  }

  async head(key) {
    this.headKeys.push(key);
    return this.objects.get(key) || null;
  }

  async put(key, value, options = {}) {
    this.putKeys.push(key);
    this.objects.set(key, {
      body: value,
      httpMetadata: options.httpMetadata || {},
      customMetadata: options.customMetadata || {}
    });
  }
}

function testEnv(bucket = new MemoryR2()) {
  return {
    WALLPAPER_BUCKET: bucket,
    MANUAL_UPLOAD_TOKEN: "local-test-token"
  };
}

function executionContext() {
  const promises = [];
  return {
    promises,
    waitUntil(promise) {
      promises.push(promise);
    }
  };
}

test("R2 miss keeps the current wallpaper without generating a replacement", async () => {
  const bucket = new MemoryR2();
  const response = await worker.fetch(
    new Request("https://example.test/?city=Kaohsiung&weather=Sunny&period=Morning&character=cat&style=knitted"),
    testEnv(bucket),
    executionContext()
  );

  assert.equal(response.status, 304);
  assert.equal(response.headers.get("x-wallpaper-status"), "manual_wallpaper_missing_keep_current_wallpaper");
  assert.deepEqual(bucket.putKeys, []);
});

test("admin upload accepts a valid PNG and writes only a .png key", async () => {
  const bucket = new MemoryR2();
  const form = new FormData();
  form.set("token", "local-test-token");
  form.set("city", "Kaohsiung");
  form.set("weather", "Sunny");
  form.set("period", "Sunrise");
  form.set("character", "cat");
  form.set("style", "knitted");
  form.set("festival", "none");
  form.set("image", new Blob([
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0])
  ], { type: "image/png" }), "wallpaper.png");

  const response = await worker.fetch(
    new Request("https://example.test/admin/upload", { method: "POST", body: form }),
    testEnv(bucket),
    executionContext()
  );
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.content_type, "image/png");
  assert.equal(body.asset_kind, "manual_png");
  assert.equal(body.object_key, "wallpaper/knitted/cat/none_Kaohsiung_cat_sunrise_sunny.png");
  assert.deepEqual(bucket.putKeys, [body.object_key]);
});

test("admin upload rejects non-PNG content", async () => {
  const form = new FormData();
  form.set("token", "local-test-token");
  form.set("image", new Blob(["not a png"], { type: "image/jpeg" }), "wallpaper.jpg");

  const response = await worker.fetch(
    new Request("https://example.test/admin/upload", { method: "POST", body: form }),
    testEnv(),
    executionContext()
  );

  assert.equal(response.status, 415);
  assert.deepEqual(await response.json(), { error: "Only image/png uploads are accepted" });
});

test("admin upload rejects invalid bytes disguised as PNG", async () => {
  const bucket = new MemoryR2();
  const form = new FormData();
  form.set("token", "local-test-token");
  form.set("image", new Blob(["not a png"], { type: "image/png" }), "wallpaper.png");

  const response = await worker.fetch(
    new Request("https://example.test/admin/upload", { method: "POST", body: form }),
    testEnv(bucket),
    executionContext()
  );

  assert.equal(response.status, 415);
  assert.deepEqual(await response.json(), { error: "Uploaded file is not a valid PNG" });
  assert.deepEqual(bucket.putKeys, []);
});

test("admin upload rejects oversized requests before multipart parsing", async () => {
  const response = await worker.fetch(
    new Request("https://example.test/admin/upload", {
      method: "POST",
      headers: {
        "content-type": "multipart/form-data; boundary=oversized",
        "content-length": String(13 * 1024 * 1024)
      },
      body: "--oversized--"
    }),
    testEnv(),
    executionContext()
  );

  assert.equal(response.status, 413);
});

test("scheduled audit checks the sunrise PNG slots without creating objects", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response("offline", { status: 503 }));
  const bucket = new MemoryR2();
  const ctx = executionContext();
  await worker.scheduled({
    cron: "0 4,9,11,16,21,23 * * *",
    scheduledTime: Date.UTC(2026, 0, 1, 20, 0, 0)
  }, testEnv(bucket), ctx);
  await Promise.all(ctx.promises);

  assert.equal(bucket.headKeys.length, 20);
  assert.ok(bucket.headKeys.every((key) => key.endsWith(
    key.includes("/knitted/person/") ? "_all_day_cloudy.png" : "_sunrise_cloudy.png"
  )));
  assert.deepEqual(bucket.putKeys, []);
});

const canonicalWeathers = [
  "sunny", "partly_cloudy", "cloudy", "overcast", "light_rain", "heavy_rain",
  "typhoon", "fog", "haze", "strong_wind", "thunder_shower", "thunderstorm",
  "heatwave", "cold_wave"
];

for (const weather of canonicalWeathers) {
  test(`upload and lookup preserve the canonical ${weather} filename`, async () => {
    const bucket = new MemoryR2();
    const form = new FormData();
    form.set("token", "local-test-token");
    form.set("city", "HsinchuCounty");
    form.set("weather", weather);
    form.set("period", "morning");
    form.set("festival", "none");
    form.set("image", new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])],
      { type: "image/png" }), "wallpaper.png");
    const upload = await worker.fetch(new Request("https://example.test/admin/upload",
      { method: "POST", body: form }), testEnv(bucket), executionContext());
    const uploaded = await upload.json();
    const canonicalWeather = ["cloudy", "overcast"].includes(weather) ? "partly_cloudy" : weather;
    const period = ["cloudy", "overcast"].includes(weather) ? "morning"
      : ["light_rain"].includes(weather) ? "all_day" : "morning";
    const expected = `wallpaper/knitted/person/none_HsinchuCounty_person_${period}_${canonicalWeather}.png`;
    assert.equal(upload.status, 200);
    assert.equal(uploaded.object_key, expected);
    assert.equal(uploaded.period, period);

    // Missing festival variants must fall back to the existing basic asset.
    const response = await worker.fetch(new Request(
      `https://example.test/?city=HsinchuCounty&weather=${weather}&period=morning`),
    testEnv(bucket), executionContext());
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.weather, canonicalWeather);
    assert.equal(body.period, period);
    assert.ok(body.object_key.endsWith(`_HsinchuCounty_person_${period}_${canonicalWeather}.png`));
  });
}

test("explicit all_day and distinct city/county aliases survive upload", async () => {
  for (const [city, canonical] of [["新竹市", "HsinchuCity"], ["新竹縣", "HsinchuCounty"],
    ["嘉義市", "ChiayiCity"], ["嘉義縣", "ChiayiCounty"]]) {
    const form = new FormData();
    form.set("token", "local-test-token");
    form.set("city", city);
    form.set("weather", "light_rain");
    form.set("period", "all_day");
    form.set("festival", "none");
    form.set("image", new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])],
      { type: "image/png" }), "wallpaper.png");
    const response = await worker.fetch(new Request("https://example.test/admin/upload",
      { method: "POST", body: form }), testEnv(), executionContext());
    assert.equal(response.status, 200);
    assert.equal((await response.json()).object_key,
      `wallpaper/knitted/person/none_${canonical}_person_all_day_light_rain.png`);
  }
});

test("adverse knitted/person uploads reject all_day and torrential rain maps to heavy_rain", async () => {
  const send = async (period) => {
    const form = new FormData();
    form.set("token", "local-test-token");
    form.set("city", "嘉義縣");
    form.set("weather", "torrential_rain");
    form.set("period", period);
    form.set("festival", "none");
    form.set("image", new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])],
      { type: "image/png" }), "wallpaper.png");
    return worker.fetch(new Request("https://example.test/admin/upload",
      { method: "POST", body: form }), testEnv(), executionContext());
  };
  assert.equal((await send("all_day")).status, 400);
  const ok = await send("night");
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).object_key,
    "wallpaper/knitted/person/none_ChiayiCounty_person_midnight_heavy_rain.png");
});

test("adverse lookup prefers four-period assets and falls back to legacy all_day", async () => {
  const bucket = new MemoryR2();
  const legacyKey = "wallpaper/knitted/person/none_YunlinCounty_person_all_day_typhoon.png";
  const fourKey = "wallpaper/knitted/person/none_YunlinCounty_person_sunset_typhoon.png";
  const request = () => new Request("https://example.test/?city=YunlinCounty&weather=typhoon&period=sunset&festival=none");
  let response = await worker.fetch(request(), testEnv(bucket), executionContext());
  assert.equal(response.status, 304);
  bucket.objects.set(legacyKey, { body: new Uint8Array() });
  response = await worker.fetch(request(), testEnv(bucket), executionContext());
  assert.equal((await response.json()).object_key, legacyKey);
  bucket.objects.set(fourKey, { body: new Uint8Array() });
  response = await worker.fetch(request(), testEnv(bucket), executionContext());
  const body = await response.json();
  assert.equal(body.object_key, fourKey);
  assert.equal(body.period, "sunset");
});

test("partly cloudy lookup normalizes legacy sunrise and night to four periods", async () => {
  const bucket = new MemoryR2();
  const request = (period) => new Request(
    `https://example.test/?city=Taipei&weather=partly_cloudy&period=${period}&festival=none`);
  bucket.objects.set(
    "wallpaper/knitted/person/none_Taipei_person_morning_partly_cloudy.png",
    { body: new Uint8Array() });
  bucket.objects.set(
    "wallpaper/knitted/person/none_Taipei_person_midnight_partly_cloudy.png",
    { body: new Uint8Array() });

  let response = await worker.fetch(request("sunrise"), testEnv(bucket), executionContext());
  assert.equal((await response.json()).object_key,
    "wallpaper/knitted/person/none_Taipei_person_morning_partly_cloudy.png");
  response = await worker.fetch(request("night"), testEnv(bucket), executionContext());
  assert.equal((await response.json()).object_key,
    "wallpaper/knitted/person/none_Taipei_person_midnight_partly_cloudy.png");
});

test("knitted person cloudy aliases use the four-period partly cloudy assets", async () => {
  const bucket = new MemoryR2();
  const key = "wallpaper/knitted/person/none_Kaohsiung_person_midnight_partly_cloudy.png";
  bucket.objects.set(key, { body: new Uint8Array() });
  const response = await worker.fetch(new Request(
    "https://example.test/?city=Kaohsiung&weather=Cloudy&period=night&festival=none"),
    testEnv(bucket), executionContext());
  const body = await response.json();
  assert.equal(body.object_key, key);
  assert.equal(body.weather, "partly_cloudy");
  assert.equal(body.period, "midnight");
});

test("festival assets are preferred and basic assets are the fallback", async (t) => {
  const NativeDate = Date;
  class FestivalDate extends NativeDate {
    constructor(...args) {
      super(...(args.length ? args : ["2026-10-10T04:00:00Z"]));
    }
  }
  t.mock.method(globalThis, "Date", FestivalDate);
  const bucket = new MemoryR2();
  const baseKey = "wallpaper/knitted/person/none_Taipei_person_midnight_heavy_rain.png";
  const festivalKey = baseKey.replace("none_", "national_day_");
  bucket.objects.set(baseKey, { body: new Uint8Array() });
  const request = () => new Request("https://example.test/?city=Taipei&weather=heavy_rain&period=night");
  let response = await worker.fetch(request(), testEnv(bucket), executionContext());
  assert.equal((await response.json()).object_key, baseKey);
  bucket.objects.set(festivalKey, { body: new Uint8Array() });
  response = await worker.fetch(request(), testEnv(bucket), executionContext());
  assert.equal((await response.json()).object_key, festivalKey);
});

test("server weather codes select canonical cloudy, rain and thunder categories", async (t) => {
  for (const [id, weather] of [[800, "sunny"], [801, "partly_cloudy"], [803, "cloudy"],
    [804, "overcast"], [500, "light_rain"], [502, "heavy_rain"], [201, "thunder_shower"],
    [211, "thunderstorm"], [741, "fog"], [721, "haze"], [771, "strong_wind"]]) {
    const bucket = new MemoryR2();
    bucket.get = async (key) => {
      const expectedWeather = ["cloudy", "overcast"].includes(weather) ? "partly_cloudy" : weather;
      assert.ok(key.endsWith(`_${expectedWeather}.png`));
      if (["cloudy", "overcast"].includes(weather)) assert.ok(/_(morning|afternoon|sunset|midnight)_/.test(key));
      if (["light_rain"].includes(weather)) assert.ok(key.includes("_all_day_"));
      if (["heavy_rain", "thunder_shower", "thunderstorm", "fog", "haze", "strong_wind"].includes(weather)) {
        assert.ok(/_(morning|afternoon|sunset|midnight)_/.test(key));
      }
      return { body: new Uint8Array() };
    };
    t.mock.method(globalThis, "fetch", async () => Response.json({ weather: [{ id, main: "Clouds" }] }));
    const response = await worker.fetch(new Request(
      "https://example.test/?city=Taipei&weather=sunny&serverWeather=1"),
    { ...testEnv(bucket), OPENWEATHER_API_KEY: "local-test-key" }, executionContext());
    assert.equal(response.status, 200);
    const expectedWeather = ["cloudy", "overcast"].includes(weather) ? "partly_cloudy" : weather;
    assert.equal((await response.json()).weather, expectedWeather);
    t.mock.restoreAll();
  }
});

test("legacy other-character collections remain readable without falling back for knitted people", async () => {
  const bucket = new MemoryR2();
  bucket.objects.set("wallpaper/knitted/cat/none_Hsinchu_cat_morning_rainy.png", { body: new Uint8Array() });
  bucket.objects.set("wallpaper/knitted/person/none_Hsinchu_person_morning_rainy.png", { body: new Uint8Array() });
  const response = await worker.fetch(new Request(
    "https://example.test/?city=HsinchuCity&weather=Rainy&period=morning&character=cat"),
  testEnv(bucket), executionContext());
  assert.equal(response.status, 200);
  assert.equal((await response.json()).object_key,
    "wallpaper/knitted/cat/none_Hsinchu_cat_morning_rainy.png");
  const person = await worker.fetch(new Request(
    "https://example.test/?city=HsinchuCity&weather=Rainy&period=morning&character=person"),
  testEnv(bucket), executionContext());
  assert.equal(person.status, 304);
});

test("keyless weather drives lookups and light rain borrows the heavy rain image", async (t) => {
  const bucket = new MemoryR2();
  for (const period of ["morning", "afternoon", "sunset", "midnight"]) {
    for (const weather of ["partly_cloudy", "heavy_rain", "thunder_shower"]) {
      bucket.objects.set(`wallpaper/knitted/person/none_Yilan_person_${period}_${weather}.png`, { body: new Uint8Array() });
    }
  }
  for (const [code, expected] of [[3, "partly_cloudy"], [61, "heavy_rain"], [82, "heavy_rain"], [95, "thunder_shower"]]) {
    const requested = [];
    t.mock.method(globalThis, "fetch", async (api) => {
      requested.push(new URL(api));
      return Response.json({ current: { weather_code: code, temperature_2m: 20 } });
    });
    const response = await worker.fetch(new Request(
      "https://example.test/?city=Yilan&weather=Sunny&serverWeather=1&character=person&style=knitted"),
    testEnv(bucket), executionContext());
    assert.equal(response.status, 200);
    assert.equal((await response.json()).weather, expected);
    assert.equal(requested[0].searchParams.get("latitude"), "24.8");
    t.mock.restoreAll();
  }
});

test("weather endpoint reports live weather with rounded coordinates and survives an outage", async (t) => {
  const request = () => new Request("https://example.test/?lat=22.627312&lon=120.301435&units=metric");
  let api;
  t.mock.method(globalThis, "fetch", async (value) => {
    api = new URL(value);
    return Response.json({ current: { weather_code: 0, temperature_2m: 28 },
      daily: { temperature_2m_min: [22.2], temperature_2m_max: [29.5] } });
  });
  const live = await (await worker.fetch(request(), testEnv(), executionContext())).json();
  assert.deepEqual([live.weather, live.temp_min, live.temp_max], ["sunny", 22.2, 29.5]);
  assert.equal(api.searchParams.get("latitude"), "22.6");
  assert.equal(api.searchParams.get("longitude"), "120.3");
  t.mock.restoreAll();
  t.mock.method(globalThis, "fetch", async () => new Response("busy", { status: 429 }));
  assert.equal((await (await worker.fetch(request(), testEnv(), executionContext())).json()).weather, "cloudy");
});

test("measured rain gauges and station sky override the forecast model", async (t) => {
  const at = (km, minutesAgo = 10) => ({
    ObsTime: { DateTime: new Date(Date.now() - minutesAgo * 60000).toISOString() },
    GeoInfo: { Coordinates: [{ CoordinateName: "WGS84", StationLatitude: String(22.63 + km / 111), StationLongitude: "120.30" }] }
  });
  const gauge = (km, ten, hour = ten, age) => ({ ...at(km, age), RainfallElement: {
    Past10Min: { Precipitation: ten }, Past1hr: { Precipitation: hour } } });
  const sky = (km, Weather, age) => ({ ...at(km, age), WeatherElement: { Weather } });
  const cases = [
    ["dry gauges beat modelled rain", [gauge(1, "0.0"), gauge(2, "0.0"), gauge(3, "0.0")], [sky(5, "多雲")], 80, "partly_cloudy"],
    ["dry here, rain at the far station", [gauge(1, "0.0")], [sky(30, "陰有雨")], 80, "partly_cloudy"],
    ["dry gauges without any sky station", [gauge(1, "-98")], [], 95, "partly_cloudy"],
    ["dry gauges keep a dry forecast", [gauge(1, "0.0")], [], 0, "sunny"],
    ["clear sky", [gauge(1, "0.0")], [sky(5, "晴")], 80, "sunny"],
    ["one faulty gauge is outvoted", [gauge(1, "9.0"), gauge(2, "0.0"), gauge(3, "0.0")], [sky(5, "晴")], 0, "sunny"],
    ["a site listed twice counts once", [{ ...gauge(1, "3.0"), StationName: "A" }, { ...gauge(1, "3.0"), StationName: "A" },
      { ...gauge(2, "0.0"), StationName: "B" }, { ...gauge(3, "0.0"), StationName: "C" }], [sky(5, "晴")], 0, "sunny"],
    ["light rain missed by the model", [gauge(1, "0.5"), gauge(2, "1.0"), gauge(3, "0.0")], [sky(5, "陰")], 0, "light_rain"],
    ["heavy rain", [gauge(1, "8.0", "30.0")], [sky(5, "陰有雨")], 0, "heavy_rain"],
    ["thunder", [gauge(1, "2.0")], [sky(5, "陰有雷雨")], 0, "thunder_shower"],
    ["missing, stale and distant data fall back", [gauge(1, "-99"), gauge(2, "3.0", "3.0", 200), gauge(40, "3.0")],
      [sky(5, "-99"), sky(80, "陰有雨")], 0, "sunny"],
    ["no data at all falls back", [], [], 80, "light_rain"]
  ];
  for (const [name, gauges, stations, code, expected] of cases) {
    t.mock.method(globalThis, "fetch", async (value) => {
      const api = new URL(value);
      if (api.hostname !== "opendata.cwa.gov.tw") {
        return Response.json({ current: { weather_code: code, temperature_2m: 25 } });
      }
      assert.equal(api.searchParams.get("Authorization"), "local-test-key");
      assert.ok(!api.search.includes("22.6"));
      return Response.json({ records: { Station: api.pathname.endsWith("O-A0002-001") ? gauges : stations } });
    });
    const response = await worker.fetch(new Request("https://example.test/?lat=22.63&lon=120.30&units=metric"),
      { ...testEnv(), CWA_API_KEY: "local-test-key" }, executionContext());
    assert.equal((await response.json()).weather, expected, name);
    t.mock.restoreAll();
  }
});

test("a measurement outage falls back and never logs the key", async (t) => {
  const logs = [];
  t.mock.method(console, "log", (line) => logs.push(line));
  t.mock.method(globalThis, "fetch", async (value) => {
    if (new URL(value).hostname === "opendata.cwa.gov.tw") throw new Error(`failed: ${value}`);
    return Response.json({ current: { weather_code: 0, temperature_2m: 25 } });
  });
  const response = await worker.fetch(new Request("https://example.test/?lat=22.63&lon=120.30&units=metric"),
    { ...testEnv(), CWA_API_KEY: "local-test-key" }, executionContext());
  assert.equal((await response.json()).weather, "sunny");
  assert.ok(logs.some((line) => line.includes("cwa_exception")));
  assert.ok(!logs.join().includes("local-test-key"));
});
