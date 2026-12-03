import { entries } from './catalog.js'
import { $, call, copy, feedback, requestRunner } from './request.js'
import { keySettings, getKeys } from './keys.js'
import { microApp } from './tool-ui.js'

const params = new URLSearchParams(location.search)
if (location.pathname === '/' && params.get('lang') === 'fa') location.replace('/fa/' + location.hash)

function snippet(entry, body, lang, needsKey) {
  const query = entry.method === 'GET'
  const multi = entry.multipart
  const url = location.origin + entry.path + (query ? '?' + new URLSearchParams(body) : '')
  const double = JSON.stringify
  const quote = value => "'" + value.replaceAll("'", "'\\''") + "'"
  const php = value => "'" + value.replaceAll('\\', '\\\\').replaceAll("'", "\\'") + "'"
  const payload = JSON.stringify(body)
  const fallback = entry.id === 'ai-chat' && !!body.fallback_provider
  const raw = ['markdown', 'svg'].includes(body.format)
  if (lang === 'unity') {
    return 'using System.Collections;\nusing System.Text;\nusing UnityEngine;\nusing UnityEngine.Networking;\n\n// Add inside a MonoBehaviour; call StartCoroutine(CallIILabs()).\nIEnumerator CallIILabs() {\n  string json = ' +
      double(payload) + ';\n  using var request = new UnityWebRequest(' + double(url) + ', "POST");\n  request.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(json));\n  request.downloadHandler = new DownloadHandlerBuffer();\n  request.SetRequestHeader("Content-Type", "application/json");\n' +
      (needsKey ? '  request.SetRequestHeader("X-Provider-Key", "YOUR_PROVIDER_KEY"); // Keep real keys server-side in shipped games.\n' : '') +
      '  yield return request.SendWebRequest();\n  Debug.Log(request.responseCode + ": " + request.downloadHandler.text);\n}'
  }
  if (lang === 'godot') {
    return 'func call_ii_labs():\n\tvar client := HTTPRequest.new()\n\tadd_child(client)\n\tvar headers := PackedStringArray(["Content-Type: application/json"' +
      (needsKey ? ', "X-Provider-Key: YOUR_PROVIDER_KEY"' : '') + '])\n\tvar error := client.request(' + double(url) +
      ', headers, HTTPClient.METHOD_POST, ' + double(payload) + ')\n\tif error != OK:\n\t\tclient.queue_free()\n\t\treturn\n\tvar result = await client.request_completed\n\tprint(result[1], ": ", result[3].get_string_from_utf8())\n\tclient.queue_free()'
  }
  if (lang === 'python') {
    const args = ['timeout=115']
    if (needsKey) args.push('headers={"X-Provider-Key": os.environ["PROVIDER_KEY"]' + (fallback ? ', "X-Fallback-Key": os.environ["FALLBACK_PROVIDER_KEY"]' : '') + '}')
    if (multi) args.push('data=json.loads(' + double(payload) + ')', 'files={"file": audio}')
    else if (!query) args.push('json=json.loads(' + double(payload) + ')')
    const request = 'response = requests.' + entry.method.toLowerCase() + '(' + double(url) + ', ' + args.join(', ') + ')'
    return 'import json\nimport os\nimport requests\n\n' + (multi ? 'with open("voice.ogg", "rb") as audio:\n    ' : '') +
      request + '\nresponse.raise_for_status()\nprint(response.' + (raw ? 'text' : 'json()') + ')'
  }
  if (lang === 'curl') {
    const args = ['curl -sS -X ' + entry.method + ' ' + quote(url)]
    if (needsKey) args.push('-H "X-Provider-Key: $PROVIDER_KEY"')
    if (fallback) args.push('-H "X-Fallback-Key: $FALLBACK_PROVIDER_KEY"')
    if (multi) args.push('-F "file=@voice.ogg"', ...Object.entries(body).map(([k, v]) => '--form-string ' + quote(k + '=' + v)))
    else if (!query) args.push("-H 'Content-Type: application/json'", '--data-raw ' + quote(payload))
    return args.join(' \\\n  ')
  }
  if (lang === 'php') {
    const heads = [...(needsKey ? ["'X-Provider-Key: ' . getenv('PROVIDER_KEY')"] : []),
      ...(fallback ? ["'X-Fallback-Key: ' . getenv('FALLBACK_PROVIDER_KEY')"] : []),
      ...(!multi && !query ? ["'Content-Type: application/json'"] : [])]
    const input = multi ? "array_merge(json_decode(" + php(payload) + ", true), ['file' => new CURLFile('voice.ogg')])" : php(payload)
    return '<?php\n$ch = curl_init(' + php(url) + ');\ncurl_setopt_array($ch, [\n    CURLOPT_RETURNTRANSFER => true,\n    CURLOPT_TIMEOUT => 115,\n    CURLOPT_CUSTOMREQUEST => ' +
      php(entry.method) + ',\n    CURLOPT_HTTPHEADER => [' + heads.join(', ') + '],\n' +
      (query ? '' : '    CURLOPT_POSTFIELDS => ' + input + ',\n') + ']);\n$response = curl_exec($ch);\nif ($response === false) throw new RuntimeException(curl_error($ch));\necho $response;'
  }
  const opts = ['method: ' + double(entry.method)]
  const headers = [...(needsKey ? ['"X-Provider-Key": providerKey'] : []), ...(fallback ? ['"X-Fallback-Key": "YOUR_FALLBACK_KEY"'] : []), ...(!query && !multi ? ['"Content-Type": "application/json"'] : [])]
  if (headers.length) opts.push('headers: { ' + headers.join(', ') + ' }')
  if (!query) opts.push('body: ' + (multi ? 'body' : 'JSON.stringify(' + payload + ')'))
  return (needsKey ? 'const providerKey = "YOUR_PROVIDER_KEY";\n' : '') +
    (multi ? 'const body = new FormData();\nbody.append("file", document.querySelector(\'input[type="file"]\').files[0]);\n' +
      Object.entries(body).map(([k, v]) => 'body.append(' + double(k) + ', ' + double(v) + ');').join('\n') + '\n' : '') +
    'const response = await fetch(' + double(url) + ', {\n  ' + opts.join(',\n  ') + '\n});\nconsole.log(await response.' + (raw ? 'text()' : 'json()') + ');'
}

