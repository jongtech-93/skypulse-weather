# SkyPulse — 브라우저 위치 기반 날씨 웹앱 & SQLite 데이터 적재 백엔드

HTML, CSS, Vanilla JavaScript 프론트엔드와 **Python + SQLite** 백엔드 수집 파이프라인으로 구성된 위치 기반 실시간 날씨 서비스입니다.

- **라이브 데모 (GitHub Pages 정적 호스팅)**: https://jongtech-93.github.io/skypulse-weather/

## 아키텍처 (API 키 없는 공식 데이터 적재)

백엔드(`server.py`)는 API 키 발급 없이 접근 가능한 공식 기상 기관·오픈 데이터를 수집해 `data/skypulse.db`(SQLite)에 적재하고, 프론트엔드와 REST API로 통신합니다.

1. **기상청 동네예보 공식 RSS** (`weather.go.kr/w/rss/dfs/hr1-forecast.do`) — 국내 주요 지점(서울·부산·제주·인천·대구·대전) 1시간 단위 공식 예보(`wfKor`, 기온, 강수확률, 습도, 풍속)
2. **MET Norway Locationforecast 2.0** (`api.met.no`) — 노르웨이 기상청 글로벌 공식 기상 예보
3. **Open-Meteo + Copernicus Air Quality** (`api.open-meteo.com`, `air-quality-api.open-meteo.com`) — ECMWF/DWD/NOAA 수치 예보 모델, UV 지수, 일출·일몰, 초미세먼지(PM2.5)/미세먼지(PM10)

### SQLite 테이블 구조 (`data/skypulse.db`)
- `stations`: 기본 관측소 및 브라우저 위치/검색으로 등록된 지점 정보
- `weather_snapshots`: 공식 소스별 수집 결과 및 통합 JSON 스냅샷 누적 적재
- `ingestion_logs`: 초기 적재(`startup_sync`), 주기적 적재(`scheduled_sync`), 수동 적재(`manual_sync`), 온디맨드 조회(`on_demand`) 실행 로그

### 백엔드 REST API
- `GET /api/health` — DB 연결 상태, 용량 및 총 적재 건수
- `GET /api/stations` — 등록된 관측소 및 최신 적재 스냅샷 요약
- `GET /api/weather?lat=...&lon=...&name=...&force=0|1` — DB 캐시 조회(15분 이내) 또는 공식 소스 신규 수집·적재 후 누적 이력 반환
- `GET /api/logs` — 최근 수집 파이프라인 로그
- `GET /api/search?q=...` — 도시 검색 프록시
- `POST /api/sync` — 전체 기본 관측소 일괄 수집 및 SQLite 적재

## 로컬 실행 방법 (백엔드 + SQLite 적재 모드)

```bash
python server.py
```

실행 후 브라우저에서 `http://127.0.0.1:8765/` 로 접속하면 백엔드 SQLite 적재 모드(기상청 RSS + MET Norway + Open-Meteo 통합 및 누적 이력 표시)로 동작합니다.  
정적 호스팅(GitHub Pages) 환경에서 백엔드가 연결되지 않은 경우에도 자동으로 직접 조회 모드로 폴백됩니다.
