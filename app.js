"use strict";

const DEFAULT_CITIES = [
  { name: "서울", lat: 37.5665, lon: 126.978, country: "대한민국" },
  { name: "부산", lat: 35.1796, lon: 129.0756, country: "대한민국" },
  { name: "제주", lat: 33.4996, lon: 126.5312, country: "대한민국" },
  { name: "인천", lat: 37.4563, lon: 126.7052, country: "대한민국" },
  { name: "대구", lat: 35.8714, lon: 128.6014, country: "대한민국" },
  { name: "대전", lat: 36.3504, lon: 127.3845, country: "대한민국" },
  { name: "도쿄", lat: 35.6762, lon: 139.6503, country: "일본" }
];

const STORAGE_FAVS_KEY = "skypulse_saved_cities_v1";
const STORAGE_UNIT_KEY = "skypulse_temp_unit_v1";

const state = {
  unit: localStorage.getItem(STORAGE_UNIT_KEY) === "F" ? "F" : "C",
  favorites: loadFavorites(),
  currentPlace: null, // { name, lat, lon, sourceLabel, accuracy }
  weatherData: null,
  airData: null,
  officialSources: null,
  dbMeta: null,
  history: [],
  logs: [],
  backendOnline: false,
  searchTimer: null
};

const el = {
  body: document.body,
  weatherParticles: document.getElementById("weatherParticles"),
  cityInput: document.getElementById("cityInput"),
  searchWrap: document.getElementById("searchWrap"),
  searchResults: document.getElementById("searchResults"),
  locateBtn: document.getElementById("locateBtn"),
  unitToggle: document.getElementById("unitToggle"),
  statusBanner: document.getElementById("statusBanner"),
  statusText: document.getElementById("statusText"),
  statusClose: document.getElementById("statusClose"),
  quickCitiesList: document.getElementById("quickCitiesList"),
  saveCityBtn: document.getElementById("saveCityBtn"),
  loadingState: document.getElementById("loadingState"),
  loadingMessage: document.getElementById("loadingMessage"),
  dashboard: document.getElementById("dashboard"),
  locationSourceBadge: document.getElementById("locationSourceBadge"),
  coordText: document.getElementById("coordText"),
  cityName: document.getElementById("cityName"),
  currentDateTime: document.getElementById("currentDateTime"),
  currentTemp: document.getElementById("currentTemp"),
  weatherLabel: document.getElementById("weatherLabel"),
  feelsLike: document.getElementById("feelsLike"),
  outfitTipText: document.getElementById("outfitTipText"),
  heroWeatherIcon: document.getElementById("heroWeatherIcon"),
  heroPrecip: document.getElementById("heroPrecip"),
  heroHumidity: document.getElementById("heroHumidity"),
  heroWind: document.getElementById("heroWind"),
  hourlySparklineWrap: document.getElementById("hourlySparklineWrap"),
  hourlyList: document.getElementById("hourlyList"),
  dailyList: document.getElementById("dailyList"),
  aqiBadge: document.getElementById("aqiBadge"),
  pm25Val: document.getElementById("pm25Val"),
  pm10Val: document.getElementById("pm10Val"),
  aqiBar: document.getElementById("aqiBar"),
  uvLevel: document.getElementById("uvLevel"),
  uvValue: document.getElementById("uvValue"),
  uvDesc: document.getElementById("uvDesc"),
  windDirLabel: document.getElementById("windDirLabel"),
  windSpeedVal: document.getElementById("windSpeedVal"),
  windArrow: document.getElementById("windArrow"),
  windGustDesc: document.getElementById("windGustDesc"),
  pressureState: document.getElementById("pressureState"),
  pressureVal: document.getElementById("pressureVal"),
  dewPointDesc: document.getElementById("dewPointDesc"),
  daylightDuration: document.getElementById("daylightDuration"),
  sunProgressPath: document.getElementById("sunProgressPath"),
  sunDot: document.getElementById("sunDot"),
  sunriseTime: document.getElementById("sunriseTime"),
  sunsetTime: document.getElementById("sunsetTime"),
  lastUpdated: document.getElementById("lastUpdated"),
  backendDot: document.getElementById("backendDot"),
  backendStatusLabel: document.getElementById("backendStatusLabel"),
  backendStats: document.getElementById("backendStats"),
  forceRefreshBtn: document.getElementById("forceRefreshBtn"),
  syncAllBtn: document.getElementById("syncAllBtn"),
  snapshotMetaText: document.getElementById("snapshotMetaText"),
  kmaStatusTag: document.getElementById("kmaStatusTag"),
  kmaSummary: document.getElementById("kmaSummary"),
  kmaMeta: document.getElementById("kmaMeta"),
  metnoStatusTag: document.getElementById("metnoStatusTag"),
  metnoSummary: document.getElementById("metnoSummary"),
  metnoMeta: document.getElementById("metnoMeta"),
  omStatusTag: document.getElementById("omStatusTag"),
  omSummary: document.getElementById("omSummary"),
  omMeta: document.getElementById("omMeta"),
  stationHistoryList: document.getElementById("stationHistoryList"),
  ingestionLogsList: document.getElementById("ingestionLogsList")
};

