import express from 'express'
import path from 'node:path'

const app = express()
app.use(express.json({ limit: '2mb' }))

app.post('/api/chat', async (req, res) => {
  const { provider, apiKey, model, messages, baseUrl } = req.body

  if (!apiKey) {
    return res.status(400).json({ error: 'Введите API ключ провайдера в настройках.' })
  }
  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: 'Сообщения не переданы.' })
  }

  try {
    let response
    if (provider === 'anthropic') {
      const system = messages.find((item) => item.role === 'system')?.content
      const anthropicMessages = messages
        .filter((item) => item.role !== 'system')
        .map((item) => ({ role: item.role === 'assistant' ? 'assistant' : 'user', content: item.content }))

      response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          'content-type': 'application/json'
        },
        body: JSON.stringify({
          model: model || 'claude-sonnet-4-20250514',
          max_tokens: 2048,
          ...(system ? { system } : {}),
          messages: anthropicMessages
        })
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error?.message || 'Ошибка Anthropic API')
      return res.json({ content: data.content?.map((item) => item.text).join('\n') || '' })
    }

    if (provider === 'google') {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model || 'gemini-2.5-flash')}:generateContent?key=${encodeURIComponent(apiKey)}`
      const contents = messages
        .filter((item) => item.role !== 'system')
        .map((item) => ({
          role: item.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: item.content }]
        }))
      const systemInstruction = messages.find((item) => item.role === 'system')?.content

      response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...(systemInstruction ? { system_instruction: { parts: [{ text: systemInstruction }] } } : {}),
          contents
        })
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error?.message || 'Ошибка Google API')
      const content = data.candidates?.[0]?.content?.parts?.map((item) => item.text).join('\n') || ''
      return res.json({ content })
    }

    const endpoint = (baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '')
    response = await fetch(`${endpoint}/chat/completions`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${apiKey}`,
        'content-type': 'application/json',
        ...(provider === 'openrouter' ? { 'x-title': 'Neura' } : {})
      },
      body: JSON.stringify({
        model: model || 'gpt-4o-mini',
        messages,
        temperature: 0.7
      })
    })
    const data = await response.json()
    if (!response.ok) throw new Error(data.error?.message || 'Ошибка OpenAI API')
    return res.json({ content: data.choices?.[0]?.message?.content || '' })
  } catch (error) {
    return res.status(502).json({ error: error.message || 'Не удалось получить ответ провайдера.' })
  }
})

app.use(express.static(path.resolve('dist')))
app.use((_req, res) => res.sendFile(path.resolve('dist/index.html')))

const port = Number(process.env.PORT || 3001)
app.listen(port, '0.0.0.0', () => {
  console.log(`Neura server listening on http://0.0.0.0:${port}`)
})
