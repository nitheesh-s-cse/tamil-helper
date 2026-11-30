const BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models";
const TEXT_MODEL = "gemini-flash-lite-latest";
const TTS_MODELS = ["gemini-3.8-flash-tts", "gemini-3.8-flash-lite-tts"];
const TTS_VOICE = "Aoede";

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

async function convertText(text, mode) {
  const prompt = mode === "toThanglish"
    ? `Convert this Tamil text to casual Thanglish (Tamil written in English letters, the way people type on WhatsApp). Keep the same meaning and tone. Output ONLY the converted text, nothing else.\n\n${text}`
    : `Convert this casual Thanglish WhatsApp message into natural everyday spoken Tamil (பேச்சுத் தமிழ் / colloquial conversational Tamil, NOT formal or literary Tamil) so it sounds smooth and natural when spoken aloud. Write English words phonetically in Tamil script (e.g., ஓகே, ஆபீஸ், மீட்டிங், மெசேஜ்) so they flow naturally in speech. Use natural commas and periods for speech pauses. Keep multiple messages in order on separate lines. Ignore timestamps and sender names. Remove emojis. Output ONLY the Tamil text, nothing else.\n\n${text}`;

  const { data } = await callGemini(TEXT_MODEL, {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.2 }
  });
  const out = data?.candidates?.[0]?.content?.parts
    ?.filter(p => !p.thought)
    .map(p => p.text)
    .join("")
    .trim();
  if (!out) throw new Error(data?.error?.message || "Empty reply");
  return out;
}

async function synthesizeSpeech(text) {
  let lastErr = "TTS failed";
  for (const model of TTS_MODELS) {
    const { ok, data } = await callGemini(model, {
      contents: [{ parts: [{ text }] }],
      generationConfig: {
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
      return { audio, mime };
    }
    lastErr = data?.error?.message || lastErr;
  }
  throw new Error(lastErr);
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const { text, mode } = req.body || {};
  if (!text || !["toThanglish", "toTamil", "tts"].includes(mode))
    return res.status(400).json({ error: "Bad request" });
  if (!process.env.GEMINI_KEY)
    return res.status(500).json({ error: "GEMINI_KEY set pannala" });

  try {
    if (mode === "tts") {
      const { audio, mime } = await synthesizeSpeech(text);
      res.setHeader("Content-Type", mime);
      res.setHeader("Cache-Control", "no-store");
      return res.status(200).send(audio);
    }
    const out = await convertText(text, mode);
    return res.status(200).json({ out });
  } catch (e) {
    return res.status(502).json({ error: e.message });
  }
}
