#!/usr/bin/env python3
"""
SkyPulse Backend Server & Official Weather Data Ingestion Pipeline.
- Zero external dependencies (Python 3.12 stdlib: http.server, sqlite3, urllib, xml)
- Pulls API-key-free official meteorological data:
  1. Korea Meteorological Administration (기상청 동네예보 RSS)
  2. MET Norway Locationforecast 2.0 (Norwegian Meteorological Institute)
  3. Open-Meteo Forecast & Copernicus Air Quality API
- Persists stations, weather snapshots, and ingestion logs into SQLite (data/skypulse.db)
"""

from __future__ import annotations

import json
import math
import os
import sqlite3
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
DB_PATH = DATA_DIR / "skypulse.db"

HOST = "127.0.0.1"
PORT = int(os.environ.get("SKYPULSE_PORT", "8765"))
CACHE_TTL_SECONDS = 900  # 15 minutes
USER_AGENT = "SkyPulseWeatherApp/2.0 (https://github.com/jongtech-93/skypulse-weather)"

DEFAULT_STATIONS = [
    {"name": "서울", "region": "서울특별시", "country": "대한민국", "lat": 37.5665, "lon": 126.9780, "kma_zone": "1111061500"},
    {"name": "부산", "region": "부산광역시", "country": "대한민국", "lat": 35.1796, "lon": 129.0756, "kma_zone": "2611053000"},
    {"name": "제주", "region": "제주특별자치도", "country": "대한민국", "lat": 33.4996, "lon": 126.5312, "kma_zone": "5011059000"},
    {"name": "인천", "region": "인천광역시", "country": "대한민국", "lat": 37.4563, "lon": 126.7052, "kma_zone": "2820051000"},
    {"name": "대구", "region": "대구광역시", "country": "대한민국", "lat": 35.8714, "lon": 128.6014, "kma_zone": "2711051700"},
    {"name": "대전", "region": "대전광역시", "country": "대한민국", "lat": 36.3504, "lon": 127.3845, "kma_zone": "3011054500"},
    {"name": "도쿄", "region": "도쿄도", "country": "일본", "lat": 35.6762, "lon": 139.6503, "kma_zone": None},
]

DB_LOCK = threading.Lock()
SYNC_LOCK = threading.Lock()


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    with DB_LOCK:
        conn = get_conn()
        try:
            conn.executescript(
                """
                PRAGMA journal_mode=WAL;

                CREATE TABLE IF NOT EXISTS stations (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    region TEXT DEFAULT '',
                    country TEXT DEFAULT '',
                    lat REAL NOT NULL,
                    lon REAL NOT NULL,
                    kma_zone TEXT,
                    is_default INTEGER DEFAULT 0,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS weather_snapshots (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    station_id INTEGER NOT NULL,
                    location_name TEXT NOT NULL,
                    lat REAL NOT NULL,
                    lon REAL NOT NULL,
                    temp_c REAL,
                    apparent_temp_c REAL,
                    humidity REAL,
                    wind_ms REAL,
                    wind_dir REAL,
                    pressure_hpa REAL,
                    weather_code INTEGER,
                    is_day INTEGER,
                    pm25 REAL,
                    pm10 REAL,
                    uv_max REAL,
                    kma_category TEXT,
                    kma_wf_kor TEXT,
                    kma_temp REAL,
                    kma_pop INTEGER,
                    kma_pub_date TEXT,
                    metno_temp REAL,
                    metno_symbol TEXT,
                    sources_json TEXT NOT NULL,
                    payload_json TEXT NOT NULL,
                    fetched_at TEXT NOT NULL,
                    FOREIGN KEY (station_id) REFERENCES stations(id)
                );

                CREATE INDEX IF NOT EXISTS idx_snapshots_station_time
                    ON weather_snapshots(station_id, id DESC);

                CREATE TABLE IF NOT EXISTS ingestion_logs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    job_type TEXT NOT NULL,
                    station_id INTEGER,
                    station_name TEXT NOT NULL,
                    sources TEXT NOT NULL,
                    status TEXT NOT NULL,
                    records_written INTEGER DEFAULT 0,
                    duration_ms INTEGER DEFAULT 0,
                    message TEXT DEFAULT '',
                    created_at TEXT NOT NULL
                );
                """
            )
            now = utc_now_iso()
            for st in DEFAULT_STATIONS:
                existing = conn.execute(
                    "SELECT id FROM stations WHERE is_default = 1 AND name = ?",
                    (st["name"],),
                ).fetchone()
                if existing is None:
                    conn.execute(
                        """
                        INSERT INTO stations (name, region, country, lat, lon, kma_zone, is_default, created_at)
                        VALUES (?, ?, ?, ?, ?, ?, 1, ?)
                        """,
                        (st["name"], st["region"], st["country"], st["lat"], st["lon"], st["kma_zone"], now),
                    )
            conn.commit()
        finally:
            conn.close()


