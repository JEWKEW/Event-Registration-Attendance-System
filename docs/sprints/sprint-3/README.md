# Sprint 3 Engineering Contracts — Index & Final Completion (`v1.0.0`)

**Sprint goal:** Reporting, analytics, and production hardening — deliver per-event attendance summaries (`F-14`), organizer cross-event dashboard (`F-15`), student attendance history (`F-16`), and full production hardening + load verification (`F-17`).  
**Staging branch:** `sprint-3` (synced with Lab 7 maintenance release `v0.3.1` at `e7c35af`).  
**Deliverable 2 Candidate (29 Nov 2026):** Tag **`v0.3.0-rc.1`** (`20846ca`) containing Sprint 3 contracts (`F-14`–`F-17`) and `F-14`.  
**Lab 7 Maintenance Release (29 Nov 2026):** Tag **`v0.3.1`** (`373ed57`, CR `#64` / PR `#65`–`#66`) revising `BR-02` to require a ≥ 15-minute registration cutoff before event start.  
**Final Delivery (due 13 Dec 2026):** Tag **`v1.0.0`** on `main`, deployed on Cloud Run (`asia-southeast1`), with all features `F-01`–`F-17` complete and verified.  
**Developer:** Yotsapoom Liupolvanish (`@JEWKEW`) · **Reviewer:** Yoswat Amornvitkijvecha (`@Decaa0`).

---

## 1. Contract Index & Final Verification Status (`v1.0.0`)

| Contract | Feature | Requirements | AC | Tests | Implementation & Review Evidence | Final Status (`v1.0.0`) |
|---|---|---|---|---|---|---|
| [F-14](F-14-event-summary.md) | Event attendance summary *(Featured TDD)* | `FR-20`, `BR-07`, `BR-18` | `AC-77`–`AC-82` | `TEST-98`–`TEST-104` | Contract `d93fdbc` · RED `b0af6fa` · GREEN `397846f` · PR `#62` (`b701fac`, `@Decaa0`) · CI `46235884337` | **Accepted** (`v1.0.0`) |
| [F-15](F-15-organizer-dashboard.md) | Organizer dashboard *(Featured S3 TDD)* | `FR-21`, `BR-07`, `BR-18` | `AC-83`–`AC-86` | `TEST-105`–`TEST-109` | Contract `d93fdbc` · RED `edafc13` · GREEN `5c22ac5` · PR `#74` (`3a69955`, `@Decaa0`) · CI `48579416495` (131/131) | **Accepted** (`v1.0.0`) |
| [F-16](F-16-student-history.md) | Student attendance history | `FR-22`, `BR-08`, `BR-18` | `AC-87`–`AC-90` | `TEST-110`–`TEST-114` | Contract `d93fdbc` · RED `eed8974` · GREEN `d118576` · PR `#75` (`7b8e94f`, `@Decaa0`) · CI `48579981336` (130/130) | **Accepted** (`v1.0.0`) |
| [F-17](F-17-hardening.md) | Hardening, load test & final verification | `NFR-02`, `NFR-03`, `NFR-07`, `NFR-10`, `NFR-12` | `AC-91`–`AC-95` | `TEST-115`–`TEST-120`, `M-04` | Contract `d93fdbc` · Chore PR `#73` (`20e1fd5`, `@Decaa0`) · Hardening PR `#76` (`60164fa`, `@Decaa0`) · CI `48580806599` (128/128) | **Accepted** (`v1.0.0`) |

---

## 2. Sprint 3 Engineering Chain & Definition of Done

1. All 4 contracts (`F-14`–`F-17`) were committed before implementation (`d93fdbc`).
2. `F-14`, `F-15`, and `F-16` carry formal TDD RED → GREEN commit provenance preserved in Git history.
3. All 19 protected `/api/*` endpoints across Sprints 1–3 (including `/api/events/:id/summary`, `/api/organizer/dashboard`, and `/api/me/history`) are verified by the automated `TEST-95` / `TEST-116` Express route-audit and RBAC/ownership matrix.
4. All 4 Sprint 3 PRs (`#73`–`#76`) passed GitHub Actions `CI & Docker Build` and substantive peer review by `@Decaa0` before integrating into `sprint-3`, followed by Release PR `sprint-3 → main` and tagged Cloud Run rollout `v1.0.0`.
