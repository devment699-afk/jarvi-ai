/**
 * Google Gemini API Client for Jarvi
 */

import { buildSystemPrompt, parseMoodTag } from './persona.js';

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

export async function askGemini({
  apiKey,
  model = 'gemini-2.5-flash',
  history = [],
  userMessage = '',
  userAudio = null,
  settings,
  currentMood,
  affection
}) {
  const cleanKey = (apiKey || '').trim();
  if (!cleanKey) {
    throw new Error('NO_API_KEY');
  }

  const systemText = buildSystemPrompt(settings, currentMood, affection);
  const recentHistory = history.slice(-16).map((item) => ({
    role: item.role === 'user' ? 'user' : 'model',
    parts: [{ text: item.text }]
  }));

  const userParts = [];
  if (userAudio?.base64 && userAudio?.mimeType) {
    userParts.push({
      inlineData: {
        mimeType: userAudio.mimeType,
        data: userAudio.base64
      }
    });
    userParts.push({
      text: userMessage || 'User ne yeh voice note bheja hai. Dhyaan se suno aur Jarvi ke style mein Hinglish reply do.'
    });
  } else {
    userParts.push({ text: userMessage });
  }

  recentHistory.push({
    role: 'user',
    parts: userParts
  });

  const payload = {
    systemInstruction: {
      parts: [{ text: systemText }]
    },
    contents: recentHistory,
    generationConfig: {
      temperature: 0.9,
      topP: 0.95,
      maxOutputTokens: 1200
    }
  };

  const endpoint = `${GEMINI_BASE}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cleanKey)}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  if (!res.ok) {
    let errMsg = `Gemini API error (${res.status})`;
    try {
      const errData = await res.json();
      if (errData?.error?.message) errMsg = errData.error.message;
    } catch {
      // ignore json parse failure
    }
    throw new Error(errMsg);
  }

  const data = await res.json();
  const rawReply = data?.candidates?.[0]?.content?.parts
    ?.map((p) => p.text || '')
    .join('')
    .trim();

  if (!rawReply) {
    throw new Error('Jarvi ko reply nahi mila — shayad safety filter ya empty response aaya.');
  }

  const parsed = parseMoodTag(rawReply, currentMood);
  return {
    mood: parsed.mood,
    text: parsed.text
  };
}