function loadFavorites() {
  try {
    const raw = localStorage.getItem(STORAGE_FAVS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveFavorites() {
  try {
    localStorage.setItem(STORAGE_FAVS_KEY, JSON.stringify(state.favorites));
  } catch {
    // Ignore storage quota errors
  }
}

function formatTemp(celsius) {
  if (celsius == null || Number.isNaN(celsius)) return "--°";
  const val = state.unit === "F" ? (celsius * 9) / 5 + 32 : celsius;
  return `${Math.round(val)}°`;
}

function formatTempNumber(celsius) {
  if (celsius == null || Number.isNaN(celsius)) return "--";
  const val = state.unit === "F" ? (celsius * 9) / 5 + 32 : celsius;
  return Math.round(val);
}

function showStatus(message) {
  el.statusText.textContent = message;
  el.statusBanner.classList.remove("hidden");
}

function hideStatus() {
  el.statusBanner.classList.add("hidden");
}

function setLoading(isLoading, message = "날씨 데이터를 불러오는 중입니다...") {
  if (isLoading) {
    el.loadingMessage.textContent = message;
    el.loadingState.classList.remove("hidden");
    el.dashboard.classList.add("hidden");
  } else {
    el.loadingState.classList.add("hidden");
    el.dashboard.classList.remove("hidden");
  }
}

function getWmoInfo(code, isDay = 1) {
  const day = Boolean(isDay);
  if (code === 0) {
    return {
      label: day ? "맑음" : "맑은 밤",
      theme: day ? "theme-clear-day" : "theme-clear-night",
      icon: day ? "sun" : "moon",
      particles: "none"
    };
  }
  if (code === 1 || code === 2) {
    return {
      label: code === 1 ? "대체로 맑음" : "구름 조금",
      theme: day ? "theme-clear-day" : "theme-clear-night",
      icon: day ? "partly-sun" : "partly-moon",
      particles: "none"
    };
  }
  if (code === 3) {
    return { label: "흐림", theme: "theme-cloudy", icon: "cloud", particles: "none" };
  }
  if (code === 45 || code === 48) {
    return { label: "안개", theme: "theme-fog", icon: "fog", particles: "none" };
  }
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    const heavy = code === 65 || code === 82;
    return {
      label: code <= 57 ? "이슬비" : heavy ? "강한 비" : "비",
      theme: "theme-rain",
      icon: "rain",
      particles: "rain"
    };
  }
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    return { label: "눈", theme: "theme-snow", icon: "snow", particles: "snow" };
  }
  if (code >= 95) {
    return { label: "뇌우", theme: "theme-storm", icon: "storm", particles: "rain" };
  }
  return { label: "구름 많음", theme: "theme-cloudy", icon: "cloud", particles: "none" };
}

function createWeatherIconSvg(type, className = "") {
  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("viewBox", "0 0 64 64");
  svg.setAttribute("fill", "none");
  if (className) svg.setAttribute("class", className);

  const add = (tag, attrs) => {
    const node = document.createElementNS(svgNS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, v);
    }
    svg.appendChild(node);
    return node;
  };

  if (type === "sun") {
    add("circle", { cx: "32", cy: "32", r: "13", fill: "#FDE047" });
    const rays = [
      [32, 6, 32, 13], [32, 51, 32, 58], [6, 32, 13, 32], [51, 32, 58, 32],
      [13.6, 13.6, 18.5, 18.5], [45.5, 45.5, 50.4, 50.4],
      [50.4, 13.6, 45.5, 18.5], [18.5, 45.5, 13.6, 50.4]
    ];
    rays.forEach(([x1, y1, x2, y2]) => {
      add("line", {
        x1, y1, x2, y2,
        stroke: "#FDE047",
        "stroke-width": "3.2",
        "stroke-linecap": "round"
      });
    });
  } else if (type === "moon") {
    add("path", {
      d: "M42 39.5A15 15 0 0 1 24.5 22a15.2 15.2 0 0 1 2.1-7.7A16 16 0 1 0 49.7 37.4 15.2 15.2 0 0 1 42 39.5Z",
      fill: "#FEF08A"
    });
    add("circle", { cx: "46", cy: "18", r: "2", fill: "#FFFFFF" });
    add("circle", { cx: "51", cy: "26", r: "1.4", fill: "#FFFFFF" });
  } else if (type === "partly-sun") {
    add("circle", { cx: "24", cy: "24", r: "10", fill: "#FDE047" });
    [[24, 8, 24, 12], [10, 24, 14, 24], [14, 14, 17, 17], [34, 14, 31, 17]].forEach(([x1, y1, x2, y2]) => {
      add("line", { x1, y1, x2, y2, stroke: "#FDE047", "stroke-width": "2.6", "stroke-linecap": "round" });
    });
    add("path", {
      d: "M21 47h24a9 9 0 0 0 1.4-17.9A12 12 0 0 0 23.2 26 9.5 9.5 0 0 0 21 47Z",
      fill: "#F8FAFC"
    });
  } else if (type === "partly-moon") {
    add("path", {
      d: "M27 27A9 9 0 0 1 17 17a9.2 9.2 0 0 1 1.2-4.6 10 10 0 1 0 13.4 13.4A9.2 9.2 0 0 1 27 27Z",
      fill: "#FEF08A"
    });
    add("path", {
      d: "M21 47h24a9 9 0 0 0 1.4-17.9A12 12 0 0 0 23.2 26 9.5 9.5 0 0 0 21 47Z",
      fill: "#E2E8F0"
    });
  } else if (type === "cloud") {
    add("path", {
      d: "M19 46h26a10 10 0 0 0 1.5-19.9 13.5 13.5 0 0 0-26-3.2A10.5 10.5 0 0 0 19 46Z",
      fill: "#F1F5F9"
    });
  } else if (type === "fog") {
    add("path", {
      d: "M20 35h24a8 8 0 0 0 1.2-15.9 11 11 0 0 0-21.2-2.4A8.5 8.5 0 0 0 20 35Z",
      fill: "#E2E8F0"
    });
    [42, 48, 54].forEach((y, i) => {
      add("line", {
        x1: i === 1 ? "12" : "16",
        y1: String(y),
        x2: i === 1 ? "52" : "48",
        y2: String(y),
        stroke: "#E2E8F0",
        "stroke-width": "3",
        "stroke-linecap": "round"
      });
    });
  } else if (type === "rain") {
    add("path", {
      d: "M19 38h26a9 9 0 0 0 1.4-17.9 12.5 12.5 0 0 0-24.1-2.8A9.5 9.5 0 0 0 19 38Z",
      fill: "#E2E8F0"
    });
    [[23, 44, 20, 53], [33, 44, 30, 55], [43, 44, 40, 53]].forEach(([x1, y1, x2, y2]) => {
      add("line", { x1, y1, x2, y2, stroke: "#7DD3FC", "stroke-width": "3.2", "stroke-linecap": "round" });
    });
  } else if (type === "snow") {
    add("path", {
      d: "M19 38h26a9 9 0 0 0 1.4-17.9 12.5 12.5 0 0 0-24.1-2.8A9.5 9.5 0 0 0 19 38Z",
      fill: "#F8FAFC"
    });
    [[22, 47], [32, 52], [42, 47], [27, 56], [38, 56]].forEach(([cx, cy]) => {
      add("circle", { cx: String(cx), cy: String(cy), r: "2.6", fill: "#FFFFFF" });
    });
  } else if (type === "storm") {
    add("path", {
      d: "M19 37h26a9 9 0 0 0 1.4-17.9 12.5 12.5 0 0 0-24.1-2.8A9.5 9.5 0 0 0 19 37Z",
      fill: "#CBD5E1"
    });
    add("polygon", { points: "34,37 25,49 32,49 29,59 41,45 34,45", fill: "#FACC15" });
  }

  return svg;
}

