import { $, call, feedback, requestRunner } from './request.js'

const panel = $('#try')
if (panel && $('[data-request-loader]', panel)) {
  const status = $('[data-result-status]', panel), result = $('[data-result-content]', panel)
  const controls = [...panel.querySelectorAll('button[type=submit]')]
  const run = requestRunner(panel, status, controls[0])
  const label = panel.dataset
  const add = (tag, text, target = result) => {
    const node = document.createElement(tag)
    node.textContent = text
    node.dir = 'auto'
    target.append(node)
    return node
  }
  function source(target, url, title) {
    const parsed = new URL(url)
    if (parsed.protocol === 'https:' && ['ganjoor.net', 'fa.wikipedia.org', 'open-meteo.com'].includes(parsed.hostname)) {
      add('a', title, target).href = parsed.href
    }
  }
  panel.addEventListener('submit', event => {
    const form = event.target
    if (!form.matches('[data-tool]')) return
    event.preventDefault()
    const { tool } = form.dataset
    run(label.loading, async signal => {
      const data = await call({ method: 'GET', path: new URL(form.action).pathname }, Object.fromEntries(new FormData(form)), '', null, signal)
      signal.throwIfAborted()
      result.replaceChildren()
      if (tool === 'hafez') {
        add('h3', data.title)
        const poem = add('p', data.text)
        poem.className = 'poem'
        source(result, data.url, label.source)
      } else {
        for (const row of data.results) {
          const line = add('p', '')
          if (tool === 'wikipedia') source(line, row.url, row.title)
          else {
            add('span', [row.name, row.admin1, row.country].filter(Boolean).join(' · ') + ' ', line)
            const code = add('code', JSON.stringify({ lat: row.latitude, lon: row.longitude }), line)
            code.dir = 'ltr'
            const copy = add('button', label.copy, line)
            copy.type = 'button'
            const note = add('span', '', line)
            note.setAttribute('role', 'status')
            copy.addEventListener('click', () => window.copyPublicText(code.textContent, note, code))
          }
        }
        if (!data.results.length) feedback(status, label.empty)
        if (tool === 'cities') source(result, data.source, data.attribution)
      }
    })
  })
}
