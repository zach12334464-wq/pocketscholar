# PocketScholar 🚀

> The AI study companion built for Caribbean CSEC students — works fully offline, no internet required.

PocketScholar runs a real AI model on your device (Gemma 2B) so students in low-connectivity areas can still get help with their studies. When online, it upgrades to Groq/Gemini APIs for faster, smarter responses.

---

## 🎯 Features

- **Offline AI Chat** — Notebook & Ask modes powered by on-device Gemma 2B model
- **Voice Input** — Press the mic, speak your question, it transcribes and sends automatically
- **Offline Quizzes** — Subject packs for Math, Science, History and more
- **Explore Library** — Download textbooks and subject content for offline use
- **Spaced Repetition Memory** — AI remembers what you've studied and quizzes you smartly
- **Supabase Auth** — Secure login with cloud sync across devices
- **Model Auto-Download** — Gemma 2B model downloads automatically on first launch (2.1GB)
- **Fallback Intelligence** — Seamlessly switches between on-device and Groq API based on connectivity

---

## 🧠 Tech Stack

| Layer | Technology |
|---|---|
| Framework | React Native + Expo SDK 54 |
| Language | TypeScript |
| On-device AI | llama.rn + Gemma 2B (quantized) |
| Online AI | Groq API (llama-3.3-70b) + Gemini |
| Auth & DB | Supabase |
| Content API | Custom REST API (Render) — 11 aggregated sources |
| Local Storage | AsyncStorage |
| Build | EAS Build (preview + production profiles) |

---

## 🚀 Quick Start (Local Development)

### 1. Install Dependencies

\`\`\`bash
npm install
\`\`\`

### 2. Setup API Keys
Get your free keys:
- Groq API Key
- Google Gemini API Key

Create \`.env.local\`:

\`\`\`env
EXPO_PUBLIC_GROQ_API_KEY=your_groq_key_here
EXPO_PUBLIC_GEMINI_API_KEY=your_gemini_key_here
\`\`\`

### 3. Start Development Server

\`\`\`bash
npx expo start
\`\`\`

---

## 📦 Building the APK
### Preview Build (APK)

\`\`\`bash
eas build -p android --profile preview
\`\`\`

### Production Build

\`\`\`bash
eas build -p android --profile production
\`\`\`

Note: First launch will prompt a 2.1GB model download over WiFi. Subsequent launches are fully offline.

---

## 🏗️ Architecture

\`\`\`text
PocketScholar
├── On-device AI (llama.rn + Gemma 2B)   ← offline mode
├── Groq API (llama-3.3-70b-versatile)    ← online fallback
├── Custom Content API (Render)            ← 11 knowledge sources
├── Supabase                               ← auth + cloud sync
└── AsyncStorage                           ← local persistence
\`\`\`

---

## 🌍 Built For
Caribbean and Jamaican CSEC students who deserve access to AI-powered study tools — regardless of their internet connection.
Built by CXI13 🇯🇲

## 📄 License
MIT
