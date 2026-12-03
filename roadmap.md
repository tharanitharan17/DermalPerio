# Upgrade roadmap

- [ ] Audit current pages, data flow, mock behavior, and broken or placeholder actions.
- [ ] Replace fabricated scanner results with honest local-service/device status; keep hardware-specific integration clearly pending until the sensor SDK is known.
- [ ] Improve local persistence and workflow completion without introducing cloud storage or weakening the established local-only privacy boundary.
- [ ] Complete dashboard, analysis, exports, and documentation against the actual data available.
- [ ] Validate key workflows, responsive views, diagnostics, and route metadata; record unavailable hardware or protocol dependencies.
- [x] Fingerprint privacy is settled: process only through the local scanner service, discard raw scans immediately after confirmation, and never upload or persist images.
