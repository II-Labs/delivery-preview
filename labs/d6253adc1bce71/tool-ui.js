import { entries } from './catalog.js'
import { $, call, copy, feedback, requestRunner } from './request.js'
import { keyChoice } from './keys.js'

const paths = {
  voice: '/api/tools/transcribe', 'weather-card': '/api/cards/weather', 'wiki-card': '/api/cards/wiki',
  adventure: '/api/experiments/adventure', 'mood-weather': '/api/experiments/mood-weather',
}
const messages = {
  voice: 'Transcribing the recording…', 'weather-card': 'Looking up current weather…',
  'wiki-card': 'Finding the article…', adventure: 'Writing the next scene…', 'mood-weather': 'Painting the weather…',
}
function element(tag, value, parent, className) {
  const node = document.createElement(tag)
  if (value) node.textContent = value
  if (className) node.className = className
  parent.append(node)
  return node
}
function link(text, href, parent) {
  const url = new URL(href)
  if (url.protocol !== 'https:') return
  const node = element('a', text, parent)
  node.href = url.href
  node.target = '_blank'
  node.rel = 'noopener noreferrer'
}
function conditions(code) {
  if (code === 0) return 'Clear'
  if (code <= 2) return 'Partly cloudy'
  if (code === 3) return 'Overcast'
  if (code <= 48) return 'Fog'
  if (code <= 67) return 'Rain'
  if (code <= 77) return 'Snow'
  if (code <= 82) return 'Showers'
  if (code <= 86) return 'Snow showers'
  return 'Thunderstorms'
}

function weatherCard(data, body, parent) {
  const card = element('div', '', parent, 'weather-display')
  const compact = body.layout === 'compact'
  const fahrenheit = body.units === 'f'
  const temperature = value => Math.round(fahrenheit ? value * 9 / 5 + 32 : value) + (fahrenheit ? ' °F' : ' °C')
  const top = element('div', '', card, 'weather-top')
  const left = element('div', '', top)
  const current = data.current
  element('h3', data.city + (data.country ? ', ' + data.country : ''), left)
  element('p', conditions(current.weather_code), left)
  element('strong', temperature(current.temperature_2m), top, 'temperature')
  element('p', 'Feels like ' + temperature(current.apparent_temperature), card)
  if (!compact) {
    const list = element('dl', '', card, 'weather-grid')
    for (const [name, value] of [
      ['Humidity', current.relative_humidity_2m + '%'], ['Wind', current.wind_speed_10m + ' km/h'], ['Rain', current.precipitation + ' mm'],
    ]) {
      const row = element('div', '', list)
      element('dt', name, row)
      element('dd', value, row)
    }
    if (current.time) element('p', 'Local observation · ' + current.time.replace('T', ' '), card)
  }
  link('Data from Open-Meteo', data.source, card)
}

function suggestCities(form) {
  const input = $('[name=city]', form)
  if (!input) return
  const list = $('#city-suggestions')
  const hint = $('#city-hint')
  const id = $('[name=place_id]', form)
  const matches = new Map()
  let timer, controller
  input.addEventListener('input', () => {
    clearTimeout(timer)
    controller?.abort()
    id.value = matches.get(input.value) ?? ''
    if (id.value || input.value.trim().length < 2) return
    timer = setTimeout(async () => {
      controller = new AbortController()
      const current = controller
      try {
        const data = await call({ method: 'GET', path: '/api/cards/cities' }, { name: input.value.trim() }, '', null, current.signal)
        if (current.signal.aborted) return
        list.replaceChildren()
        matches.clear()
        for (const place of data.results) {
          const label = [place.name, place.region, place.country].filter(Boolean).join(', ')
          const option = element('option', '', list)
          option.value = label
          matches.set(label, String(place.id))
        }
        hint.textContent = data.results.length ? 'Suggestions available.' : 'No suggestions. You can still search by city name.'
      } catch {
        if (!current.signal.aborted) hint.textContent = 'Suggestions unavailable. You can still search by city name.'
      }
    }, 420)
  })
  return () => { clearTimeout(timer); controller?.abort() }
}