def http_get_text(url: str, headers: dict[str, str] | None = None, timeout: int = 10) -> str:
    req_headers = {"User-Agent": USER_AGENT}
    if headers:
        req_headers.update(headers)
    req = urllib.request.Request(url, headers=req_headers)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read().decode("utf-8", errors="replace")


def http_get_json(url: str, headers: dict[str, str] | None = None, timeout: int = 10) -> dict:
    return json.loads(http_get_text(url, headers=headers, timeout=timeout))


def fetch_open_meteo(lat: float, lon: float) -> tuple[dict, dict | None]:
    weather_params = urllib.parse.urlencode(
        {
            "latitude": f"{lat:.5f}",
            "longitude": f"{lon:.5f}",
            "timezone": "auto",
            "wind_speed_unit": "ms",
            "forecast_days": "7",
            "current": ",".join(
                [
                    "temperature_2m",
                    "relative_humidity_2m",
                    "apparent_temperature",
                    "is_day",
                    "precipitation",
                    "weather_code",
                    "surface_pressure",
                    "wind_speed_10m",
                    "wind_direction_10m",
                    "wind_gusts_10m",
                ]
            ),
            "hourly": ",".join(
                [
                    "temperature_2m",
                    "precipitation_probability",
                    "weather_code",
                    "is_day",
                    "dew_point_2m",
                ]
            ),
            "daily": ",".join(
                [
                    "weather_code",
                    "temperature_2m_max",
                    "temperature_2m_min",
                    "sunrise",
                    "sunset",
                    "uv_index_max",
                    "precipitation_probability_max",
                ]
            ),
        }
    )
    air_params = urllib.parse.urlencode(
        {
            "latitude": f"{lat:.5f}",
            "longitude": f"{lon:.5f}",
            "timezone": "auto",
            "current": "pm10,pm2_5",
        }
    )
    weather_data = http_get_json(f"https://api.open-meteo.com/v1/forecast?{weather_params}")
    air_data = None
    try:
        air_data = http_get_json(f"https://air-quality-api.open-meteo.com/v1/air-quality?{air_params}")
    except Exception:
        air_data = None
    return weather_data, air_data


def fetch_met_norway(lat: float, lon: float) -> dict | None:
    try:
        url = f"https://api.met.no/weatherapi/locationforecast/2.0/compact?lat={lat:.4f}&lon={lon:.4f}"
        raw = http_get_json(url, timeout=10)
        ts = raw.get("properties", {}).get("timeseries", [])
        if not ts:
            return None
        first = ts[0]
        details = first.get("data", {}).get("instant", {}).get("details", {})
        next1 = first.get("data", {}).get("next_1_hours", {})
        return {
            "provider": "MET Norway (노르웨이 기상청)",
            "updated_at": raw.get("properties", {}).get("meta", {}).get("updated_at"),
            "time": first.get("time"),
            "air_temperature": details.get("air_temperature"),
            "relative_humidity": details.get("relative_humidity"),
            "wind_speed": details.get("wind_speed"),
            "air_pressure": details.get("air_pressure_at_sea_level"),
            "symbol_code": next1.get("summary", {}).get("symbol_code"),
            "precip_1h_mm": next1.get("details", {}).get("precipitation_amount"),
        }
    except Exception:
        return None


