export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const { text, mode } = req.body || {};
  if (!text || !["toThanglish", "toTamil"].includes(mode))
    return res.status(400).json({ error: "Bad request" });
  if (!process.env.GEMINI_KEY)
    return res.status(500).json({ error: "GEMINI_KEY set pannala" });

  const prompt = mode === "toThanglish"
    ? `Convert this Tamil text to casual Thanglish (Tamil written in English letters, the way people type on WhatsApp). Keep the same meaning and tone. Output ONLY the converted text, nothing else.\n\n${text}`
    : `The following is a casual Thanglish WhatsApp message (Tamil typed in English letters, may contain English words and emojis). Convert it to natural Tamil script so it can be read aloud by a Tamil text-to-speech voice. Write English words in Tamil script too. It may contain several messages on separate lines; keep the order and convert all of them. Ignore timestamps and sender names. Remove emojis. Output ONLY the Tamil text, nothing else.\n\n${text}`;

  try {
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent?key=${process.env.GEMINI_KEY}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.2 }
        })
      }
    );
    const d = await r.json();
    const out = d?.candidates?.[0]?.content?.parts?.filter(p => !p.thought).map(p => p.text).join("").trim();
    if (!out) return res.status(502).json({ error: d?.error?.message || "Empty reply" });
    res.status(200).json({ out });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}