function updateBackdropTheme(wmoInfo) {
  el.body.className = wmoInfo.theme;
  el.weatherParticles.replaceChildren();

  if (wmoInfo.particles === "rain") {
    for (let i = 0; i < 34; i += 1) {
      const drop = document.createElement("span");
      drop.className = "particle-rain";
      drop.style.left = `${Math.random() * 100}%`;
      drop.style.animationDuration = `${0.65 + Math.random() * 0.55}s`;
      drop.style.animationDelay = `${Math.random() * -1.5}s`;
      drop.style.opacity = `${0.35 + Math.random() * 0.45}`;
      el.weatherParticles.appendChild(drop);
    }
  } else if (wmoInfo.particles === "snow") {
    for (let i = 0; i < 28; i += 1) {
      const flake = document.createElement("span");
      flake.className = "particle-snow";
      const size = 4 + Math.random() * 4;
      flake.style.width = `${size}px`;
      flake.style.height = `${size}px`;
      flake.style.left = `${Math.random() * 100}%`;
      flake.style.animationDuration = `${3.5 + Math.random() * 3.2}s`;
      flake.style.animationDelay = `${Math.random() * -4}s`;
      flake.style.opacity = `${0.45 + Math.random() * 0.45}`;
      el.weatherParticles.appendChild(flake);
    }
  }
}

function getOutfitTip(tempC, code, windMs, pm25) {
  const parts = [];
  if (tempC <= 0) parts.push("두꺼운 패딩과 목도리·장갑으로 보온에 신경 쓰세요.");
  else if (tempC <= 8) parts.push("코트나 경량 패딩, 따뜻한 니트를 추천합니다.");
  else if (tempC <= 16) parts.push("자켓이나 가디건 등 얇은 겉옷을 챙기면 좋습니다.");
  else if (tempC <= 23) parts.push("긴팔 셔츠나 가벼운 맨투맨이 적당한 날씨입니다.");
  else parts.push("통풍이 잘되는 반팔 등 가벼운 옷차림이 좋습니다.");

  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 99)) {
    parts.push("우산을 꼭 챙기세요.");
  } else if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    parts.push("눈길 미끄럼에 주의하세요.");
  } else if (pm25 != null && pm25 > 35) {
    parts.push("초미세먼지가 높아 마스크 착용을 권장합니다.");
  } else if (windMs >= 8) {
    parts.push("바람이 강해 체감 온도가 더 낮을 수 있습니다.");
  }

  return parts.join(" ");
}

function getWindDirectionLabel(deg) {
  const dirs = ["북", "북동", "동", "남동", "남", "남서", "서", "북서"];
  const idx = Math.round(((deg % 360) / 45)) % 8;
  return `${dirs[idx]}풍`;
}

function getAirQualityGrade(pm25, pm10) {
  const p25 = pm25 ?? 0;
  const p10 = pm10 ?? 0;
  if (p25 <= 15 && p10 <= 30) return { label: "좋음", cls: "aqi-good", pct: 25 };
  if (p25 <= 35 && p10 <= 80) return { label: "보통", cls: "aqi-moderate", pct: 52 };
  if (p25 <= 75 && p10 <= 150) return { label: "나쁨", cls: "aqi-bad", pct: 78 };
  return { label: "매우 나쁨", cls: "aqi-very-bad", pct: 96 };
}

function getUvInfo(uv) {
  if (uv < 3) return { level: "낮음", desc: "선크림 없이도 비교적 안전합니다." };
  if (uv < 6) return { level: "보통", desc: "장시간 야외 활동 시 자외선 차단이 좋습니다." };
  if (uv < 8) return { level: "높음", desc: "선글라스, 모자, 자외선 차단제를 권장합니다." };
  if (uv < 11) return { level: "매우 높음", desc: "한낮 직사광선을 피하는 것이 좋습니다." };
  return { level: "위험", desc: "실내 활동이나 철저한 자외선 차단이 필요합니다." };
}

function formatHourLabel(isoStr, isNow) {
  if (isNow) return "지금";
  const hour = Number(isoStr.slice(11, 13));
  if (hour === 0) return "자정";
  if (hour < 12) return `오전 ${hour}시`;
  if (hour === 12) return "오후 12시";
  return `오후 ${hour - 12}시`;
}

function formatDayLabel(isoDate, index) {
  if (index === 0) return "오늘";
  if (index === 1) return "내일";
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  const weekday = ["일", "월", "화", "수", "목", "금", "토"][dt.getDay()];
  return `${m}/${d} (${weekday})`;
}

async function reverseGeocode(lat, lon) {
  try {
    const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=ko`;
    const res = await fetch(url);
    if (!res.ok) throw new Error("reverse geocode failed");
    const data = await res.json();
    const parts = [data.city || data.principalSubdivision, data.locality]
      .filter(Boolean)
      .filter((val, idx, arr) => arr.indexOf(val) === idx);
    if (parts.length > 0) return parts.join(" ");
    if (data.countryName) return data.countryName;
  } catch {
    // Fallback below
  }
  return `위도 ${lat.toFixed(2)}, 경도 ${lon.toFixed(2)}`;
}

async function fetchWeatherBundle(lat, lon) {
  const weatherParams = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    timezone: "auto",
    wind_speed_unit: "ms",
    forecast_days: "7",
    current: [
      "temperature_2m",
      "relative_humidity_2m",
      "apparent_temperature",
      "is_day",
      "precipitation",
      "weather_code",
      "surface_pressure",
      "wind_speed_10m",
      "wind_direction_10m",
      "wind_gusts_10m"
    ].join(","),
    hourly: [
      "temperature_2m",
      "precipitation_probability",
      "weather_code",
      "is_day",
      "dew_point_2m"
    ].join(","),
    daily: [
      "weather_code",
      "temperature_2m_max",
      "temperature_2m_min",
      "sunrise",
      "sunset",
      "uv_index_max",
      "precipitation_probability_max"
    ].join(",")
  });

  const airParams = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    timezone: "auto",
    current: "pm10,pm2_5"
  });

  const [weatherRes, airRes] = await Promise.all([
    fetch(`https://api.open-meteo.com/v1/forecast?${weatherParams.toString()}`),
    fetch(`https://air-quality-api.open-meteo.com/v1/air-quality?${airParams.toString()}`).catch(() => null)
  ]);

  if (!weatherRes.ok) {
    throw new Error(`날씨 API 응답 오류 (${weatherRes.status})`);
  }

  const weatherData = await weatherRes.json();
  let airData = null;
  if (airRes && airRes.ok) {
    airData = await airRes.json();
  }
  return { weatherData, airData };
}