function audioUpload(form, status) {
  const drop = $('#audio-drop')
  if (!drop) return
  const field = $('#audio-file'), preview = $('#audio-preview'), meta = $('#audio-meta'), limits = $('#audio-limits')
  const provider = $('[name=provider]', form)
  let url, pending = Promise.resolve(), revision = 0
  function settings() {
    const megabytes = provider.value === 'gemini' ? 12 : 25
    limits.textContent = 'Up to ' + megabytes + ' MB and 20 minutes in this tool.'
    return megabytes
  }
  function inspect() {
    const inspected = ++revision
    const file = field.files[0]
    const max = settings()
    preview.hidden = true
    preview.removeAttribute('src')
    if (url) URL.revokeObjectURL(url)
    field.setCustomValidity('')
    feedback(status)
    if (!file) return
    meta.textContent = file.name + ' · ' + (file.size / 1e6).toFixed(1) + ' MB'
    if (file.size > max * 1e6 || !file.size) {
      field.setCustomValidity('Choose a non-empty recording up to ' + max + ' MB.')
      feedback(status, field.validationMessage, true)
      return
    }
    url = URL.createObjectURL(file)
    pending = new Promise(resolve => {
      const media = document.createElement('audio')
      const timer = setTimeout(finish, 4500)
      function finish() {
        clearTimeout(timer)
        media.removeAttribute('src')
        resolve()
      }
      media.preload = 'metadata'
      media.addEventListener('loadedmetadata', () => {
        if (revision === inspected) {
          const duration = media.duration
          if (Number.isFinite(duration)) {
            meta.textContent += ' · ' + Math.floor(duration / 60) + ':' + String(Math.floor(duration % 60)).padStart(2, '0')
            if (duration > 1200) {
              field.setCustomValidity('Choose a recording of 20 minutes or less.')
              feedback(status, field.validationMessage, true)
            }
          }
        }
        finish()
      }, { once: true })
      media.addEventListener('error', finish, { once: true })
      media.src = url
    })
    preview.src = url
    preview.hidden = false
  }
  field.addEventListener('change', inspect)
  provider.addEventListener('change', inspect)
  drop.addEventListener('dragover', event => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); drop.classList.add('drag-over') } })
  drop.addEventListener('dragleave', () => drop.classList.remove('drag-over'))
  drop.addEventListener('drop', event => {
    event.preventDefault()
    drop.classList.remove('drag-over')
    if (!event.dataTransfer.files.length) return
    const single = new DataTransfer()
    single.items.add(event.dataTransfer.files[0])
    field.files = single.files
    inspect()
  })
  return () => pending
}

