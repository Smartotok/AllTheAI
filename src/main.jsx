import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Capacitor, CapacitorHttp } from '@capacitor/core'
import {
  ArrowUp,
  Bot,
  ChevronDown,
  Eye,
  EyeOff,
  Menu,
  MoreHorizontal,
  Paperclip,
  Plus,
  Settings,
  Sparkles,
  Trash2,
  X
} from 'lucide-react'
import './styles.css'

const providers = {
  openai: {
    name: 'OpenAI',
    model: 'gpt-4o-mini',
    models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1'],
    baseUrl: 'https://api.openai.com/v1'
  },
  openrouter: {
    name: 'OpenRouter',
    model: 'openai/gpt-4o-mini',
    baseUrl: 'https://openrouter.ai/api/v1'
  },
  anthropic: {
    name: 'Anthropic',
    model: 'claude-sonnet-4-20250514',
    models: ['claude-sonnet-4-20250514', 'claude-3-7-sonnet-latest', 'claude-3-5-haiku-latest']
  },
  google: {
    name: 'Google',
    model: 'gemini-2.5-flash',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash']
  }
}

const initialChats = [
  { id: '1', title: 'Новый чат', messages: [] }
]
const systemPrompt = 'Отвечай ясно, по-русски и структурированно. Используй краткие и полезные формулировки.'

