import { $, feedback } from './request.js'

const storageKey = 'iilabs-api-keys'
const labels = { groq: 'Groq', gemini: 'Gemini', iilabs: 'II Labs' }
export function getKeys() {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) ?? '{}')
    return Object.fromEntries(Object.keys(labels).filter(key => typeof stored?.[key] === 'string').map(key => [key, stored[key]]))
  } catch { return {} }
}

function persist(keys) {
  if (Object.keys(keys).length) localStorage.setItem(storageKey, JSON.stringify(keys))
  else localStorage.removeItem(storageKey)
}

export function keySettings() {
  const form = $('#key-settings')
  if (!form) return
  const status = $('[data-settings-status]', form)
  const inputs = [...form.querySelectorAll('[data-key-input]')]
  function refresh() {
    const keys = getKeys()
    for (const provider of Object.keys(labels)) {
      $('[data-key-saved="' + provider + '"]', form).textContent = keys[provider] ? 'Saved on this browser' : 'No key saved'
      $('[data-remove-key="' + provider + '"]', form).disabled = !keys[provider]
    }
  }
  form.addEventListener('submit', event => {
    event.preventDefault()
    const keys = getKeys()
    for (const field of inputs) {
      const key = field.value.trim()
      if (key && !/^[\x21-\x7e]{8,512}$/.test(key)) {
        feedback(status, 'Check the ' + labels[field.dataset.keyInput] + ' key for spaces or missing characters.', true)
        field.focus()
        return
      }
      if (key) keys[field.dataset.keyInput] = key
    }
    try {
      persist(keys)
      inputs.forEach(field => { field.value = '' })
      refresh()
      feedback(status, 'Saved on this browser.')
    } catch { feedback(status, 'Browser storage is unavailable. Use a key once from the tool instead.', true) }
  })
  for (const button of form.querySelectorAll('[data-remove-key]')) button.addEventListener('click', () => {
    const keys = getKeys()
    delete keys[button.dataset.removeKey]
    try { persist(keys); refresh(); feedback(status, 'Key removed.') }
    catch { feedback(status, 'The browser could not remove this key.', true) }
  })
  refresh()
}

export function keyChoice(form) {
  const field = $('[name=key]', form)
  if (!field) return () => ''
  const select = $('[name=provider]', form)
  const provider = () => select?.value || form.dataset.provider
  function redraw() {
    const saved = getKeys()[provider()]
    $('[data-key-state]', form).textContent = saved ? labels[provider()] + ' key saved on this browser' : 'Enter a ' + labels[provider()] + ' key to continue'
    field.closest('label').hidden = !!saved
    field.required = !saved
  }
  select?.addEventListener('change', () => { field.value = ''; redraw() })
  window.addEventListener('storage', redraw)
  window.addEventListener('pageshow', redraw)
  redraw()
  return () => field.value.trim() || getKeys()[provider()] || ''
}
