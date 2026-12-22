/**
 * Vercel Serverless Function: /api/chat
 * Securely proxies chat requests to Gemini while keeping GEMINI_API_KEY private.
 *
 * Environment Variables required:
 *   - GEMINI_API_KEY
 */

const GEMINI_MODEL = 'gemini-3-flash-preview';

export default async function handler(req, res) {
  // Only allow POST requests
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed. Use POST.' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'Server misconfigured: GEMINI_API_KEY is missing.' });
  }

  try {
    const {
      userMessage,
      history = [],
      systemPrompt = 'You are a helpful AI assistant.',
      temperature = 0.4,
      ragChunks = []
    } = req.body || {};

    if (!userMessage || typeof userMessage !== 'string') {
      return res.status(400).json({ error: 'userMessage is required.' });
    }

    // Inject retrieved RAG context into the system prompt
    let fullSystem = systemPrompt;
    if (Array.isArray(ragChunks) && ragChunks.length > 0) {
      const contextBlock = ragChunks
        .slice(0, 5)
        .map((c, i) => `[Source ${i + 1}: ${c.docTitle || 'Document'}]\n${c.text}`)
        .join('\n\n');
      fullSystem += `\n\nUse the following retrieved Knowledge Base context to answer accurately. Cite the source name when relevant:\n\n${contextBlock}`;
    }

    // Build conversation contents array
    const contents = [];
    history.slice(-10).forEach(m => {
      if (m?.content) {
        contents.push({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: String(m.content) }]
        });
      }
    });
    contents.push({ role: 'user', parts: [{ text: userMessage }] });

    const payload = {
      systemInstruction: { parts: [{ text: fullSystem }] },
      contents,
      generationConfig: {
        temperature: Number(temperature) || 0.4,
        maxOutputTokens: 1024
      }
    };

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const apiRes = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    if (!apiRes.ok) {
      const errData = await apiRes.json().catch(() => ({}));
      return res.status(apiRes.status).json({
        error: errData.error?.message || `Gemini API returned HTTP ${apiRes.status}`
      });
    }

    const data = await apiRes.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';

    return res.status(200).json({ reply: text, model: GEMINI_MODEL });
  } catch (err) {
    console.error('Error in /api/chat:', err);
    return res.status(500).json({ error: 'Internal server error processing chat request.' });
  }
}