function saveText(text, extension = 'txt') {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = 'ii-voice-transcript.' + extension
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function microApp() {
  const form = $('#tool-form')
  if (!form) return
  const kind = form.dataset.tool, entry = entries.find(item => item.path === paths[kind])
  const result = $('#tool-result'), status = $('#tool-status'), region = $('.tool-output')
  const actions = $('[data-result-actions]')
  const submit = $('[type=submit]', form), input = $('[data-input]', form)
  const readKey = keyChoice(form)
  const checkAudio = audioUpload(form, status)
  const stopSuggestions = suggestCities(form)
  const run = requestRunner(region, status, submit)
  const params = new URLSearchParams(location.search)
  const embed = params.get('embed') === '1' && entry.method === 'GET'
  const opening = result.textContent.trim()
  const originalChoices = [...document.querySelectorAll('[data-action]')].map(button => button.dataset.action)
  let lastData, subtitle, turns = [], previous = opening
  const approvedFields = ['city', 'topic', 'source_language', 'units', 'layout', 'place_id']
  for (const name of approvedFields) {
    const control = form.elements.namedItem(name)
    if (control && params.has(name)) control.value = params.get(name).slice(0, 160)
  }
  for (const example of form.querySelectorAll('[data-example]')) {
    example.addEventListener('click', () => {
      input.value = example.dataset.example
      stopSuggestions?.()
      if (form.elements.place_id) form.elements.place_id.value = ''
      if (kind !== 'mood-weather') form.requestSubmit()
      else input.focus()
    })
  }
  const showActions = (choices, parent) => {
    parent.replaceChildren()
    for (const choice of choices.slice(0, 4)) {
      const button = element('button', choice, parent)
      button.type = 'button'
      button.dataset.action = choice
    }
  }
  $('#story-choices')?.addEventListener('click', event => {
    const choice = event.target.closest('[data-action]')
    if (choice && !submit.disabled) { input.value = choice.dataset.action; form.requestSubmit() }
  })
  $('#restart-story')?.addEventListener('click', () => {
    if (!$('[data-request-loader]', region).hidden || !turns.length) return
    turns = []
    previous = opening
    result.replaceChildren()
    element('p', opening, result)
    showActions(originalChoices, $('#story-choices'))
    $('#turn-count').textContent = '0'
    $('#last-action').textContent = 'None yet'
    $('#game-log').replaceChildren()
    input.value = ''
    feedback(status)
    input.focus()
  })
  $('#copy-transcript')?.addEventListener('click', event => copy(result.textContent, event.currentTarget, status))
  $('#download-transcript')?.addEventListener('click', () => saveText(result.textContent))
  $('#download-subtitles')?.addEventListener('click', () => { if (subtitle) saveText(subtitle.text, subtitle.format) })
  for (const btn of [$('#copy-embed'), $('#copy-card-url'), $('#copy-image')].filter(Boolean)) {
    btn.addEventListener('click', () => {
      if (!lastData) return
      const href = new URL(location.pathname, location.origin)
      href.search = new URLSearchParams({ embed: '1', ...lastData })
      const iframe = '<iframe src="' + href.href.replaceAll('&', '&amp;') + '" title="' + entry.name +
        '" loading="lazy" width="600" height="340" style="max-width:100%;border:0"></iframe>'
      const image = new URL(entry.path, location.origin)
      image.search = new URLSearchParams({ ...lastData, format: 'svg', theme: document.documentElement.dataset.theme ?? 'dark' })
      const tag = '<img src="' + image.href.replaceAll('&', '&amp;') + '" alt="' + entry.name + '" width="600" height="244" loading="lazy">'
      copy(btn.id === 'copy-image' ? tag : btn.id === 'copy-embed' ? iframe : href.href, btn, status)
    })
  }
  const redrawWeather = () => {
    if (kind !== 'weather-card' || !lastData || !result._weather) return
    lastData.units = form.elements.units.value
    lastData.layout = form.elements.layout.value
    result.replaceChildren()
    weatherCard(result._weather, lastData, result)
  }
  form.elements.units?.addEventListener('change', redrawWeather)
  form.elements.layout?.addEventListener('change', redrawWeather)

  form.addEventListener('submit', async event => {
    event.preventDefault()
    if (submit.disabled) return
    stopSuggestions?.()
    if (checkAudio) { await checkAudio(); if (!form.reportValidity() || submit.disabled) return }
    const fields = new FormData(form)
    const file = fields.get('file')
    fields.delete('file')
    fields.delete('key')
    const body = Object.fromEntries([...fields].filter(([, value]) => value))
    if (kind === 'adventure') body.previous = previous
    const key = readKey()
    if ((kind === 'voice' || form.dataset.provider) && !key) {
      feedback(status, 'Choose or enter an API key before starting.', true)
      return
    }
    await run(messages[kind], async signal => {
      const data = await call(entry, body, key, file, signal)
      signal.throwIfAborted()
      result.replaceChildren()
      if (kind === 'voice') {
        result.textContent = data.text
        subtitle = data.subtitles ? { text: data.subtitles, format: data.output_format } : null
        $('#download-subtitles').hidden = !subtitle
      }
      else if (kind === 'adventure') {
        turns.push(body.action)
        previous = (previous + '\n' + body.action + '\n' + data.scene).slice(-6000)
        element('p', data.scene, result)
        showActions(data.choices, $('#story-choices'))
        $('#turn-count').textContent = String(turns.length)
        $('#last-action').textContent = body.action
        $('#game-log').replaceChildren()
        for (const turn of turns.slice(-20)) element('li', turn, $('#game-log'))
        input.value = ''
      } else if (kind === 'wiki-card') {
        element('h3', data.title, result)
        element('p', data.extract.slice(0, 620), result)
        link('Read on Wikipedia', data.url, result)
      } else if (kind === 'weather-card') {
        result._weather = data
        weatherCard(data, body, result)
      } else {
        const details = element('div', '', result, 'mood-caption')
        element('h3', data.city, details)
        element('p', conditions(data.current.weather_code) + ' · ' + data.current.temperature_2m + ' °C', details)
        if (data.image && ['image/jpeg', 'image/png', 'image/webp'].includes(data.image.mimeType)) {
          const image = element('img', '', result)
          image.src = 'data:' + data.image.mimeType + ';base64,' + data.image.data
          image.alt = 'Generated landscape based on the weather in ' + data.city
        }
        link('Weather data from Open-Meteo', data.source, result)
      }
      if (actions && !embed) actions.hidden = false
      if ($('[data-placeholder]')) $('[data-placeholder]').hidden = true
      if ($('[data-result-label]')) $('[data-result-label]').textContent = kind === 'voice' ? 'Complete' : 'Result'
      result.hidden = false
      lastData = Object.fromEntries(Object.entries(body).filter(([field]) => approvedFields.includes(field)))
    })
  })
  if (embed && input?.value) {
    document.body.classList.add('embed')
    for (const node of document.querySelectorAll('header, footer, .intro, .tool-controls')) node.hidden = true
    form.requestSubmit()
  }
}