async function sendNativeRequest(config, messages) {
  const headers = { 'content-type': 'application/json' }
  let url
  let data

  if (config.provider === 'anthropic') {
    url = 'https://api.anthropic.com/v1/messages'
    headers['x-api-key'] = config.apiKey
    headers['anthropic-version'] = '2023-06-01'
    const system = messages.find((message) => message.role === 'system')?.content
    data = {
      model: config.model,
      max_tokens: 2048,
      ...(system ? { system } : {}),
      messages: messages.filter((message) => message.role !== 'system')
    }
  } else if (config.provider === 'google') {
    url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.model)}:generateContent?key=${encodeURIComponent(config.apiKey)}`
    const system = messages.find((message) => message.role === 'system')?.content
    data = {
      ...(system ? { system_instruction: { parts: [{ text: system }] } } : {}),
      contents: messages.filter((message) => message.role !== 'system').map((message) => ({
        role: message.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: message.content }]
      }))
    }
  } else {
    const endpoint = (config.baseUrl || providers[config.provider].baseUrl).replace(/\/$/, '')
    url = `${endpoint}/chat/completions`
    headers.authorization = `Bearer ${config.apiKey}`
    if (config.provider === 'openrouter') headers['x-title'] = 'Neura'
    data = { model: config.model, messages, temperature: 0.7 }
  }

  const response = await CapacitorHttp.post({ url, headers, data, connectTimeout: 30000, readTimeout: 60000 })
  const result = typeof response.data === 'string' ? JSON.parse(response.data) : response.data
  if (response.status < 200 || response.status >= 300) {
    throw new Error(result.error?.message || `Ошибка API (${response.status})`)
  }

  if (config.provider === 'anthropic') {
    return result.content?.map((item) => item.text).join('\n') || ''
  }
  if (config.provider === 'google') {
    return result.candidates?.[0]?.content?.parts?.map((item) => item.text).join('\n') || ''
  }
  return result.choices?.[0]?.message?.content || ''
}

function App() {
  const [chats, setChats] = useState(() => JSON.parse(localStorage.getItem('neura-chats') || 'null') || initialChats)
  const [activeId, setActiveId] = useState(() => localStorage.getItem('neura-active') || '1')
  const [config, setConfig] = useState(() => JSON.parse(localStorage.getItem('neura-config') || 'null') || {
    provider: 'openai',
    apiKey: '',
    model: providers.openai.model,
    baseUrl: providers.openai.baseUrl
  })
  const [draft, setDraft] = useState('')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [showKey, setShowKey] = useState(false)
  const [busy, setBusy] = useState(false)
  const bottomRef = useRef(null)

  const activeChat = useMemo(
    () => chats.find((chat) => chat.id === activeId) || chats[0],
    [chats, activeId]
  )

  useEffect(() => {
    localStorage.setItem('neura-chats', JSON.stringify(chats))
  }, [chats])
  useEffect(() => {
    localStorage.setItem('neura-active', activeId)
  }, [activeId])
  useEffect(() => {
    localStorage.setItem('neura-config', JSON.stringify(config))
  }, [config])
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [activeChat?.messages, busy])

  function createChat() {
    const id = crypto.randomUUID()
    setChats((current) => [{ id, title: 'Новый чат', messages: [] }, ...current])
    setActiveId(id)
    setSidebarOpen(false)
  }

  function deleteChat(id) {
    setChats((current) => {
      const next = current.filter((chat) => chat.id !== id)
      if (next.length === 0) next.push({ id: crypto.randomUUID(), title: 'Новый чат', messages: [] })
      if (id === activeId) setActiveId(next[0].id)
      return next
    })
  }

  function selectProvider(provider) {
    setConfig((current) => ({
      ...current,
      provider,
      model: providers[provider].model,
      baseUrl: providers[provider].baseUrl || current.baseUrl
    }))
  }

  async function sendMessage() {
    const text = draft.trim()
    if (!text || busy) return

    const userMessage = { role: 'user', content: text }
    const chatMessages = [...activeChat.messages, userMessage]
    setDraft('')
    setChats((current) => current.map((chat) =>
      chat.id === activeChat.id
        ? {
            ...chat,
            title: chat.messages.length === 0 ? text.slice(0, 32) : chat.title,
            messages: chatMessages
          }
        : chat
    ))

    setBusy(true)
    try {
      const messages = [
        { role: 'system', content: systemPrompt },
        ...chatMessages
      ]
      let content

      if (Capacitor.isNativePlatform()) {
        content = await sendNativeRequest(config, messages)
      } else {
        const response = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
          provider: config.provider,
          apiKey: config.apiKey,
          model: config.model,
          baseUrl: config.baseUrl,
            messages
          })
        })
        const result = await response.json()
        if (!response.ok) throw new Error(result.error || 'Не удалось получить ответ')
        content = result.content
      }

      setChats((current) => current.map((chat) =>
        chat.id === activeChat.id
          ? { ...chat, messages: [...chatMessages, { role: 'assistant', content }] }
          : chat
      ))
    } catch (error) {
      setChats((current) => current.map((chat) =>
        chat.id === activeChat.id
          ? { ...chat, messages: [...chatMessages, { role: 'error', content: error.message }] }
          : chat
      ))
    } finally {
      setBusy(false)
    }
  }

  function handleKeyDown(event) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      sendMessage()
    }
  }

  return (
    <div className="app-shell">
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="brand-row">
          <div className="brand-mark"><Sparkles size={18} /></div>
          <span>neura</span>
          <button className="icon-button sidebar-close" onClick={() => setSidebarOpen(false)} aria-label="Закрыть меню"><X size={18} /></button>
        </div>

        <button className="new-chat" onClick={createChat}>
          <Plus size={18} />
          Новый чат
          <span className="shortcut">⌘ K</span>
        </button>

        <nav className="chat-list">
          <div className="chat-section-title">Недавние</div>
          {chats.map((chat) => (
            <button
              key={chat.id}
              className={`chat-item ${chat.id === activeChat.id ? 'active' : ''}`}
              onClick={() => { setActiveId(chat.id); setSidebarOpen(false) }}
            >
              <span>{chat.title}</span>
              {chat.id === activeChat.id && (
                <span
                  className="chat-delete"
                  role="button"
                  tabIndex={0}
                  aria-label="Удалить чат"
                  onClick={(event) => { event.stopPropagation(); deleteChat(chat.id) }}
                  onKeyDown={(event) => { if (event.key === 'Enter') deleteChat(chat.id) }}
                ><MoreHorizontal size={16} /></span>
              )}
            </button>
          ))}
        </nav>

        <button className="settings-button" onClick={() => setSettingsOpen(true)}>
          <Settings size={18} />
          Настройки
        </button>
      </aside>

      {sidebarOpen && <button className="backdrop" onClick={() => setSidebarOpen(false)} aria-label="Закрыть" />}

      <main className="main-panel">
        <header className="topbar">
          <button className="icon-button menu-button" onClick={() => setSidebarOpen(true)} aria-label="Меню"><Menu size={20} /></button>
          <button className="model-picker" onClick={() => setSettingsOpen(true)}>
            <span>{providers[config.provider].name}</span>
            <strong>{config.model}</strong>
            <ChevronDown size={15} />
          </button>
          <button className="icon-button top-settings" onClick={() => setSettingsOpen(true)} aria-label="Настройки"><Settings size={18} /></button>
        </header>

        <section className="conversation">
          {activeChat.messages.length === 0 ? (
            <div className="empty-state">
              <div className="empty-mark"><Sparkles size={28} /></div>
              <h1>Чем займёмся сегодня?</h1>
              <p>Спросите о чём угодно или выберите готовый сценарий.</p>
              <div className="prompt-grid">
                {[
                  ['Напиши и улучши', 'Помощь с текстом и формулировками'],
                  ['Разбери задачу', 'Планирование и пошаговое решение'],
                  ['Исследуй тему', 'Краткое объяснение сложной темы'],
                  ['Найди идеи', 'Мозговой штурм и новые варианты']
                ].map(([title, description]) => (
                  <button
                    key={title}
                    className="prompt-card"
                    onClick={() => setDraft(`${title}: `)}
                  >
                    <strong>{title}</strong>
                    <span>{description}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="messages">
              {activeChat.messages.map((message, index) => (
                <div key={index} className={`message ${message.role}`}>
                  {message.role === 'assistant' && <div className="message-avatar"><Sparkles size={15} /></div>}
                  <div className="message-content">
                    {message.role === 'error' ? <span className="error-text">{message.content}</span> : message.content}
                  </div>
                </div>
              ))}
              {busy && (
                <div className="message assistant">
                  <div className="message-avatar"><Sparkles size={15} /></div>
                  <div className="message-content typing"><i /><i /><i /></div>
                </div>
              )}
              <div ref={bottomRef} />
            </div>
          )}
        </section>

        <footer className="composer-wrap">
          <div className="composer">
            <textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Спросите что-нибудь..."
              rows={1}
            />
            <div className="composer-actions">
              <button className="icon-button" aria-label="Прикрепить файл"><Paperclip size={18} /></button>
              <button className="send-button" onClick={sendMessage} disabled={!draft.trim() || busy} aria-label="Отправить">
                <ArrowUp size={18} />
              </button>
            </div>
          </div>
          <p className="disclaimer">Neura может ошибаться. Проверяйте важную информацию.</p>
        </footer>
      </main>

      {settingsOpen && (
        <div className="modal-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setSettingsOpen(false)
        }}>
          <div className="settings-modal">
            <div className="modal-header">
              <div>
                <span className="eyebrow">ИНТЕГРАЦИИ</span>
                <h2>Настройки AI</h2>
              </div>
              <button className="icon-button" onClick={() => setSettingsOpen(false)} aria-label="Закрыть"><X size={19} /></button>
            </div>

            <div className="settings-body">
              <label className="field">
                <span>Провайдер</span>
                <div className="provider-grid">
                  {Object.entries(providers).map(([key, provider]) => (
                    <button
                      key={key}
                      className={config.provider === key ? 'selected' : ''}
                      onClick={() => selectProvider(key)}
                    >
                      <Bot size={17} />
                      {provider.name}
                    </button>
                  ))}
                </div>
              </label>

              <label className="field">
                <span>API ключ</span>
                <div className="input-wrap">
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={config.apiKey}
                    onChange={(event) => setConfig({ ...config, apiKey: event.target.value })}
                    placeholder={config.provider === 'openai' ? 'sk-...' : 'Введите ключ'}
                  />
                  <button type="button" onClick={() => setShowKey(!showKey)} aria-label="Показать ключ">
                    {showKey ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
              </label>

              {['openai', 'openrouter'].includes(config.provider) && (
                <label className="field">
                  <span>Base URL</span>
                  <input
                    value={config.baseUrl}
                    onChange={(event) => setConfig({ ...config, baseUrl: event.target.value })}
                    placeholder={providers[config.provider].baseUrl}
                  />
                </label>
              )}

              <label className="field">
                <span>Модель</span>
                {config.provider === 'openrouter' ? (
                  <input
                    value={config.model}
                    onChange={(event) => setConfig({ ...config, model: event.target.value })}
                    placeholder="например, anthropic/claude-3.7-sonnet"
                  />
                ) : (
                  <select value={config.model} onChange={(event) => setConfig({ ...config, model: event.target.value })}>
                    {providers[config.provider].models.map((model) => <option key={model} value={model}>{model}</option>)}
                  </select>
                )}
              </label>
            </div>

            <div className="modal-footer">
              <button className="secondary-button" onClick={() => setConfig({ ...config, apiKey: '' })}>
                <Trash2 size={16} />
                Удалить ключ
              </button>
              <button className="primary-button" onClick={() => setSettingsOpen(false)}>Сохранить</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

createRoot(document.getElementById('root')).render(<App />)
