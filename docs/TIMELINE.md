# Project Timeline — Drop of Life

This file maps the project plan (Gantt chart, report Figure 1.3) to the parts of the code in this repository.

| Phase | Planned dates | Task | Where in the repository |
|---|---|---|---|
| System Design (GP2) | 30/08 – 22/09/2026 | Database design | `database/schema.sql` |
| System Development | 23/09 – 10/11/2026 | Database implementation and data | `database/*.sql`, `dataset/` |
| | | Backend API | `backend/app.py`, `backend/requirements.txt` |
| | | AI models (shortage and demand forecasting) | `ml/models/`, `backend/forecast.py` |
| | | Donor matching | `backend/matching.py`, `ml/models/matching_config.json` |
| | | Notifications (email) | `backend/messaging.py` |
| | | Chatbot | `chat_model/`, `backend/chatbot.py` |
| | | Frontend base | `drop-of-life-react/src/` (App, components, styles, geo) |
| | | Hospital requests | `drop-of-life-react/src/pages/Hospital/` |
| | | Appointment booking, gamification | `drop-of-life-react/src/pages/Donor/` |
| | | Bank dashboard, restock calls | `drop-of-life-react/src/pages/Bank/` |
| | | PWA | `drop-of-life-react/public/` (manifest, service worker, icons) |
| Testing & Deployment | 11/11 – 26/11/2026 | Testing, fixes | — |
| Project Closure | 01/11 – 17/12/2026 | Documentation, final submission (10/12), discussion (13–17/12) | `README.md`, `docs/` |