async function fetchBackendWeather(place, force = false) {
  const params = new URLSearchParams({
    lat: String(place.lat),
    lon: String(place.lon),
    force: force ? "1" : "0"
  });
  if (place.name) params.set("name", place.name);

  const [weatherRes, logsRes] = await Promise.all([
    fetch(`/api/weather?${params.toString()}`),
    fetch("/api/logs").catch(() => null)
  ]);

  if (!weatherRes.ok) {
    throw new Error(`백엔드 응답 오류 (${weatherRes.status})`);
  }
  const data = await weatherRes.json();
  let logs = [];
  if (logsRes && logsRes.ok) {
    const logsJson = await logsRes.json();
    logs = logsJson.logs || [];
  }
  return { data, logs };
}

async function loadLocationWeather(place, force = false) {
  state.currentPlace = place;
  setLoading(true, `${place.name}의 날씨 정보를 백엔드에서 불러오는 중입니다...`);
  renderQuickCities();

  try {
    const { data, logs } = await fetchBackendWeather(place, force);
    state.backendOnline = true;
    state.currentPlace = {
      ...place,
      name: data.station?.name || place.name,
      lat: data.station?.lat ?? place.lat,
      lon: data.station?.lon ?? place.lon
    };
    state.weatherData = data.weatherData;
    state.airData = data.airData;
    state.officialSources = data.officialSources || null;
    state.dbMeta = data.dbMeta || null;
    state.history = data.history || [];
    state.logs = logs;
    renderDashboard();
    setLoading(false);
    return;
  } catch {
    // Fallback to direct static mode when Python backend is unavailable (e.g. GitHub Pages)
    state.backendOnline = false;
  }

  try {
    const { weatherData, airData } = await fetchWeatherBundle(place.lat, place.lon);
    state.weatherData = weatherData;
    state.airData = airData;
    state.officialSources = null;
    state.dbMeta = null;
    state.history = [];
    state.logs = [];
    renderDashboard();
    setLoading(false);
  } catch (err) {
    setLoading(false);
    showStatus(`날씨 데이터를 불러오지 못했습니다: ${err.message}`);
  }
}

function renderDashboard() {
  const { weatherData, airData, currentPlace } = state;
  if (!weatherData || !currentPlace) return;

  const cur = weatherData.current;
  const daily = weatherData.daily;
  const hourly = weatherData.hourly;

  const wmo = getWmoInfo(cur.weather_code, cur.is_day);
  updateBackdropTheme(wmo);

  // Header & Hero
  el.locationSourceBadge.textContent = currentPlace.sourceLabel || "선택된 도시";
  const ns = currentPlace.lat >= 0 ? "N" : "S";
  const ew = currentPlace.lon >= 0 ? "E" : "W";
  const accText = currentPlace.accuracy ? ` (±${Math.round(currentPlace.accuracy)}m)` : "";
  el.coordText.textContent = `${Math.abs(currentPlace.lat).toFixed(3)}°${ns}, ${Math.abs(currentPlace.lon).toFixed(3)}°${ew}${accText}`;

  el.cityName.textContent = currentPlace.name;
  const nowStr = new Intl.DateTimeFormat("ko-KR", {
    timeZone: weatherData.timezone || undefined,
    month: "long",
    day: "numeric",
    weekday: "long",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date());
  el.currentDateTime.textContent = `${nowStr} · ${weatherData.timezone || "현지 시각"}`;

  el.currentTemp.textContent = formatTemp(cur.temperature_2m);
  el.weatherLabel.textContent = wmo.label;

  const todayMax = daily.temperature_2m_max?.[0];
  const todayMin = daily.temperature_2m_min?.[0];
  el.feelsLike.textContent = `체감 ${formatTemp(cur.apparent_temperature)} · 최고 ${formatTemp(todayMax)} / 최저 ${formatTemp(todayMin)}`;

  const pm25 = airData?.current?.pm2_5 ?? null;
  const pm10 = airData?.current?.pm10 ?? null;
  el.outfitTipText.textContent = getOutfitTip(cur.temperature_2m, cur.weather_code, cur.wind_speed_10m, pm25);

  el.heroWeatherIcon.replaceChildren(createWeatherIconSvg(wmo.icon));

  // Find current hour index in hourly.time
  const currentIsoHour = cur.time.slice(0, 13);
  let startIdx = hourly.time.findIndex((t) => t.startsWith(currentIsoHour));
  if (startIdx < 0) startIdx = 0;

  const currentPop = hourly.precipitation_probability?.[startIdx] ?? daily.precipitation_probability_max?.[0] ?? 0;
  el.heroPrecip.textContent = `${currentPop}%`;
  el.heroHumidity.textContent = `${Math.round(cur.relative_humidity_2m)}%`;
  el.heroWind.textContent = `${cur.wind_speed_10m.toFixed(1)} m/s`;

  // Hourly 24h + Sparkline
  renderHourly(hourly, startIdx);

  // Daily 7d
  renderDaily(daily);

  // Air Quality
  if (pm25 != null || pm10 != null) {
    const grade = getAirQualityGrade(pm25, pm10);
    el.aqiBadge.textContent = grade.label;
    el.aqiBadge.className = `aqi-pill ${grade.cls}`;
    el.pm25Val.textContent = pm25 != null ? `${Math.round(pm25)} ㎍/㎥` : "--";
    el.pm10Val.textContent = pm10 != null ? `${Math.round(pm10)} ㎍/㎥` : "--";
    el.aqiBar.style.width = `${grade.pct}%`;
  } else {
    el.aqiBadge.textContent = "정보 없음";
    el.aqiBadge.className = "aqi-pill";
    el.pm25Val.textContent = "--";
    el.pm10Val.textContent = "--";
    el.aqiBar.style.width = "0%";
  }

  // UV
  const uvMax = daily.uv_index_max?.[0] ?? 0;
  const uvInfo = getUvInfo(uvMax);
  el.uvValue.textContent = uvMax.toFixed(1);
  el.uvLevel.textContent = uvInfo.level;
  el.uvDesc.textContent = uvInfo.desc;

  // Wind
  el.windSpeedVal.textContent = `${cur.wind_speed_10m.toFixed(1)} m/s`;
  el.windDirLabel.textContent = getWindDirectionLabel(cur.wind_direction_10m);
  el.windArrow.style.transform = `rotate(${cur.wind_direction_10m}deg)`;
  el.windGustDesc.textContent = `최대 순간풍속 ${(cur.wind_gusts_10m ?? cur.wind_speed_10m).toFixed(1)} m/s`;

  // Pressure & Dew Point
  const pressure = Math.round(cur.surface_pressure);
  el.pressureVal.textContent = `${pressure} hPa`;
  el.pressureState.textContent = pressure >= 1016 ? "고기압" : pressure <= 1005 ? "저기압" : "보통";
  const dewPoint = hourly.dew_point_2m?.[startIdx];
  el.dewPointDesc.textContent = `이슬점 ${formatTemp(dewPoint)} · 강수량 ${cur.precipitation.toFixed(1)} mm`;

  // Sunrise & Sunset
  renderSunArc(daily.sunrise?.[0], daily.sunset?.[0], cur.time);

  // Favorite button state
  updateSaveButtonVisibility();

  // Last updated
  const updatedTime = new Date().toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" });
  el.lastUpdated.textContent = `마지막 업데이트: ${updatedTime}`;

  // Backend & Official Sources
  renderBackendSection();
}

function formatUtcToLocalTime(isoStr) {
  if (!isoStr) return "--";
  const dt = new Date(isoStr);
  if (Number.isNaN(dt.getTime())) return isoStr;
  return dt.toLocaleString("ko-KR", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });
}

