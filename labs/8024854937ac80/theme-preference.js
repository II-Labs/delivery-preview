(() => {
  const root = document.documentElement
  const preference = 'iilabs-theme'
  let selected
  try { selected = localStorage.getItem(preference) } catch { /* The toggle still works for this page. */ }
  root.dataset.theme = selected === 'light' ? 'light' : 'dark'

  function bindControls() {
    const buttons = document.querySelectorAll('[data-theme-toggle]')
    const meta = document.querySelector('meta[name="theme-color"]')
    const redraw = () => {
      const light = root.dataset.theme === 'light'
      for (const button of buttons) {
        button.setAttribute('aria-checked', String(light))
        button.hidden = false
      }
      if (meta) meta.content = getComputedStyle(root).getPropertyValue('--lab-canvas').trim()
    }
    for (const button of buttons) button.addEventListener('click', () => {
      root.dataset.theme = root.dataset.theme === 'light' ? 'dark' : 'light'
      try { localStorage.setItem(preference, root.dataset.theme) } catch { /* See above. */ }
      redraw()
    })
    redraw()
    for (const menu of document.querySelectorAll('[data-profile-menu]')) {
      const summary = menu.querySelector('summary')
      let pending = false
      menu.addEventListener('toggle', async () => {
        if (!menu.open || pending) return
        pending = true
        try {
          const response = await fetch('/api/account/session', { cache: 'no-store' })
          if (!response.ok) return
          const { account } = await response.json()
          menu.querySelector('[data-profile-sign-in]').hidden = !!account
          menu.querySelector('[data-profile-account]').hidden = !account
          menu.querySelector('[data-profile-admin]').hidden = account?.role !== 'admin'
          const name = menu.querySelector('[data-profile-name]')
          name.hidden = !account
          name.textContent = account?.username ?? ''
        } catch { /* The public sign-in and settings links still work. */ }
        finally { pending = false }
      })
      document.addEventListener('pointerdown', event => {
        if (menu.open && !menu.contains(event.target)) menu.open = false
      })
      menu.addEventListener('keydown', event => {
        if (event.key === 'Escape' && menu.open) { menu.open = false; summary.focus() }
      })
    }
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindControls, { once: true })
  } else {
    bindControls()
  }
})()