def fetch_kma_rss(zone: str | None) -> dict | None:
    if not zone:
        return None
    try:
        url = f"https://www.weather.go.kr/w/rss/dfs/hr1-forecast.do?zone={urllib.parse.quote(zone)}"
        xml_text = http_get_text(url, headers={"User-Agent": "Mozilla/5.0"}, timeout=10)
        if not xml_text.lstrip().startswith("<?xml"):
            return None
        root = ET.fromstring(xml_text)
        pub_date = root.findtext(".//channel/pubDate") or ""
        category = root.findtext(".//item/category") or ""
        tm = root.findtext(".//header/tm") or ""
        first_data = root.find(".//body/data")
        if first_data is None:
            return None

        def num(tag: str) -> float | None:
            txt = first_data.findtext(tag)
            if txt is None:
                return None
            try:
                val = float(txt)
                return None if val <= -900 else val
            except ValueError:
                return None

        return {
            "provider": "기상청 동네예보 공식 RSS",
            "zone": zone,
            "category": category.strip(),
            "pub_date": pub_date.strip(),
            "base_time": tm.strip(),
            "forecast_hour": first_data.findtext("hour"),
            "temp": num("temp"),
            "tmx": num("tmx"),
            "tmn": num("tmn"),
            "wf_kor": (first_data.findtext("wfKor") or "").strip(),
            "pop": int(num("pop") or 0),
            "reh": int(num("reh") or 0),
            "ws": round(num("ws") or 0.0, 1),
            "wd_kor": (first_data.findtext("wdKor") or "").strip(),
        }
    except Exception:
        return None


def reverse_geocode(lat: float, lon: float) -> tuple[str, str, str]:
    try:
        url = (
            "https://api.bigdatacloud.net/data/reverse-geocode-client"
            f"?latitude={lat:.5f}&longitude={lon:.5f}&localityLanguage=ko"
        )
        data = http_get_json(url, timeout=8)
        parts = []
        for candidate in [data.get("city") or data.get("principalSubdivision"), data.get("locality")]:
            if candidate and candidate not in parts:
                parts.append(candidate)
        name = " ".join(parts) if parts else (data.get("countryName") or f"위도 {lat:.2f}, 경도 {lon:.2f}")
        return name, data.get("principalSubdivision") or "", data.get("countryName") or ""
    except Exception:
        return f"위도 {lat:.2f}, 경도 {lon:.2f}", "", ""


def resolve_or_create_station(lat: float, lon: float, name: str | None = None) -> sqlite3.Row:
    with DB_LOCK:
        conn = get_conn()
        try:
            rows = conn.execute("SELECT * FROM stations").fetchall()
            best_row = None
            best_dist = 999999.0
            for row in rows:
                d = haversine_km(lat, lon, row["lat"], row["lon"])
                if d < best_dist:
                    best_dist = d
                    best_row = row

            if best_row is not None and best_dist <= 3.0:
                return best_row

            # Infer nearest Korean KMA zone if within ~30 km of a default Korean station
            nearest_kma_zone = None
            for row in rows:
                if row["kma_zone"] and haversine_km(lat, lon, row["lat"], row["lon"]) <= 35.0:
                    nearest_kma_zone = row["kma_zone"]
                    break

            resolved_name = (name or "").strip()
            region, country = "", ""
            if not resolved_name:
                resolved_name, region, country = reverse_geocode(lat, lon)

            now = utc_now_iso()
            cur = conn.execute(
                """
                INSERT INTO stations (name, region, country, lat, lon, kma_zone, is_default, created_at)
                VALUES (?, ?, ?, ?, ?, ?, 0, ?)
                """,
                (resolved_name, region, country, lat, lon, nearest_kma_zone, now),
            )
            conn.commit()
            return conn.execute("SELECT * FROM stations WHERE id = ?", (cur.lastrowid,)).fetchone()
        finally:
            conn.close()


