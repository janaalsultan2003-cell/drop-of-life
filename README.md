# Drop of Life (قطرة حياة)

**An AI-supported Blood Bank Management System (Progressive Web App)**

Drop of Life connects **blood donors**, **blood banks** and **hospitals** on one platform. It tracks blood inventory in real time, lets hospitals request blood units and follow each request, uses machine learning to predict shortages and demand, ranks the most suitable donors when blood is needed, and sends them call-to-donate emails. A bilingual (Arabic/English) chatbot answers donor questions.

> Graduation Project (IS1480) · Information Systems Department · College of Computer and Information Sciences
> Imam Mohammad ibn Saud Islamic University · 1448 H, Semester 1 (2026/2027)
> Team: Shahad Khaled Alharbi · Lama Aldaej · Jana Alsultan
> Supervisor: Dr. Modhi Al Alshaikh

---

## Contents
1. [Main Features](#1-main-features)
2. [Technology Stack](#2-technology-stack)
3. [Project Structure](#3-project-structure)
4. [Requirements](#4-requirements)
5. [Installation and Running](#5-installation-and-running)
6. [Test Accounts](#6-test-accounts)
7. [Configuration (`backend/.env`)](#7-configuration-backendenv)
8. [Machine Learning Components](#8-machine-learning-components)
9. [API Endpoints](#9-api-endpoints)
10. [Troubleshooting](#10-troubleshooting)

---

## 1. Main Features

| Role | Features |
|---|---|
| **Visitor** | Live national stock overview and most-needed blood types, chatbot, register as donor, install the app (PWA) |
| **Donor** | Registration with secure password (bcrypt), eligibility status (age 18–65, 56 days between donations), urgent calls to donate (accept / decline), booking appointments at the nearest banks (map), donation history and points, profile and location update, email confirmations and reminders |
| **Blood Bank** | Inventory per blood type with stock status, add blood units, incoming hospital requests (reserve → prepare → dispatch), call matched donors, AI shortage prediction and monthly demand forecast, restock calls, appointment management, donation statistics |
| **Hospital** | Create blood requests (normal / urgent), live request tracking, confirm receipt and transfusion, request history |
| **All** | Arabic / English interface, responsive design, installable PWA, password reset via email |

---

## 2. Technology Stack

| Layer | Technology |
|---|---|
| Frontend | React 18, Vite 5, Leaflet (maps), lucide-react (icons), PWA (`manifest.webmanifest` + service worker `sw.js`) |
| Backend | Python, Flask 3 (REST API), flask-cors, PyMySQL, bcrypt |
| Database | MySQL / MariaDB (XAMPP + phpMyAdmin) |
| Machine Learning | scikit-learn 1.6.1, pandas, joblib |
| Email | Gmail SMTP (App Password) |

---

## 3. Project Structure

```
Drop_of_Life/
├── backend/                     Flask REST API
│   ├── app.py                   API endpoints, background watchers (stock, calls, reminders)
│   ├── forecast.py              Shortage + demand models (loads ml/models/*.pkl)
│   ├── matching.py              Donor matching score algorithm
│   ├── chatbot.py               Chatbot logic (uses chat_model/chat_model.pkl)
│   ├── messaging.py             Email sending (reads backend/.env)
│   ├── bank_scale.json          Stock scaling per bank
│   ├── requirements.txt         Python dependencies
│   └── .env.example             Configuration template (copy to .env)
├── database/                    SQL scripts (import in this order)
│   ├── schema.sql               1) Creates the database, tables and view
│   ├── insert_dataset.sql       2) Banks, hospitals, staff accounts, blood units
│   ├── insert_donors.sql        3) Donors
│   └── insert_history.sql       4) Donation / request history
├── dataset/
│   └── Drop_of_Life_Dataset_Merged.xlsx   Dataset used by the models and stock levels
├── ml/models/
│   ├── shortage_model.pkl       Logistic Regression (shortage within 7 days)
│   ├── demand_model.pkl         Random Forest (weekly demand)
│   └── matching_config.json     Matching weights and parameters
├── chat_model/
│   ├── train_chat_model.py      Trains the chatbot intent classifier
│   ├── text_prep.py             Arabic / English text preprocessing
│   ├── training_data.csv        Training sentences
│   ├── test_paraphrases.csv     Test sentences
│   ├── chat_model.pkl           Trained chatbot model
│   ├── labels.json              Intents
│   └── metrics.json             Evaluation results
└── drop-of-life-react/          React frontend
    ├── index.html
    ├── package.json
    ├── vite.config.js
    ├── public/                  manifest.webmanifest, sw.js, icons/
    └── src/
        ├── App.jsx, main.jsx, api.js, data.js, i18n.js, hooks.js, utils.js
        ├── components/          Shared UI components (Nav, Modal, Map, Chat, InstallButton, ...)
        ├── geo/                 Saudi regions / cities / districts and location hook
        ├── pages/               Home, Auth, Donor, Bank, Hospital
        └── styles/
```

---

## 4. Requirements

| Software | Version |
|---|---|
| [XAMPP](https://www.apachefriends.org/) (MySQL / MariaDB + phpMyAdmin) | 8.x |
| [Python](https://www.python.org/downloads/) | 3.10 – 3.12 (tick **"Add Python to PATH"** during installation) |
| [Node.js](https://nodejs.org/) (includes npm) | 18 or later (LTS) |
| Web browser | Google Chrome or Microsoft Edge (recommended for PWA install) |

---

## 5. Installation and Running

### Step 1: Start MySQL
Open the **XAMPP Control Panel** and click **Start** next to **Apache** and **MySQL**.

### Step 2: Create the database
1. Open phpMyAdmin: <http://localhost/phpmyadmin>
2. Go to the **Import** tab and import the files from the `database/` folder **one by one, in this order**:
   1. `schema.sql`. It creates the `drop_of_life` database itself.
   2. `insert_dataset.sql`
   3. `insert_donors.sql`
   4. `insert_history.sql`

> Re-importing `schema.sql` drops and recreates the database. This is a clean way to reset all data.

### Step 3: Configure email (optional)
Inside the `backend/` folder, copy `.env.example` and rename the copy to **`.env`** (exactly `.env`, not `.env.txt`). Then fill in `SMTP_USER` and `SMTP_PASS`. See [section 7](#7-configuration-backendenv).

> Without `.env`, the system still works fully. Emails are skipped, and in-app notifications still appear.

### Step 4: Run the backend (Terminal 1)
```bash
cd backend
pip install -r requirements.txt
python app.py
```
The API runs on **http://localhost:5000**. The first lines show the email status: `[email] مفعّل ✓` means enabled, and `[email] مطفي ✗` means disabled.

Keep this terminal open.

### Step 5: Run the frontend (Terminal 2)
Open a **second** terminal:
```bash
cd drop-of-life-react
npm install
npm run dev
```
Open **http://localhost:5173** in the browser.

> `pip install` and `npm install` are needed only the first time.

### Step 6: Install as an app (PWA)
In Chrome or Edge, click the **Install** button on the site or the install icon in the address bar. On iPhone, use Safari, then **Share** → **Add to Home Screen**.

### Stopping the system
1. Press `Ctrl + C` in both terminals.
2. In XAMPP, click **Stop** on MySQL **before** closing XAMPP or shutting down the computer. This prevents MySQL data corruption.

---

## 6. Test Accounts

The password for **all** seeded accounts is **`Test@1234`**.

| Role | How to sign in | Example |
|---|---|---|
| Blood bank staff | Sign in → Entities → Blood Bank | `staff.bb-187@example.com` |
| Hospital staff | Sign in → Entities → Hospital | `staff.hb-023@example.com` |
| Donor | Register a new donor account from the site (use a real email to receive messages) | – |

Every bank and hospital has an account with the pattern `staff.<id>@example.com`, for example `staff.bb-125@example.com` or `staff.hb-038@example.com`.

> Emails to the seeded `@example.com` addresses are skipped on purpose. Only real addresses receive emails.

---

## 7. Configuration (`backend/.env`)

| Key | Default | Description |
|---|---|---|
| `SMTP_USER` | – | Gmail address used to send emails |
| `SMTP_PASS` | – | Gmail **App Password** (16 characters), not the normal Gmail password. Create one at <https://myaccount.google.com/apppasswords> after enabling 2-Step Verification. |
| `SMTP_HOST` / `SMTP_PORT` | `smtp.gmail.com` / `587` | SMTP server |
| `SITE_URL` | `http://localhost:5173` | Link added at the end of emails |
| `EXPAND_HOURS` | `24` | Hours before a restock call is expanded to 10 new donors |
| `REMIND_HOURS` | `6` | Hours before staff are reminded about an ignored shortage alert |
| `WATCH_SECONDS` | `600` | How often the server checks stock and calls, in seconds |
| `REMINDER_SECONDS` | `300` | How often appointment reminders are checked (1 day and 1 hour before) |
| `HOST` | `127.0.0.1` | Set to `0.0.0.0` to open the site from other devices on the same Wi-Fi |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASS`, `DB_NAME` | `127.0.0.1`, `3306`, `root`, *(empty)*, `drop_of_life` | Database connection (XAMPP defaults; change only if different) |

> ⚠️ `.env` contains a password. Do not upload it to public repositories.

---

## 8. Machine Learning Components

| Component | Algorithm | Purpose |
|---|---|---|
| Shortage prediction (`ml/models/shortage_model.pkl`) | Logistic Regression | Probability that each blood type at a bank will face a shortage within 7 days |
| Demand forecast (`ml/models/demand_model.pkl`) | Random Forest | Weekly demand per blood type, shown as a monthly forecast |
| Donor matching (`backend/matching.py`) | Rule-based weighted score | `0.4 × proximity (within 40 km) + 0.3 × blood-type compatibility + 0.3 × donation experience`. The top 10 eligible donors are called. Donors with an upcoming appointment, or called within the last 24 hours, are skipped. |
| Chatbot (`chat_model/chat_model.pkl`) | Logistic Regression intent classifier (TF-IDF), trained by `chat_model/train_chat_model.py` | Arabic and English questions across 30 intents. Answers use live system data. Results are in `chat_model/metrics.json`. |

> The models were trained with **scikit-learn 1.6.1**. Keep this exact version (it is pinned in `requirements.txt`) so the `.pkl` files load correctly.

To retrain the chatbot model:
```bash
cd chat_model
python train_chat_model.py
```

---

## 9. API Endpoints

All endpoints are under `http://localhost:5000/api`.

| Area | Endpoints |
|---|---|
| Auth | `POST /login`, `POST /password/forgot`, `POST /password/verify`, `POST /password/reset` |
| Blood bank | `GET /banks/<id>/inventory`, `POST /banks/<id>/units`, `GET /banks/<id>/requests`, `POST /banks/<id>/requests/<req>/advance`, `POST /banks/<id>/requests/<req>/call-donors`, `POST /banks/<id>/restock-call`, `GET /banks/<id>/restock-calls`, `GET /banks/<id>/appointments`, `PATCH /appointments/<appt>`, `GET /banks/<id>/forecast`, `GET /banks/<id>/fulfilled`, `GET /banks/<id>/slots`, `GET /banks/near` |
| Hospital | `GET /hospitals/<id>/requests`, `POST /hospitals/<id>/requests`, `POST /hospitals/<id>/requests/<req>/received`, `POST /hospitals/<id>/requests/<req>/transfused` |
| Donor | `POST /donors/register`, `GET /donors/<nid>`, `PATCH /donors/<nid>`, `POST /donors/<nid>/location`, `GET /donors/<nid>/urgent`, `POST /donors/<nid>/respond`, `GET /donors/<nid>/history`, `GET /donors/<nid>/booking`, `POST /donors/<nid>/booking` |
| General | `GET /stats`, `GET /chat/services`, `POST /chat` |

---

## 10. Troubleshooting

| Problem | Solution |
|---|---|
| XAMPP: *"MySQL shutdown unexpectedly"* | MySQL was closed without **Stop** and its data files were damaged. 1) Close XAMPP (Quit). 2) In `C:\xampp\mysql\`, rename `data` to `data_old`. 3) Copy `backup` and name the copy `data`. 4) Start MySQL. 5) Re-import the four SQL files. |
| Port 3306 is in use | Another MySQL service is running. Open `services.msc` and stop **MySQL / MySQL80**. |
| `pip` or `python` is not recognized | Reinstall Python and tick **"Add Python to PATH"**. |
| Site shows no data or "connection error" | Make sure MySQL (XAMPP) and `python app.py` are both running. |
| `[email] مطفي ✗` (emails disabled) | The file must be named exactly `backend/.env`, not `.env.txt`, with a valid App Password. Restart `python app.py` after editing. |
| Email not received | Check the **Spam / Promotions** folders. The backend terminal shows `[email] ✓` for every sent email. |
| Error loading `.pkl` models | Install the pinned version: `pip install scikit-learn==1.6.1` |
| Appointment reminders not sent after re-importing the database | Stop the backend, delete `backend/.reminded.json` (sent-reminders log, recreated automatically), then start it again. |
| Logged out after refreshing the page | Expected behaviour: the session is kept in memory. Sign in again. |