function playground() {
  const form = $('#play-form')
  if (!form) return
  const route = $('#play-route'), payload = $('#play-payload'), output = $('#play-result'), sample = $('#play-sample')
  const lang = $('#play-code-lang'), code = $('#play-code'), key = $('#play-key'), file = $('#play-file')
  const fallbackKey = $('#play-fallback-key')
  const status = $('#play-status')
  const submit = $('button[type=submit]', form)
  const run = requestRunner($('.doc-run'), status, submit)
  const entry = () => entries.find(item => item.id === route.value)
  function read() {
    const body = JSON.parse(payload.value)
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Enter a JSON object.')
    return body
  }
  function needsKey(item, data) {
    return item.provider || (item.id === 'gamedev-moderate' && ['context', 'prompt_guard'].includes(data.mode))
  }
  function refreshCode() {
    try {
      const body = read()
      const required = !!needsKey(entry(), body)
      key.closest('label').hidden = !required || sample.checked
      fallbackKey.closest('label').hidden = sample.checked || entry().id !== 'ai-chat' || !body.fallback_provider
      const game = entry().group === 'Game development'
      for (const option of document.querySelectorAll('[data-game-code]')) { option.hidden = !game; option.disabled = !game }
      if (!game && ['unity', 'godot'].includes(lang.value)) lang.value = 'python'
      const provider = body.provider || entry().provider || 'groq'
      $('#key-name').textContent = provider === 'gemini' ? 'Gemini key' : 'Groq key'
      code.textContent = snippet(entry(), body, lang.value, required)
    } catch { code.textContent = 'Fix the request JSON to generate a snippet.' }
    file.closest('label').hidden = !entry().multipart || sample.checked
  }
  function changeRoute() {
    key.value = ''
    fallbackKey.value = ''
    const item = entry()
    payload.value = JSON.stringify(item.body, null, 2)
    sample.checked = true
    output.textContent = 'Choose Test request to see the response.'
    refreshCode()
  }
  if (entries.some(item => item.id === params.get('endpoint'))) route.value = params.get('endpoint')
  route.addEventListener('change', changeRoute)
  payload.addEventListener('input', refreshCode)
  sample.addEventListener('change', refreshCode)
  lang.addEventListener('change', refreshCode)
  $('#copy-snippet').addEventListener('click', event => copy(code.textContent, event.currentTarget, $('[data-copy-status]', code.parentElement)))
  for (const button of document.querySelectorAll('[data-instructions]')) {
    button.addEventListener('click', () => {
      const item = entries.find(entry => entry.id === button.dataset.instructions)
      copy('Call ' + item.method + ' ' + location.origin + item.path + '. ' + item.description +
        (item.provider ? ' Pass your provider key in X-Provider-Key. Keep it on the server.' : '') +
        (item.multipart ? ' Use multipart/form-data with the audio in file.' : '') +
        '\nExample input: ' + JSON.stringify(item.body) + '\nExample response: ' + JSON.stringify(item.example) +
        '\nCheck HTTP status. Errors use error.code and error.message. When rate limited, honor Retry-After.', button, $('[data-copy-status]', button.closest('article')))
    })
  }
  for (const link of document.querySelectorAll('[data-test]')) link.addEventListener('click', () => {
    route.value = link.dataset.test
    changeRoute()
  })
  changeRoute()

  form.addEventListener('submit', async event => {
    event.preventDefault()
    if (submit.disabled) return
    try {
      const body = read()
      const item = entry()
      if (sample.checked) {
        feedback(status)
        output.textContent = 'Example response · no request sent\n\n' + JSON.stringify(item.example, null, 2)
        return
      }
      const provider = body.provider || item.provider || 'groq'
      const credential = key.value.trim() || getKeys()[provider] || ''
      if (needsKey(item, body) && !credential) throw new Error('Enter a provider key for the live request, or save one in Settings.')
      if (item.multipart && !file.files.length) throw new Error('Choose an audio file.')
      await run('Waiting for the API…', async signal => {
        const data = await call(item, body, credential, file.files[0], signal, body.fallback_provider ? fallbackKey.value.trim() : '')
        signal.throwIfAborted()
        output.textContent = typeof data === 'string' ? data : JSON.stringify(data, null, 2)
      })
    } catch (error) { feedback(status, error.message, true) }
  })
}