function renderBackendSection() {
  if (!state.backendOnline) {
    el.backendDot.className = "status-dot fallback";
    el.backendStatusLabel.textContent = "정적 호스팅 모드 (로컬 SQLite 백엔드 미연결)";
    el.backendStats.textContent = "로컬 실행: python server.py";
    el.forceRefreshBtn.disabled = true;
    el.syncAllBtn.disabled = true;
    el.snapshotMetaText.textContent = "GitHub Pages 정적 모드 — 직접 API 조회 중";

    el.kmaStatusTag.textContent = "백엔드 필요";
    el.kmaStatusTag.className = "source-tag";
    el.kmaSummary.textContent = "로컬 서버 연결 시 기상청 RSS 적재";
    el.kmaMeta.textContent = "CORS 우회 및 SQLite 저장은 백엔드에서 처리";

    el.metnoStatusTag.textContent = "백엔드 필요";
    el.metnoStatusTag.className = "source-tag";
    el.metnoSummary.textContent = "로컬 서버 연결 시 MET Norway 적재";
    el.metnoMeta.textContent = "Locationforecast 2.0";

    el.omStatusTag.textContent = "직접 연동";
    el.omStatusTag.className = "source-tag active";
    const curTemp = state.weatherData?.current?.temperature_2m;
    const pm25 = state.airData?.current?.pm2_5;
    el.omSummary.textContent = `${formatTemp(curTemp)} · PM2.5 ${pm25 != null ? Math.round(pm25) : "--"} ㎍/㎥`;
    el.omMeta.textContent = "브라우저 직접 수신 (DB 미적재)";

    el.stationHistoryList.replaceChildren();
    const emptyH = document.createElement("li");
    emptyH.className = "history-item";
    emptyH.textContent = "백엔드 서버(python server.py) 연결 시 SQLite 이력이 표시됩니다.";
    el.stationHistoryList.appendChild(emptyH);

    el.ingestionLogsList.replaceChildren();
    const emptyL = document.createElement("li");
    emptyL.className = "history-item";
    emptyL.textContent = "로컬 서버에서 수집 로그를 확인할 수 있습니다.";
    el.ingestionLogsList.appendChild(emptyL);
    return;
  }

  const meta = state.dbMeta || {};
  const srcs = state.officialSources || {};

  el.backendDot.className = "status-dot online";
  el.backendStatusLabel.textContent = meta.cacheHit
    ? `SQLite 백엔드 연결됨 · DB 캐시 적재본 (#${meta.snapshotId})`
    : `SQLite 백엔드 연결됨 · 신규 수집 적재 완료 (#${meta.snapshotId})`;
  el.backendStats.textContent = `관측소 ${meta.stationsCount ?? 0}곳 · 누적 스냅샷 ${meta.snapshotsCount ?? 0}건`;
  el.forceRefreshBtn.disabled = false;
  el.syncAllBtn.disabled = false;
  el.snapshotMetaText.textContent = `스냅샷 #${meta.snapshotId} · 적재 시각 ${formatUtcToLocalTime(meta.fetchedAt)}`;

  // 1. KMA Official RSS
  const kma = srcs.kma;
  if (kma) {
    el.kmaStatusTag.textContent = "수집 완료";
    el.kmaStatusTag.className = "source-tag active";
    el.kmaSummary.textContent = `${kma.wf_kor || "--"} · ${formatTemp(kma.temp)} · 강수확률 ${kma.pop}%`;
    el.kmaMeta.textContent = `${kma.category || "국내"} (${kma.pub_date || kma.base_time})`;
  } else {
    el.kmaStatusTag.textContent = "해외/미매칭";
    el.kmaStatusTag.className = "source-tag";
    el.kmaSummary.textContent = "해외 지역 또는 기상청 코드 범위 외";
    el.kmaMeta.textContent = "MET Norway 및 Open-Meteo 데이터로 보완";
  }

  // 2. MET Norway
  const met = srcs.metNorway;
  if (met) {
    el.metnoStatusTag.textContent = "수집 완료";
    el.metnoStatusTag.className = "source-tag active";
    el.metnoSummary.textContent = `${formatTemp(met.air_temperature)} · 습도 ${Math.round(met.relative_humidity ?? 0)}% · 풍속 ${met.wind_speed ?? "--"} m/s`;
    el.metnoMeta.textContent = `심볼 ${met.symbol_code || "--"} · 기압 ${Math.round(met.air_pressure ?? 0)} hPa`;
  } else {
    el.metnoStatusTag.textContent = "응답 없음";
    el.metnoStatusTag.className = "source-tag";
    el.metnoSummary.textContent = "일시적으로 MET Norway 응답을 받지 못함";
    el.metnoMeta.textContent = "Locationforecast 2.0";
  }

  // 3. Open-Meteo
  const om = srcs.openMeteo;
  if (om) {
    el.omStatusTag.textContent = "수집 완료";
    el.omStatusTag.className = "source-tag active";
    el.omSummary.textContent = `${formatTemp(om.temp)} · PM2.5 ${om.pm25 != null ? Math.round(om.pm25) : "--"} ㎍/㎥`;
    el.omMeta.textContent = `${om.timezone || "auto"} · PM10 ${om.pm10 != null ? Math.round(om.pm10) : "--"} ㎍/㎥`;
  }

  // Station SQLite History
  el.stationHistoryList.replaceChildren();
  if (!state.history || state.history.length === 0) {
    const li = document.createElement("li");
    li.className = "history-item";
    li.textContent = "적재된 스냅샷이 없습니다.";
    el.stationHistoryList.appendChild(li);
  } else {
    state.history.forEach((h) => {
      const li = document.createElement("li");
      li.className = "history-item";
      const left = document.createElement("span");
      const kmaNote = h.kmaWfKor ? ` · 기상청 ${h.kmaWfKor}` : "";
      left.textContent = `#${h.id} ${formatTemp(h.tempC)} · 습도 ${Math.round(h.humidity ?? 0)}%${kmaNote}`;
      const right = document.createElement("small");
      right.textContent = formatUtcToLocalTime(h.fetchedAt);
      li.append(left, right);
      el.stationHistoryList.appendChild(li);
    });
  }

  // Ingestion Logs
  el.ingestionLogsList.replaceChildren();
  if (!state.logs || state.logs.length === 0) {
    const li = document.createElement("li");
    li.className = "history-item";
    li.textContent = "수집 로그가 없습니다.";
    el.ingestionLogsList.appendChild(li);
  } else {
    state.logs.slice(0, 10).forEach((log) => {
      const li = document.createElement("li");
      li.className = "history-item";
      const left = document.createElement("span");
      left.textContent = `[${log.station_name}] ${log.message}`;
      const right = document.createElement("small");
      right.textContent = `${log.duration_ms}ms · ${formatUtcToLocalTime(log.created_at)}`;
      li.append(left, right);
      el.ingestionLogsList.appendChild(li);
    });
  }
}

