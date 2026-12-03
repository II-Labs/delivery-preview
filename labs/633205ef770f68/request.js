export const $ = (selector, root = document) => root.querySelector(selector)

export function feedback(node, message = '', error = false) {
  node.textContent = message
  node.hidden = !message
  node.dataset.error = String(error)
}

export async function call(entry, body, key, file, signal, fallbackKey) {
  const url = new URL(entry.path, location.origin)
  const headers = key ? { 'X-Provider-Key': key } : {}
  if (fallbackKey) headers['X-Fallback-Key'] = fallbackKey
  const opts = { method: entry.method, headers, signal }
  if (entry.method === 'GET') url.search = new URLSearchParams(body)
  else if (entry.multipart) {
    opts.body = new FormData()
    opts.body.set('file', file)
    for (const [name, value] of Object.entries(body)) opts.body.set(name, value)
  } else {
    headers['Content-Type'] = 'application/json'
    opts.body = JSON.stringify(body)
  }
  let response
  try { response = await fetch(url, opts) }
  catch (error) {
    if (signal?.aborted) throw error
    throw new Error('Could not reach II Labs. Check your connection and try again.')
  }
  const data = response.ok && /^(?:text\/markdown|image\/svg\+xml)/i.test(response.headers.get('Content-Type') ?? '')
    ? await response.text() : await response.json().catch(() => null)
  if (!response.ok || !data) {
    const error = new Error(data?.error?.message || 'The server returned an unexpected response (' + response.status + ').')
    error.status = response.status
    error.retryAfter = Number(response.headers.get('Retry-After'))
    throw error
  }
  return data
}

export function requestRunner(region, status, submit) {
  const overlay = $('[data-request-loader]', region)
  const cancel = $('[data-cancel]', overlay)
  let active, allowedAt = 0, lockTimer
  cancel.addEventListener('click', () => active?.abort('cancel'))
  return async (label, run) => {
    if (active || Date.now() < allowedAt) return
    const controller = new AbortController()
    active = controller
    submit.disabled = true
    feedback(status)
    $('[data-request-label]', overlay).textContent = label
    overlay.hidden = false
    const timeout = setTimeout(() => controller.abort('timeout'), 115000)
    try { await run(controller.signal) }
    catch (error) {
      if (controller.signal.aborted) {
        feedback(status, controller.signal.reason === 'timeout' ? 'The request timed out. Try again.' : 'Request cancelled.',
          controller.signal.reason === 'timeout')
      } else {
        const retry = error.status === 429 && Math.max(1, Math.min(120, error.retryAfter || 5))
        if (retry) allowedAt = Date.now() + retry * 1000
        feedback(status, error.message + (retry ? ' Try again in ' + retry + ' seconds.' : ''), true)
      }
    } finally {
      clearTimeout(timeout)
      const returnFocus = document.activeElement === cancel
      overlay.hidden = true
      active = null
      allowedAt = Math.max(allowedAt, Date.now() + 900)
      clearTimeout(lockTimer)
      lockTimer = setTimeout(() => { submit.disabled = false; if (returnFocus) submit.focus() }, allowedAt - Date.now())
    }
  }
}

export async function copy(value, button, status) {
  try {
    await navigator.clipboard.writeText(value)
    const label = button.textContent
    button.textContent = 'Copied'
    setTimeout(() => { button.textContent = label }, 1250)
  } catch {
    if (status) feedback(status, 'Clipboard unavailable. Select the text to copy it manually.', true)
  }
}
