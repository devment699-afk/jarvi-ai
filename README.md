# JARVI — Hinglish AI Voice Assistant PWA 💕

A mobile-first Progressive Web App (PWA) AI voice companion with a friendly, sweet, romantic, playfully naughty, and cute *gusselu* Hinglish personality.

## Features
- **Expressive Hinglish Personality**: Dynamic mood engine (`Sweet`, `Romantic`, `Naughty`, `Gusselu`) with an affection meter.
- **Proper Indian Female Voice (`Sarvam AI Bulbul v3` + `hi-IN` Fallback)**: Supports natural Indian Hinglish voices (`Ishita`, `Priya`, `Simran`, `Kavya`, `Shreya`, etc.) via Sarvam AI API key in Settings, plus `hi-IN` prioritized Web Speech API fallback.
- **Smart Coding Mode (C, C++, Python, Java & More)**: Explains bugs & algorithms in Hinglish, renders formatted code blocks with a one-tap Copy button, and speaks only the explanation (skipping raw syntax).
- **Smart Mic Unlock + Voice Recorder Fallback**: Automatically unlocks Chrome microphone permission via `getUserMedia` and falls back to `MediaRecorder` → Gemini native audio input if browser STT is unavailable.
- **Gemini AI + Instant Demo Mode**: Works out of the box in offline Hinglish Demo Mode, or connect your free [Google AI Studio](https://aistudio.google.com/apikey) Gemini API key inside **Settings (⚙️)** (stored locally in your browser's `localStorage`).
- **PWA Installable**: Includes `manifest.webmanifest`, network-first `sw.js`, and SVG app icon for Add-to-Home-Screen support.

## Mic Troubleshooting (Android)
- Open the live HTTPS URL directly in **Google Chrome** (in-app previews/WebViews often block microphone access).
- Ensure **Android Settings → Apps → Chrome → Permissions → Microphone** is set to **Allow**, and site permission in Chrome's address bar isn't blocked.

## Run Locally
Serve the folder over HTTP/HTTPS (needed for Service Worker & microphone permissions):

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080` in Chrome or Android Chrome.
