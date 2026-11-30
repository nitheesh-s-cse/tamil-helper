const BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models";
const TEXT_MODELS = [
  "gemini-3.1-flash-lite",
  "gemini-3-flash-preview",
  "gemini-3.6-flash",
  "gemini-3.8-flash"
];
const NO_THINKING_MODELS = new Set(["gemini-3-flash-preview", "gemini-3.6-flash", "gemini-3.8-flash"]);
const STT_MODELS = ["gemini-3.5-transcribe", ...TEXT_MODELS];
const ELEVEN_MODELS = new Set(["eleven_flash_v2_5", "eleven_v3"]);
const ELEVEN_VOICE = process.env.ELEVENLABS_VOICE_ID || "EXAVITQu4vr4xnSDxMaL";
const TTS_MODELS = [
  "eleven_flash_v2_5",
  "eleven_v3",
  "gemini-3.1-flash-tts-preview",
  "gemini-3.8-flash-tts",
  "gemini-3.8-flash-lite-tts"
];
const TTS_VOICE = "Aoede";

function prioritize(list, preferred) {
  return preferred && list.includes(preferred)
    ? [preferred, ...list.filter(m => m !== preferred)]
    : list;
}

function pcmToWav(pcmBuffer, sampleRate = 24000, channels = 1) {
  const header = Buffer.alloc(44);
  const byteRate = sampleRate * channels * 2;
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(channels * 2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcmBuffer.length, 40);
  return Buffer.concat([header, pcmBuffer]);
}

async function callGemini(model, body) {
  const r = await fetch(`${BASE_URL}/${model}:generateContent?key=${process.env.GEMINI_KEY}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  return { ok: r.ok, status: r.status, data: await r.json() };
}

async function generateText(models, parts, temperature = 0.1) {
  let lastErr = "Empty reply";
  for (const model of models) {
    const generationConfig = { temperature };
    if (NO_THINKING_MODELS.has(model)) generationConfig.thinkingConfig = { thinkingBudget: 0 };
    const { ok, data } = await callGemini(model, {
      contents: [{ parts }],
      generationConfig
    });
    const out = data?.candidates?.[0]?.content?.parts
      ?.filter(p => !p.thought)
      .map(p => p.text)
      .join("")
      .trim();
    if (ok && out) return { out, model };
    lastErr = data?.error?.message || lastErr;
  }
  throw new Error(lastErr);
}

async function convertText(text, mode, preferredModel) {
  const prompt = mode === "toThanglish"
    ? `Convert this Tamil text to casual Thanglish (spoken Tamil words written in English letters, the way people type on WhatsApp, e.g., "naan veetuku vandhuten", "enna panringa"). Do NOT translate Tamil into English—transliterate the Tamil words naturally and keep any English words as English. Output ONLY the Thanglish text, nothing else.\n\n${text}`
    : `Convert this casual Thanglish WhatsApp message into natural everyday spoken Tamil (பேச்சுத் தமிழ்) so it can be read aloud accurately. NEVER guess or replace an English word, slang, or name with a different Tamil word (for example: "Periods" -> "பீரியட்ஸ்", NEVER "பெரியம்மா"; "ammu" -> "அம்மு"; "la irunthu" -> "ல இருந்து"). Transliterate every English word and name faithfully into Tamil script. Use natural commas for speech pauses. Keep multiple messages in order on separate lines. Ignore timestamps and sender names. Remove emojis. Output ONLY the Tamil text, nothing else.\n\n${text}`;
  return generateText(prioritize(TEXT_MODELS, preferredModel), [{ text: prompt }], 0.1);
}

async function audioToThanglish(audio, mimeType, preferredModel) {
  const cleanMime = (mimeType || "audio/webm").split(";")[0].trim();
  const prompt = `Listen carefully to the Tamil / Tanglish speech in this audio. Transcribe word-for-word exactly what the speaker said (keep mixed English words as English). Output ONLY the transcription, nothing else.`;
  const { out: transcript, model: sttModel } = await generateText(
    STT_MODELS,
    [{ inlineData: { mimeType: cleanMime, data: audio } }, { text: prompt }],
    0
  );
  if (/[\u0B80-\u0BFF]/.test(transcript)) return convertText(transcript, "toThanglish", preferredModel);
  return { out: transcript, model: sttModel };
}

async function callElevenLabs(text, modelId) {
  const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${ELEVEN_VOICE}`, {
    method: "POST",
    headers: {
      "xi-api-key": process.env.ELEVENLABS_KEY,
      "Content-Type": "application/json",
      "Accept": "audio/mpeg"
    },
    body: JSON.stringify({ text, model_id: modelId, language_code: "ta" })
  });
  if (!r.ok) {
    const errText = await r.text();
    let msg = `ElevenLabs ${r.status}`;
    try { msg = JSON.parse(errText)?.detail?.message || msg; } catch {}
    throw new Error(msg);
  }
  return { audio: Buffer.from(await r.arrayBuffer()), mime: "audio/mpeg", model: modelId };
}

