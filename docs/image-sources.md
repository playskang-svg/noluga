# 이미지 출처 기록 (2026-12-14 개편)

- 국내 도시 히어로/카드: 사이트 기존 이미지(public/img/hero/*.jpg, AI 생성 이미지 배지 표기) — WebP 변형 srcset으로 고해상도 제공, 모바일은 작은 폭 자동 선택.
- 해외 나라 카드: 위키미디어 공용 CC 라이선스 사진(data/overseas/*.json의 hero, 작가·라이선스·파일 페이지 기록, 해외 도시 페이지에 크레딧 표기) — 500/800/1280px srcset.
- 장소 사진: 한국관광공사 TourAPI(공공누리 제1·3유형, 푸터 고지).
- 일본 카드: japan.noluga.com 기존 이미지.
- Unsplash/Pexels 신규 사진은 키·핫링크 정책 확인 후 도입 검토(임의 핫링크 금지).
- 여행 준비물 카드(2026-12-14 교체): 앤커 보조배터리 — Saucy, "Anker power bank and cable", CC BY 4.0, Wikimedia Commons. 보조배터리 예시 — Santeri Viinamäki, "Portable power bank", CC BY-SA 4.0, Wikimedia Commons. 휴대용 손선풍기 — Alina Kakshapati, CC0, WordPress Photo Directory. 호텔 객실 — "Bed in hotel room 2", CC0, Wikimedia Commons. 쿠폰 — Carol Pyles, "Coupon Pile", CC BY 2.0, Wikimedia Commons.
- CCTV 미리보기: 해양수산부 연안포털 모니터링 영상 스냅샷(경포·해운대·영랑·중문 지점, 출처 표기, 10초 갱신).
- 대표 명소 카드(2026-12-14): config/sight-images.json — 오동도·여수해상케이블카·향일암·불국사·대릉원·동궁과 월지·경기전·전동성당·오목대·수원화성·화성행궁·수원화성박물관. 전부 Wikimedia Commons CC BY/BY-SA/CC0 또는 공공누리 제1유형, 작가·라이선스는 파일과 카드 하단에 표기.
- 확장 지역·유럽 도시 데이터: Geoapify Places API(OpenStreetMap contributors) 2026-12-14 수집, config/geoapify-regions.json·geoapify-europe.json 정적 반영. 키는 클라이언트에 노출하지 않음.
- 교통수단·패키지 카드(2026-12-15): 철도여행 — Minseong Kim, "KTX-1", CC BY-SA 4.0, Wikimedia Commons. 페리·여객선 — "Ship New-Camellia", Wikimedia Commons CC 라이선스. 유람선·체험 — "Panstar cruise", Wikimedia Commons CC 라이선스. 패키지여행 — Billy Hathorn, "Luggage awaiting loading at airport", CC BY, Wikimedia Commons. 전부 Special:FilePath 800px 썸네일로 제공.


## 지역·도시 카드 대표 사진 (2026-12-15)

- 국내 확장 50개 지역·유럽 26개 도시·일본 카드 사진: `config/region-images.json`에 지역별 URL·설명·출처 기록. Wikimedia Commons(CC 라이선스) 사진, 동해(무릉계곡)는 한국관광공사 TourAPI 공공데이터.
