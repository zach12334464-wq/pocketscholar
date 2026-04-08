# PocketScholar 🚀

PocketScholar is an Expo/React Native app for students featuring **offline AI chat**, quizzes, offline content library, and more. Works fully offline with on-device Gemma-2-2B model + online Groq/Gemini APIs.

## 🎯 Features
- **Offline AI Chat** (Notebook/Ask modes) with Gemma 2B model
- **Offline Quizzes** with subject packs (math, science, history)
- **Explore Library** - Downloadable offline textbooks/subjects  
- **Supabase Auth** + cloud sync
- **Model Auto-Download** on first launch (2.1GB)
- Preview/production EAS builds

## 🚀 Quick Start (Local Development)

### 1. Install Dependencies
```bash
npm install
```

### 2. Setup API Keys (Required for Online AI)
1. Get keys:
   - [Groq API Key](https://console.groq.com/keys) (free tier)
   - [Google Gemini API Key](https://aistudio.google.com/app/apikey)
2. Create `.env.local`:
```
EXPO_PUBLIC_GROQ_API_KEY=your_groq_key_here
EXPO_PUBLIC_GEMINI_API_KEY=your_gemini_key_here
```
3. Add to `eas.json` preview env (see Preview Builds below)

### 3. Run Development Server
```bash
npx expo start
```
- Android emulator: `a`
- iOS simulator: `i`  
- Tunnel (phone): `npx expo start --tunnel`

**First Launch:** App auto-downloads 2.1GB Gemma model (~5-10min on WiFi).

## 🔧 Preview Builds (APK)

### Update eas.json env with your keys:
```json
\"preview\": {
  \"distribution\": \"internal\",
  \"env\": {
    \"EXPO_PUBLIC_MINI_MODEL_URL\": \"https://huggingface.co/bartowski/gemma-2-2b-it-GGUF/resolve/main/gemma-2-2b-it-Q4_K_M.gguf\",
    \"EXPO_PUBLIC_MINI_MODEL_FILENAME\": \"gemma-2-2b-it-Q4_K_M.gguf\",
    \"EXPO_PUBLIC_GROQ_API_KEY\": \"gsk_your_actual_groq_key\",
    \"EXPO_PUBLIC_GEMINI_API_KEY\": \"your_actual_gemini_key\"
  },
  ...
}
```

### Build APK:
```bash
npx eas-cli build --platform android --profile preview
```
**Note:** EAS login required first: `npx eas-cli login`

Download APK from [Expo dashboard](https://expo.dev) → Install on phone.

## 📱 Usage Guide

### On First Launch
1. **Splash Screen** → Auth (Supabase email/password)
2. **Download Screen** auto-shows if model not downloaded
3. **Onboarding** → Main app

### Core Features
| Screen | Icon | Description |
|--------|------|-------------|
| **Chat** ☆ | Notebook | Offline AI notebook |
| **Ask** ◉ | Q&A | Online/offline AI questions |
| **Quiz** ⊞ | Practice | Offline subject quizzes |
| **Explore** ◎ | Library | Download subjects/books |
| **Library** ◣ | Offline | Saved content |
| **Settings** ⚙️ | Config | Model updates, sign out |

### Offline Mode
- Toggle via `expo start --offline`
- All features work (slower AI generation)

## 🛠 Troubleshooting

**Download screen not showing?**
- Already fixed: `splash.tsx` → `getSignedInStartupRoute()` → checks `checkModelDownloaded()` → `/offline-ai-setup`
- Delete model: `rm -rf ~/Library/Developer/CoreSimulator/Devices/*/data/Containers/Data/Application/*/Documents/models/` (iOS sim)

**Model download fails:**
- Check WiFi/storage space (2.1GB)
- Manual trigger: `/offline-ai-setup`

**Build errors:**
```bash
npx expo install --fix
eas build:clear-cache
```

## 📚 Scripts
```bash
npm start                    # Dev server
npm run eas:build:apk       # Preview APK  
npm run android:offline     # Android offline
npm run start:phone         # Tunnel for phone
```

## 🔒 Environment Variables
| Var | Source | Purpose |
|-----|--------|---------|
| `EXPO_PUBLIC_GROQ_API_KEY` | Groq | Fast online inference |
| `EXPO_PUBLIC_GEMINI_API_KEY` | Gemini | Online AI backup |
| `EXPO_SUPABASE_URL` | Supabase | Auth (auto-config) |
| `EXPO_SUPABASE_ANON_KEY` | Supabase | Auth (auto-config) |

## 🤝 Contributing
1. Fork → Clone → `npm install`
2. Dev: `npx expo start`
3. APK: `npm run eas:build:apk` 
4. PR with feature branch

## 📄 License
MIT