function docsNavigation() {
  const rail = $('.docs-rail')
  if (!rail) return
  const articles = [...document.querySelectorAll('[data-doc]')]
  const links = [...rail.querySelectorAll('[data-doc-link]')]
  const menu = $('#docs-menu')
  const compact = matchMedia('(max-width:760px)')
  const search = $('#docs-search')
  function reveal() {
    const hash = location.hash.slice(1)
    const active = articles.find(item => item.id === hash) || (params.has('endpoint') ? $('#playground') : $('#overview'))
    for (const article of articles) article.hidden = article !== active
    for (const link of links) {
      if (link.hash === '#' + active.id) link.setAttribute('aria-current', 'location')
      else link.removeAttribute('aria-current')
    }
    if (compact.matches) menu.open = false
  }
  search.addEventListener('input', () => {
    const q = search.value.trim().toLowerCase()
    let count = 0
    for (const group of rail.querySelectorAll('[data-doc-group]')) {
      let found = false
      for (const link of group.querySelectorAll('[data-doc-link]')) {
        const entry = entries.find(item => '#' + item.id === link.hash)
        const match = !q || (entry.name + ' ' + entry.path + ' ' + entry.group).toLowerCase().includes(q)
        link.hidden = !match
        if (match) { found = true; count++ }
      }
      group.hidden = !found
    }
    $('#docs-search-status').textContent = q ? count + ' matching endpoints' : ''
  })
  window.addEventListener('hashchange', reveal)
  reveal()
}

docsNavigation()
playground()
microApp()
keySettings()
