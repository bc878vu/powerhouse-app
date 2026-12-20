# PowerHouse Management Portal — Frontend

React 18 + Vite + Tailwind CSS PWA. Poori documentation repo ke root
`README.md` mein hai.

```bash
npm install
npm run dev
npm run build
```

Firebase config `.env` mein `VITE_FIREBASE_*` variables se aati hai
(`.env.example` dekho). `api/` folder Vercel serverless functions hai —
`firebase-admin` sirf wahan server-side use hota hai, browser bundle mein nahi.
