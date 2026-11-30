# Tamil Helper (PWA)
- 🎤 Tamil voice -> Thanglish text (copy / WhatsApp)
- 🔊 Thanglish text -> Tamil voice (also via Share from WhatsApp)

## Deploy (free)
1. Get key: https://aistudio.google.com/apikey
2. Push this folder to GitHub, import in vercel.com (no build settings needed)
3. Vercel > Settings > Environment Variables > GEMINI_KEY = your key > Redeploy
4. Friend's Android Chrome: open URL > menu > "Install app"
5. WhatsApp msg long-press > Forward/Share > "Pesu"

Local test: `npm i -g vercel && vercel dev` (put GEMINI_KEY in .env.local)

## Multiple messages
WhatsApp: long-press msg, tap others to select, tap 3 dots > Copy. Open app, tap the blue button (reads clipboard), all messages are read in order.
# tamil-helper
