# PowerHouse Management Portal

Future Fashion (Pvt) Ltd ke Power House ka operations system — staff, duty
roster, tasks, electrical panels, machines, diesel/fuel, WAPDA records,
diesel alerts aur notifications.

**Live:** https://powerhouse-app-eight.vercel.app

## Structure

| Folder | Kya hai |
|---|---|
| `frontend/` | React 18 + Vite + Tailwind PWA (Vercel pr deploy) |
| `frontend/api/` | Vercel serverless functions (AI assistant, machine image) — `firebase-admin` sirf yahan server-side use hota hai |
| `backend/` | Express server (Railway, Docker) + Socket.io realtime |
| `functions/` | Firebase Cloud Functions |
| `firestore.rules` | Firestore security rules (neeche note dekho) |
| `storage.rules` | Firebase Storage rules |

## Frontend chalana

```bash
cd frontend
npm install
npm run dev      # local development
npm run build    # production build (Vercel yehi chalata hai)
```

Firebase config `frontend/.env` mein `VITE_FIREBASE_*` variables se aati hai
(`frontend/.env.example` dekho). Project `powerhouse-app-47c4a` verified hai —
galat project id ho to app console mein error degi.

## Auth

- Asal login source **Firebase Auth** hai. `localStorage` mein sirf user
  profile/role cache hota hai (`frontend/src/utils/auth.js`).
- App start pr `onAuthStateChanged` cache ko Firebase session se milata hai:
  session khatam ho ya uid mismatch ho to cache saaf ho jata hai.
- Roles: `superadmin`, `admin`, `electrician`, `staff`, `cro`
  (`powerhouse_users/{uid}` document mein).

## Firestore rules — zaroori note

Repo push se Firestore rules **deploy nahi hotay**. `firestore.rules` change
krne ke baad Firebase Console se publish krna parta hai:

1. https://console.firebase.google.com → project `powerhouse-app-47c4a`
2. Build → Firestore Database → **Rules** tab
3. Repo ki `firestore.rules` ka poora content paste kro
4. **Publish** dabao

Rules ka khulasa: public dashboard ke liye panels/machines/fuel entries
read-only public hn; fuel/WAPDA/duty writes sirf admin; tasks staff update
kr sakta hai lekin delete sirf admin; har user sirf apni FCM token aur
notifications dekh sakta hai; baqi sab default deny.

## Diesel / fuel estimate

Generator fuel estimate rate curve: `rate (L/h) = 0.002 × ratedKVA × load%`.
kWh enter ho to load asal kWh se banta hai. kWh na ho to estimated load
**52%** lagta hai — ye December 2026 ke asal data se calibrate kiya gaya hai
(generator diesel 14,525 L; runtime 1400 kVA 45:43, 1020 kVA 46:15,
650 kVA 43:31; purana 50% assumption 13,946 L deta tha, yani -4.0%).
Per-generator kWh record honay pr is calibration ko dobara check kro.
Detail `frontend/src/FuelManagement.jsx` ke comment mein hai.

## Offline

Firestore persistent local cache (multi-tab) on hai — net band honay pr
pehle se load data dikhta hai aur writes sync queue mein rehti hn.