def ingest_station(station: sqlite3.Row, job_type: str = "on_demand") -> dict:
    started = time.perf_counter()
    lat = float(station["lat"])
    lon = float(station["lon"])
    name = station["name"]
    kma_zone = station["kma_zone"]

    weather_data, air_data = fetch_open_meteo(lat, lon)
    metno_data = fetch_met_norway(lat, lon)
    kma_data = fetch_kma_rss(kma_zone)

    sources = ["open-meteo"]
    if air_data:
        sources.append("open-meteo-air")
    if metno_data:
        sources.append("met-norway")
    if kma_data:
        sources.append("kma-rss")

    cur = weather_data.get("current", {})
    daily = weather_data.get("daily", {})
    air_cur = (air_data or {}).get("current", {})

    payload = {
        "weatherData": weather_data,
        "airData": air_data,
        "officialSources": {
            "kma": kma_data,
            "metNorway": metno_data,
            "openMeteo": {
                "provider": "Open-Meteo (ECMWF / DWD / NOAA 모델)",
                "timezone": weather_data.get("timezone"),
                "temp": cur.get("temperature_2m"),
                "pm25": air_cur.get("pm2_5"),
                "pm10": air_cur.get("pm10"),
            },
        },
    }

    fetched_at = utc_now_iso()
    duration_ms = int((time.perf_counter() - started) * 1000)

    with DB_LOCK:
        conn = get_conn()
        try:
            cursor = conn.execute(
                """
                INSERT INTO weather_snapshots (
                    station_id, location_name, lat, lon,
                    temp_c, apparent_temp_c, humidity, wind_ms, wind_dir,
                    pressure_hpa, weather_code, is_day, pm25, pm10, uv_max,
                    kma_category, kma_wf_kor, kma_temp, kma_pop, kma_pub_date,
                    metno_temp, metno_symbol, sources_json, payload_json, fetched_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    station["id"],
                    name,
                    lat,
                    lon,
                    cur.get("temperature_2m"),
                    cur.get("apparent_temperature"),
                    cur.get("relative_humidity_2m"),
                    cur.get("wind_speed_10m"),
                    cur.get("wind_direction_10m"),
                    cur.get("surface_pressure"),
                    cur.get("weather_code"),
                    cur.get("is_day"),
                    air_cur.get("pm2_5"),
                    air_cur.get("pm10"),
                    (daily.get("uv_index_max") or [None])[0],
                    (kma_data or {}).get("category"),
                    (kma_data or {}).get("wf_kor"),
                    (kma_data or {}).get("temp"),
                    (kma_data or {}).get("pop"),
                    (kma_data or {}).get("pub_date"),
                    (metno_data or {}).get("air_temperature"),
                    (metno_data or {}).get("symbol_code"),
                    json.dumps(sources, ensure_ascii=False),
                    json.dumps(payload, ensure_ascii=False),
                    fetched_at,
                ),
            )
            snapshot_id = cursor.lastrowid
            conn.execute(
                """
                INSERT INTO ingestion_logs (
                    job_type, station_id, station_name, sources, status,
                    records_written, duration_ms, message, created_at
                ) VALUES (?, ?, ?, ?, 'success', 1, ?, ?, ?)
                """,
                (
                    job_type,
                    station["id"],
                    name,
                    ",".join(sources),
                    duration_ms,
                    f"스냅샷 #{snapshot_id} 적재 완료 ({len(sources)}개 공식 소스)",
                    fetched_at,
                ),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM weather_snapshots WHERE id = ?", (snapshot_id,)).fetchone()
            return build_weather_response(conn, station, row, cache_hit=False)
        finally:
            conn.close()


def build_weather_response(
    conn: sqlite3.Connection,
    station: sqlite3.Row,
    snapshot: sqlite3.Row,
    cache_hit: bool,
) -> dict:
    payload = json.loads(snapshot["payload_json"])
    history_rows = conn.execute(
        """
        SELECT id, temp_c, humidity, wind_ms, pm25, pm10, kma_wf_kor, metno_temp, sources_json, fetched_at
        FROM weather_snapshots
        WHERE station_id = ?
        ORDER BY id DESC
        LIMIT 12
        """,
        (station["id"],),
    ).fetchall()

    counts = conn.execute(
        """
        SELECT
            (SELECT COUNT(*) FROM stations) AS stations_count,
            (SELECT COUNT(*) FROM weather_snapshots) AS snapshots_count,
            (SELECT COUNT(*) FROM ingestion_logs) AS logs_count
        """
    ).fetchone()

    return {
        "station": {
            "id": station["id"],
            "name": station["name"],
            "region": station["region"],
            "country": station["country"],
            "lat": station["lat"],
            "lon": station["lon"],
            "kma_zone": station["kma_zone"],
        },
        "weatherData": payload["weatherData"],
        "airData": payload["airData"],
        "officialSources": payload["officialSources"],
        "dbMeta": {
            "snapshotId": snapshot["id"],
            "fetchedAt": snapshot["fetched_at"],
            "cacheHit": cache_hit,
            "sources": json.loads(snapshot["sources_json"]),
            "stationsCount": counts["stations_count"],
            "snapshotsCount": counts["snapshots_count"],
            "logsCount": counts["logs_count"],
        },
        "history": [
            {
                "id": h["id"],
                "tempC": h["temp_c"],
                "humidity": h["humidity"],
                "windMs": h["wind_ms"],
                "pm25": h["pm25"],
                "pm10": h["pm10"],
                "kmaWfKor": h["kma_wf_kor"],
                "metnoTemp": h["metno_temp"],
                "sources": json.loads(h["sources_json"]),
                "fetchedAt": h["fetched_at"],
            }
            for h in history_rows
        ],
    }


def is_fresh(fetched_at_iso: str) -> bool:
    try:
        dt = datetime.strptime(fetched_at_iso, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
        age = (datetime.now(timezone.utc) - dt).total_seconds()
        return age < CACHE_TTL_SECONDS
    except Exception:
        return False


def get_weather_for_coords(lat: float, lon: float, name: str | None = None, force: bool = False) -> dict:
    station = resolve_or_create_station(lat, lon, name=name)
    if not force:
        with DB_LOCK:
            conn = get_conn()
            try:
                latest = conn.execute(
                    "SELECT * FROM weather_snapshots WHERE station_id = ? ORDER BY id DESC LIMIT 1",
                    (station["id"],),
                ).fetchone()
                if latest is not None and is_fresh(latest["fetched_at"]):
                    return build_weather_response(conn, station, latest, cache_hit=True)
            finally:
                conn.close()
    return ingest_station(station, job_type="on_demand")


def sync_all_default_stations(job_type: str = "scheduled_sync") -> dict:
    if not SYNC_LOCK.acquire(blocking=False):
        return {"status": "already_running", "synced": 0}
    started = time.perf_counter()
    synced = 0
    errors = []
    try:
        with DB_LOCK:
            conn = get_conn()
            try:
                stations = conn.execute("SELECT * FROM stations WHERE is_default = 1 ORDER BY id ASC").fetchall()
            finally:
                conn.close()

        for st in stations:
            try:
                ingest_station(st, job_type=job_type)
                synced += 1
            except Exception as exc:
                errors.append(f"{st['name']}: {exc}")

        duration_ms = int((time.perf_counter() - started) * 1000)
        return {
            "status": "completed",
            "synced": synced,
            "total": len(stations),
            "errors": errors,
            "durationMs": duration_ms,
            "syncedAt": utc_now_iso(),
        }
    finally:
        SYNC_LOCK.release()


def background_scheduler() -> None:
    # Run initial ingestion right after startup, then refresh periodically
    time.sleep(1.0)
    sync_all_default_stations(job_type="startup_sync")
    while True:
        time.sleep(CACHE_TTL_SECONDS)
        sync_all_default_stations(job_type="scheduled_sync")


class SkyPulseHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(BASE_DIR), **kwargs)

    def log_message(self, format: str, *args) -> None:
        # Keep console concise
        pass

    def send_json(self, status: int, data: dict | list) -> None:
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)

        if path == "/api/health":
            with DB_LOCK:
                conn = get_conn()
                try:
                    counts = conn.execute(
                        """
                        SELECT
                            (SELECT COUNT(*) FROM stations) AS stations_count,
                            (SELECT COUNT(*) FROM weather_snapshots) AS snapshots_count,
                            (SELECT COUNT(*) FROM ingestion_logs) AS logs_count,
                            (SELECT MAX(fetched_at) FROM weather_snapshots) AS last_sync_at
                        """
                    ).fetchone()
                finally:
                    conn.close()
            db_size = DB_PATH.stat().st_size if DB_PATH.exists() else 0
            self.send_json(
                HTTPStatus.OK,
                {
                    "ok": True,
                    "backend": "Python + SQLite (SkyPulse ETL)",
                    "dbPath": "data/skypulse.db",
                    "dbSizeBytes": db_size,
                    "stationsCount": counts["stations_count"],
                    "snapshotsCount": counts["snapshots_count"],
                    "logsCount": counts["logs_count"],
                    "lastSyncAt": counts["last_sync_at"],
                },
            )
            return

        if path == "/api/stations":
            with DB_LOCK:
                conn = get_conn()
                try:
                    rows = conn.execute(
                        """
                        SELECT s.*,
                               ws.temp_c, ws.weather_code, ws.kma_wf_kor, ws.pm25, ws.fetched_at
                        FROM stations s
                        LEFT JOIN weather_snapshots ws
                          ON ws.id = (
                              SELECT id FROM weather_snapshots
                              WHERE station_id = s.id
                              ORDER BY id DESC LIMIT 1
                          )
                        ORDER BY s.is_default DESC, s.id ASC
                        """
                    ).fetchall()
                finally:
                    conn.close()
            self.send_json(
                HTTPStatus.OK,
                {
                    "stations": [dict(r) for r in rows],
                },
            )
            return

        if path == "/api/weather":
            try:
                lat = float(qs.get("lat", [""])[0])
                lon = float(qs.get("lon", [""])[0])
            except ValueError:
                self.send_json(HTTPStatus.BAD_REQUEST, {"error": "lat, lon 파라미터가 필요합니다."})
                return
            name = (qs.get("name", [""])[0] or "").strip() or None
            force = qs.get("force", ["0"])[0] == "1"
            try:
                result = get_weather_for_coords(lat, lon, name=name, force=force)
                self.send_json(HTTPStatus.OK, result)
            except Exception as exc:
                self.send_json(HTTPStatus.BAD_GATEWAY, {"error": f"날씨 데이터 수집 실패: {exc}"})
            return

        if path == "/api/logs":
            with DB_LOCK:
                conn = get_conn()
                try:
                    logs = conn.execute(
                        "SELECT * FROM ingestion_logs ORDER BY id DESC LIMIT 20"
                    ).fetchall()
                finally:
                    conn.close()
            self.send_json(HTTPStatus.OK, {"logs": [dict(r) for r in logs]})
            return

        if path == "/api/search":
            query = (qs.get("q", [""])[0] or "").strip()
            if not query:
                self.send_json(HTTPStatus.OK, {"results": []})
                return
            try:
                url = (
                    "https://geocoding-api.open-meteo.com/v1/search"
                    f"?name={urllib.parse.quote(query)}&count=6&language=ko&format=json"
                )
                data = http_get_json(url, timeout=8)
                self.send_json(HTTPStatus.OK, {"results": data.get("results", [])})
            except Exception as exc:
                self.send_json(HTTPStatus.BAD_GATEWAY, {"error": str(exc)})
            return

        # Block access to private backend files/db over static handler
        if path.startswith("/data/") or path.endswith(".py") or path.endswith(".db"):
            self.send_error(HTTPStatus.NOT_FOUND)
            return

        super().do_GET()

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/sync":
            summary = sync_all_default_stations(job_type="manual_sync")
            self.send_json(HTTPStatus.OK, summary)
            return
        self.send_json(HTTPStatus.NOT_FOUND, {"error": "Unknown endpoint"})


def main() -> None:
    init_db()
    worker = threading.Thread(target=background_scheduler, daemon=True)
    worker.start()
    server = ThreadingHTTPServer((HOST, PORT), SkyPulseHandler)
    print(f"SkyPulse backend listening on http://{HOST}:{PORT} (DB: {DB_PATH})", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