async function synthesizeSpeech(text, preferredTtsModel) {
  let lastErr = "TTS failed";
  for (const model of prioritize(TTS_MODELS, preferredTtsModel)) {
    if (ELEVEN_MODELS.has(model)) {
      if (!process.env.ELEVENLABS_KEY) { lastErr = "ELEVENLABS_KEY set pannala"; continue; }
      try { return await callElevenLabs(text, model); }
      catch (e) { lastErr = e.message || lastErr; continue; }
    }
    if (!process.env.GEMINI_KEY) { lastErr = "GEMINI_KEY set pannala"; continue; }
    const { ok, data } = await callGemini(model, {
      contents: [{ parts: [{ text }] }],
      generationConfig: {
        temperature: 0.2,
        responseModalities: ["AUDIO"],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: TTS_VOICE } } }
      }
    });
    const inline = data?.candidates?.[0]?.content?.parts?.find(p => p.inlineData)?.inlineData;
    if (ok && inline?.data) {
      let audio = Buffer.from(inline.data, "base64");
      let mime = inline.mimeType || "audio/wav";
      if (mime.startsWith("audio/l16") || mime.startsWith("audio/pcm")) {
        const rateMatch = mime.match(/rate=(\d+)/);
        const chMatch = mime.match(/channels=(\d+)/);
        audio = pcmToWav(audio, rateMatch ? Number(rateMatch[1]) : 24000, chMatch ? Number(chMatch[1]) : 1);
        mime = "audio/wav";
      }
      return { audio, mime, model };
    }
    lastErr = data?.error?.message || lastErr;
  }
  throw new Error(lastErr);
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const { text, mode, audio, mimeType, model, ttsModel } = req.body || {};
  if (!["toThanglish", "toTamil", "tts", "audioToThanglish"].includes(mode))
    return res.status(400).json({ error: "Bad request" });
  if (mode !== "tts" && !process.env.GEMINI_KEY)
    return res.status(500).json({ error: "GEMINI_KEY set pannala" });

  try {
    if (mode === "audioToThanglish") {
      if (!audio) return res.status(400).json({ error: "Audio missing" });
      const { out, model: used } = await audioToThanglish(audio, mimeType, model);
      return res.status(200).json({ out, model: used });
    }
    if (!text) return res.status(400).json({ error: "Bad request" });
    if (mode === "tts") {
      const { audio: wav, mime, model: used } = await synthesizeSpeech(text, ttsModel);
      res.setHeader("Content-Type", mime);
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Model-Used", used);
      return res.status(200).send(wav);
    }
    const { out, model: used } = await convertText(text, mode, model);
    return res.status(200).json({ out, model: used });
  } catch (e) {
    return res.status(502).json({ error: e.message });
  }
}