function renderHourly(hourly, startIdx) {
  const sliceEnd = Math.min(startIdx + 24, hourly.time.length);
  const hours = [];
  for (let i = startIdx; i < sliceEnd; i += 1) {
    hours.push({
      time: hourly.time[i],
      temp: hourly.temperature_2m[i],
      pop: hourly.precipitation_probability?.[i] ?? 0,
      code: hourly.weather_code[i],
      isDay: hourly.is_day?.[i] ?? 1,
      isNow: i === startIdx
    });
  }

  // Sparkline SVG
  el.hourlySparklineWrap.replaceChildren();
  if (hours.length > 1) {
    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    const width = 760;
    const height = 60;
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    svg.setAttribute("preserveAspectRatio", "none");

    const temps = hours.map((h) => h.temp);
    const minT = Math.min(...temps);
    const maxT = Math.max(...temps);
    const span = Math.max(maxT - minT, 1);

    const coords = hours.map((h, idx) => {
      const x = (idx / (hours.length - 1)) * (width - 20) + 10;
      const y = height - 12 - ((h.temp - minT) / span) * (height - 24);
      return [x, y];
    });

    const d = coords.map(([x, y], idx) => `${idx === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
    const areaD = `${d} L ${coords[coords.length - 1][0].toFixed(1)} ${height} L ${coords[0][0].toFixed(1)} ${height} Z`;

    const defs = document.createElementNS(svgNS, "defs");
    const grad = document.createElementNS(svgNS, "linearGradient");
    grad.setAttribute("id", "sparkGrad");
    grad.setAttribute("x1", "0");
    grad.setAttribute("y1", "0");
    grad.setAttribute("x2", "0");
    grad.setAttribute("y2", "1");
    const stop1 = document.createElementNS(svgNS, "stop");
    stop1.setAttribute("offset", "0%");
    stop1.setAttribute("stop-color", "rgba(255,255,255,0.34)");
    const stop2 = document.createElementNS(svgNS, "stop");
    stop2.setAttribute("offset", "100%");
    stop2.setAttribute("stop-color", "rgba(255,255,255,0)");
    grad.append(stop1, stop2);
    defs.appendChild(grad);
    svg.appendChild(defs);

    const area = document.createElementNS(svgNS, "path");
    area.setAttribute("d", areaD);
    area.setAttribute("fill", "url(#sparkGrad)");
    svg.appendChild(area);

    const line = document.createElementNS(svgNS, "path");
    line.setAttribute("d", d);
    line.setAttribute("fill", "none");
    line.setAttribute("stroke", "rgba(253, 224, 71, 0.9)");
    line.setAttribute("stroke-width", "2.6");
    line.setAttribute("stroke-linecap", "round");
    line.setAttribute("stroke-linejoin", "round");
    svg.appendChild(line);

    el.hourlySparklineWrap.appendChild(svg);
  }

  // Hourly items
  el.hourlyList.replaceChildren();
  hours.forEach((h) => {
    const card = document.createElement("div");
    card.className = `hour-item${h.isNow ? " is-now" : ""}`;

    const timeEl = document.createElement("span");
    timeEl.className = "hour-time";
    timeEl.textContent = formatHourLabel(h.time, h.isNow);

    const icon = createWeatherIconSvg(getWmoInfo(h.code, h.isDay).icon, "hour-icon");

    const tempEl = document.createElement("strong");
    tempEl.className = "hour-temp";
    tempEl.textContent = formatTemp(h.temp);

    const popEl = document.createElement("span");
    popEl.className = "hour-pop";
    popEl.textContent = h.pop > 0 ? `💧 ${h.pop}%` : "";

    card.append(timeEl, icon, tempEl, popEl);
    el.hourlyList.appendChild(card);
  });
}

function renderDaily(daily) {
  el.dailyList.replaceChildren();
  const mins = daily.temperature_2m_min;
  const maxs = daily.temperature_2m_max;
  const weekMin = Math.min(...mins);
  const weekMax = Math.max(...maxs);
  const totalSpan = Math.max(weekMax - weekMin, 1);

  daily.time.forEach((dateStr, idx) => {
    const li = document.createElement("li");
    li.className = "daily-row";

    const dayEl = document.createElement("span");
    dayEl.className = "daily-day";
    dayEl.textContent = formatDayLabel(dateStr, idx);

    const icon = createWeatherIconSvg(getWmoInfo(daily.weather_code[idx], 1).icon, "daily-icon");

    const popVal = daily.precipitation_probability_max?.[idx] ?? 0;
    const popEl = document.createElement("span");
    popEl.className = "daily-pop";
    popEl.textContent = popVal >= 10 ? `${popVal}%` : "-";

    const rangeWrap = document.createElement("div");
    rangeWrap.className = "temp-range-wrap";

    const minEl = document.createElement("span");
    minEl.className = "temp-min";
    minEl.textContent = `${formatTempNumber(mins[idx])}°`;

    const track = document.createElement("div");
    track.className = "range-track";
    const bar = document.createElement("div");
    bar.className = "range-bar";
    const leftPct = ((mins[idx] - weekMin) / totalSpan) * 100;
    const widthPct = Math.max(((maxs[idx] - mins[idx]) / totalSpan) * 100, 8);
    bar.style.left = `${leftPct.toFixed(1)}%`;
    bar.style.width = `${widthPct.toFixed(1)}%`;
    track.appendChild(bar);

    const maxEl = document.createElement("span");
    maxEl.className = "temp-max";
    maxEl.textContent = `${formatTempNumber(maxs[idx])}°`;

    rangeWrap.append(minEl, track, maxEl);
    li.append(dayEl, icon, popEl, rangeWrap);
    el.dailyList.appendChild(li);
  });
}

function renderSunArc(sunriseIso, sunsetIso, currentIso) {
  if (!sunriseIso || !sunsetIso) return;
  const srTime = sunriseIso.slice(11, 16);
  const ssTime = sunsetIso.slice(11, 16);
  el.sunriseTime.textContent = srTime;
  el.sunsetTime.textContent = ssTime;

  const toMinutes = (iso) => {
    const [h, m] = iso.slice(11, 16).split(":").map(Number);
    return h * 60 + m;
  };
  const srMin = toMinutes(sunriseIso);
  const ssMin = toMinutes(sunsetIso);
  const curMin = toMinutes(currentIso);

  const dayMins = Math.max(ssMin - srMin, 1);
  const hrs = Math.floor(dayMins / 60);
  const mins = dayMins % 60;
  el.daylightDuration.textContent = `낮 길이 ${hrs}시간 ${mins}분`;

  const t = Math.min(Math.max((curMin - srMin) / dayMins, 0), 1);
  // Quadratic Bezier P0(20,82), P1(130,-15), P2(240,82)
  const mt = 1 - t;
  const x = mt * mt * 20 + 2 * mt * t * 130 + t * t * 240;
  const y = mt * mt * 82 + 2 * mt * t * -15 + t * t * 82;

  el.sunDot.setAttribute("cx", x.toFixed(1));
  el.sunDot.setAttribute("cy", y.toFixed(1));

  const totalLen =
    typeof el.sunProgressPath.getTotalLength === "function"
      ? el.sunProgressPath.getTotalLength()
      : 270;
  el.sunProgressPath.style.strokeDasharray = `${totalLen.toFixed(1)}`;
  el.sunProgressPath.style.strokeDashoffset = `${(totalLen * (1 - t)).toFixed(1)}`;
}

function renderQuickCities() {
  el.quickCitiesList.replaceChildren();
  const combined = [
    ...DEFAULT_CITIES.map((c) => ({ ...c, isDefault: true })),
    ...state.favorites.map((c) => ({ ...c, isDefault: false }))
  ];

  combined.forEach((city) => {
    const btn = document.createElement("button");
    btn.type = "button";
    const isActive =
      state.currentPlace &&
      Math.abs(state.currentPlace.lat - city.lat) < 0.02 &&
      Math.abs(state.currentPlace.lon - city.lon) < 0.02;
    btn.className = `city-chip${isActive ? " active" : ""}`;

    const label = document.createElement("span");
    label.textContent = city.name;
    btn.appendChild(label);

    btn.addEventListener("click", () => {
      loadLocationWeather({
        name: city.name,
        lat: city.lat,
        lon: city.lon,
        sourceLabel: city.isDefault ? "주요 도시" : "즐겨찾기"
      });
    });

    if (!city.isDefault) {
      const rm = document.createElement("span");
      rm.className = "chip-remove";
      rm.textContent = "×";
      rm.title = "즐겨찾기 삭제";
      rm.addEventListener("click", (e) => {
        e.stopPropagation();
        state.favorites = state.favorites.filter(
          (f) => !(Math.abs(f.lat - city.lat) < 0.02 && Math.abs(f.lon - city.lon) < 0.02)
        );
        saveFavorites();
        renderQuickCities();
        updateSaveButtonVisibility();
      });
      btn.appendChild(rm);
    }

    el.quickCitiesList.appendChild(btn);
  });
}

function updateSaveButtonVisibility() {
  if (!state.currentPlace) {
    el.saveCityBtn.classList.add("hidden");
    return;
  }
  const allCities = [...DEFAULT_CITIES, ...state.favorites];
  const exists = allCities.some(
    (c) =>
      Math.abs(c.lat - state.currentPlace.lat) < 0.02 &&
      Math.abs(c.lon - state.currentPlace.lon) < 0.02
  );
  el.saveCityBtn.classList.toggle("hidden", exists);
}

async function handleCitySearch(query) {
  const trimmed = query.trim();
  if (trimmed.length < 1) {
    el.searchResults.classList.add("hidden");
    return;
  }
  try {
    const url = state.backendOnline
      ? `/api/search?q=${encodeURIComponent(trimmed)}`
      : `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(trimmed)}&count=6&language=ko&format=json`;
    const res = await fetch(url);
    if (!res.ok) return;
    const data = await res.json();
    const results = data.results || [];

    el.searchResults.replaceChildren();
    if (results.length === 0) {
      const emptyLi = document.createElement("li");
      emptyLi.textContent = "검색 결과가 없습니다.";
      el.searchResults.appendChild(emptyLi);
      el.searchResults.classList.remove("hidden");
      return;
    }

    results.forEach((item) => {
      const li = document.createElement("li");
      li.dataset.selectable = "true";
      const nameSpan = document.createElement("span");
      nameSpan.textContent = item.name;

      const metaSmall = document.createElement("small");
      metaSmall.textContent = [item.admin1, item.country].filter(Boolean).join(", ");

      li.append(nameSpan, metaSmall);
      li.addEventListener("click", () => {
        el.searchResults.classList.add("hidden");
        el.cityInput.value = "";
        hideStatus();
        loadLocationWeather({
          name: item.name,
          lat: item.latitude,
          lon: item.longitude,
          sourceLabel: "도시 검색"
        });
      });
      el.searchResults.appendChild(li);
    });
    el.searchResults.classList.remove("hidden");
  } catch {
    // Ignore transient search errors
  }
}

function requestBrowserLocation() {
  hideStatus();

  if (!("geolocation" in navigator)) {
    showStatus("이 브라우저는 위치 정보(Geolocation)를 지원하지 않아 서울 날씨를 표시합니다.");
    loadLocationWeather({ ...DEFAULT_CITIES[0], sourceLabel: "기본 도시" });
    return;
  }

  setLoading(true, "브라우저에서 현재 위치를 확인하고 있습니다...");
  el.locateBtn.disabled = true;

  navigator.geolocation.getCurrentPosition(
    async (position) => {
      el.locateBtn.disabled = false;
      const { latitude, longitude, accuracy } = position.coords;
      const placeName = await reverseGeocode(latitude, longitude);
      await loadLocationWeather({
        name: placeName,
        lat: latitude,
        lon: longitude,
        accuracy,
        sourceLabel: "내 브라우저 위치"
      });
    },
    (error) => {
      el.locateBtn.disabled = false;
      let reason = "위치 정보를 가져오지 못했습니다.";
      if (error.code === error.PERMISSION_DENIED) {
        reason = "브라우저 위치 권한이 거부되었습니다. 서울 날씨를 대신 표시하며, 상단 검색창이나 도시 버튼으로도 조회할 수 있습니다.";
      } else if (error.code === error.POSITION_UNAVAILABLE) {
        reason = "현재 위치 신호를 확인할 수 없어 서울 날씨를 표시합니다.";
      } else if (error.code === error.TIMEOUT) {
        reason = "위치 확인 시간이 초과되어 서울 날씨를 표시합니다.";
      }
      showStatus(reason);
      loadLocationWeather({ ...DEFAULT_CITIES[0], sourceLabel: "기본 도시" });
    },
    {
      enableHighAccuracy: true,
      timeout: 8000,
      maximumAge: 300000
    }
  );
}

// Event Listeners
el.locateBtn.addEventListener("click", requestBrowserLocation);
el.statusClose.addEventListener("click", hideStatus);

el.forceRefreshBtn.addEventListener("click", () => {
  if (!state.currentPlace || !state.backendOnline) return;
  loadLocationWeather(state.currentPlace, true);
});

el.syncAllBtn.addEventListener("click", async () => {
  if (!state.backendOnline) return;
  el.syncAllBtn.disabled = true;
  el.syncAllBtn.textContent = "수집 중...";
  try {
    const res = await fetch("/api/sync", { method: "POST" });
    const summary = await res.json();
    showStatus(`전체 관측소 적재 완료: ${summary.synced}/${summary.total}곳 (${summary.durationMs}ms)`);
    if (state.currentPlace) {
      await loadLocationWeather(state.currentPlace, false);
    }
  } catch (err) {
    showStatus(`일괄 수집 실패: ${err.message}`);
  } finally {
    el.syncAllBtn.disabled = false;
    el.syncAllBtn.textContent = "전체 적재";
  }
});

el.unitToggle.addEventListener("click", () => {
  state.unit = state.unit === "C" ? "F" : "C";
  localStorage.setItem(STORAGE_UNIT_KEY, state.unit);
  el.unitToggle.textContent = `°${state.unit}`;
  renderDashboard();
});

el.saveCityBtn.addEventListener("click", () => {
  if (!state.currentPlace) return;
  state.favorites.push({
    name: state.currentPlace.name,
    lat: state.currentPlace.lat,
    lon: state.currentPlace.lon
  });
  saveFavorites();
  renderQuickCities();
  updateSaveButtonVisibility();
});

el.cityInput.addEventListener("input", (e) => {
  clearTimeout(state.searchTimer);
  const val = e.target.value;
  state.searchTimer = setTimeout(() => handleCitySearch(val), 280);
});

el.cityInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    clearTimeout(state.searchTimer);
    const firstItem = el.searchResults.querySelector("li[data-selectable='true']");
    if (!el.searchResults.classList.contains("hidden") && firstItem) {
      firstItem.click();
    } else {
      handleCitySearch(el.cityInput.value);
    }
  }
});

document.addEventListener("click", (e) => {
  if (!el.searchWrap.contains(e.target)) {
    el.searchResults.classList.add("hidden");
  }
});

// Init
el.unitToggle.textContent = `°${state.unit}`;
renderQuickCities();
requestBrowserLocation();
