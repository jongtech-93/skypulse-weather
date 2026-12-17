# SkyPulse — 브라우저 위치 기반 날씨 웹앱

HTML, CSS, Vanilla JavaScript로 구현한 브라우저 위치 기반 실시간 날씨 대시보드입니다.

- **라이브 데모 (GitHub Pages)**: https://jongtech-93.github.io/skypulse-weather/

## 주요 기능

- **브라우저 위치 기반 조회**: HTML5 `navigator.geolocation` API로 현재 위치를 확인하고 한국어 지역명과 함께 날씨를 표시합니다. (권한 거부/미지원 시 서울 기본 표시 및 안내)
- **실시간 날씨 & 예보 (Open-Meteo API)**: 현재 기온, 체감 온도, 강수 확률, 습도, 풍속/풍향 나침반, 기압·이슬점, 자외선 지수, 일출·일몰 아크, 24시간 기온 추이 스파크라인, 7일 주간 예보
- **대기질 정보**: 초미세먼지(PM2.5) / 미세먼지(PM10) 수치 및 한국 기준 등급(좋음/보통/나쁨/매우 나쁨)
- **도시 검색 & 즐겨찾기**: 전 세계 도시 검색 자동완성, 주요 도시 빠른 전환, `localStorage` 즐겨찾기 저장, `°C / °F` 단위 전환
- **동적 테마**: 날씨 코드(맑음/밤/흐림/비/눈/뇌우/안개)에 따라 배경 색상과 비·눈 파티클이 자동으로 바뀝니다.

## 로컬 실행

`navigator.geolocation`은 보안 컨텍스트(`https://` 또는 `http://localhost`)에서 정상 동작합니다.

```bash
# 예: VS Code Live Server 또는 정적 서버로 index.html 실행
```
