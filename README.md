# JARVI — Hinglish AI Voice Assistant PWA 💕

A mobile-first Progressive Web App (PWA) AI voice companion with a friendly, sweet, romantic, playfully naughty, and cute *gusselu* Hinglish personality.

## Features
- **Expressive Hinglish Personality**: Dynamic mood engine (`Sweet`, `Romantic`, `Naughty`, `Gusselu`) with an affection meter.
- **Free Browser Voice & Mic**: Built-in Web Speech API (`SpeechSynthesis` & `SpeechRecognition`) tuned for `en-IN` / `hi-IN` Hinglish conversation with mood-based pitch/speed adjustments.
- **Gemini AI + Instant Demo Mode**: Works out of the box in offline Hinglish Demo Mode, or connect your free [Google AI Studio](https://aistudio.google.com/apikey) Gemini API key inside **Settings (⚙️)** (stored locally in your browser's `localStorage`).
- **PWA Installable**: Includes `manifest.webmanifest`, `sw.js`, and SVG app icon for Add-to-Home-Screen support.

## Run Locally
Serve the folder over HTTP/HTTPS (needed for Service Worker & microphone permissions):

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080` in Chrome or Android Chrome.
