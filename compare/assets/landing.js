'use strict'

const $ = (selector, container = document) => container.querySelector(selector)
const $$ = (selector, container = document) => [...container.querySelectorAll(selector)]
const symbol = (name) => '/TokenyTab/compare/assets/icons.svg#' + name

function navigation() {
  const header = $('.masthead')
  const toggle = $('.menu-toggle')
  const links = $$('#main-nav a')
  const sections = links.map(link => $(link.hash))

  function update() {
    header.classList.toggle('raised', window.scrollY > 12)
    const cursor = header.clientHeight + 70
    sections.forEach((section, i) => {
      const rect = section.getBoundingClientRect()
      if (rect.top <= cursor && rect.bottom > cursor) links[i].setAttribute('aria-current', 'location')
      else links[i].removeAttribute('aria-current')
    })
  }
  function setMenu(open) {
    toggle.setAttribute('aria-expanded', String(open))
    $('use', toggle).setAttribute('href', symbol(open ? 'close' : 'menu'))
  }
  document.addEventListener('click', event => {
    if (toggle.contains(event.target)) setMenu(toggle.getAttribute('aria-expanded') !== 'true')
    else if (toggle.getAttribute('aria-expanded') === 'true') setMenu(false)
  })
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') {
      setMenu(false)
      toggle.focus()
    }
  })
  window.addEventListener('scroll', update, { passive: true })
  window.addEventListener('resize', update)
  update()
}

function themeCarousel() {
  const preview = $('#preview-home')
  const photos = $$('img', preview)
  const controls = $('.theme-controls')
  const options = $$('[aria-pressed]', controls)
  const toggle = $('.icon-btn', controls)
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let current = 0
  let playing = !reduced.matches
  let visible = false
  let timer

  function schedule() {
    clearTimeout(timer)
    if (!playing || !visible || document.hidden || $('#zoom').open || preview.matches(':focus-visible')) return
    timer = setTimeout(() => {
      if (!$('#zoom').open) select(current + 1, true)
    }, 6000)
  }
  function setPlaying(value) {
    playing = value
    toggle.setAttribute('aria-label', value ? '暂停轮播' : '播放轮播')
    $('use', toggle).setAttribute('href', symbol(value ? 'pause' : 'play'))
    schedule()
  }
  function select(index, automatic = false) {
    if (!automatic) setPlaying(false)
    const direction = index < current ? -1 : 1
    let next = (index + photos.length) % photos.length
    while (next !== current && options[next].disabled) next = (next + direction + photos.length) % photos.length
    photos[current].setAttribute('aria-hidden', 'true')
    options[current].setAttribute('aria-pressed', 'false')
    current = next
    photos[current].removeAttribute('aria-hidden')
    options[current].setAttribute('aria-pressed', 'true')
    schedule()
  }
  options.forEach((option, i) => {
    const photo = photos[i]
    option.disabled = !photo.naturalWidth
    photo.onload = () => { option.disabled = false }
    photo.onerror = () => { if (i === current) select(i + 1, true) }
    option.onclick = () => select(i)
  })
  toggle.onclick = () => setPlaying(!playing)
  $('.themes').onkeydown = event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    select(current + (event.key === 'ArrowLeft' ? -1 : 1))
    if (controls.contains(event.target)) options[current].focus()
  }
  let start, swiped
  preview.onpointerdown = event => {
    swiped = false
    if (!event.isPrimary || event.pointerType === 'mouse') return
    start = event
    clearTimeout(timer)
  }
  preview.onpointercancel = () => { start = null; schedule() }
  preview.onpointerup = event => {
    if (start?.pointerId !== event.pointerId) return
    const dx = event.clientX - start.clientX
    const dy = event.clientY - start.clientY
    start = null
    if (Math.abs(dx) > Math.max(36, Math.abs(dy))) {
      select(current + (dx < 0 ? 1 : -1))
      swiped = true
    } else schedule()
  }
  preview.addEventListener('click', event => {
    if (swiped && event.detail) event.stopImmediatePropagation()
  }, true)
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    schedule()
  }).observe(preview)
  reduced.onchange = () => setPlaying(!reduced.matches)
  document.addEventListener('visibilitychange', schedule)
  preview.onfocus = preview.onblur = schedule
  $('#zoom').addEventListener('close', schedule)
  setPlaying(playing)
  controls.hidden = false
}

function gallery() {
  const choices = $$('.features button')
  const shot = $('#shot')
  function show(choice) {
    for (const button of choices) button.setAttribute('aria-pressed', String(button === choice))
    shot.src = '/TokenyTab/compare/assets/shots/' + choice.dataset.image + '.webp'
    shot.alt = 'TokenyTab ' + $('strong', choice).textContent + '实际截图'
  }
  choices.forEach(choice => choice.onclick = () => show(choice))
  const modal = $('#zoom')
  const viewport = $('.zoom-viewport', modal)
  const large = $('#large-shot')
  for (const trigger of $$('#preview-home, .tour-image')) {
    trigger.onclick = () => {
      const image = $('img:not([aria-hidden])', trigger)
      large.alt = image.alt
      large.width = image.naturalWidth || Number(image.getAttribute("width"))
      large.height = image.naturalHeight || Number(image.getAttribute("height"))
      large.src = image.src
      modal.showModal()
      viewport.scrollLeft = (viewport.scrollWidth - viewport.clientWidth) / 2
      viewport.scrollTop = 0
    }
  }
}

$$('dialog').forEach(dialog => {
  dialog.onclick = event => {
    if (event.target.closest('[data-close]')) dialog.close()
    if (event.target !== dialog) return
    const r = dialog.getBoundingClientRect()
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close()
  }
})

navigation()
gallery()
themeCarousel()

function setLogo(element, tool) {
  element.replaceChildren()
  element.style.setProperty('--color', tool.color)
  if (!tool.mark) {
    element.textContent = tool.icon
    return
  }
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  const use = document.createElementNS(ns, 'use')
  svg.classList.add('mark')
  svg.setAttribute('aria-hidden', 'true')
  use.setAttribute('href', tool.mark === 'google' ? '#google-color' : '/TokenyTab/compare/assets/brands.svg#' + tool.mark)
  svg.append(use)
  element.append(svg)
}

function toolExamples() {
  const detail = $('#detail')
  const copy = $('#copy')
  const sample = $('#sample')
  let resetMessage

  function reset() {
    clearTimeout(resetMessage)
    $('span', copy).textContent = '复制指令'
    $('use', copy).setAttribute('href', symbol('copy'))
  }
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(sample.textContent)
      $('span', copy).textContent = '已复制'
      $('use', copy).setAttribute('href', symbol('check'))
    } catch {
      const range = document.createRange()
      range.selectNodeContents(sample)
      const selection = window.getSelection()
      selection.removeAllRanges()
      selection.addRange(range)
      $('span', copy).textContent = '请手动复制'
    }
    clearTimeout(resetMessage)
    resetMessage = setTimeout(reset, 2200)
  }
  $('[data-install]').onclick = () => detail.close()
  return tool => {
    reset()
    setLogo($('.tool-logo', detail), tool)
    $('#tool-heading').textContent = tool.site + ' · ' + tool.action
    sample.textContent = '@' + tool.site + ' ' + tool.example
    detail.showModal()
  }
}

function catalog(tools) {
  const show = toolExamples()
  const query = $('#query')
  const select = $('#category')
  const results = $('#results')
  const previous = $('#prev')
  const next = $('#next')
  const pageSize = 8
  const featured = ['github-trending', 'bilibili-video', 'xhs-search', 'deepseek-ask', 'notion-workspace', 'quickchart', 'arxiv', 'photopea-edit']
  const byID = new Map(tools.map(tool => [tool.id, tool]))
  const all = [...new Set([...featured.map(id => byID.get(id)).filter(Boolean), ...tools])]
  for (const name of new Set(tools.map(tool => tool.category))) select.add(new Option(name, name))

  const normalize = s => s.toLowerCase().replace(/[\s@]/g, '').replace(/哔哩哔哩|bilibili/g, 'b站').replace(/查快递/g, '快递')
  let matches
  let page

  function render() {
    const pages = Math.ceil(matches.length / pageSize)
    results.replaceChildren()
    for (const tool of matches.slice(page * pageSize, (page + 1) * pageSize)) {
      const entry = $('#tool-entry').content.firstElementChild.cloneNode(true)
      setLogo($('.tool-logo', entry), tool)
      $('strong', entry).textContent = tool.site
      $('small', entry).textContent = tool.action
      entry.onclick = () => show(tool)
      results.append(entry)
    }
    $('#pagination').hidden = !pages
    previous.disabled = page === 0
    next.disabled = page + 1 >= pages
    $('#page-info').textContent = '共 ' + matches.length + ' 个工具  ·  ' + (page + 1) + ' / ' + pages
    if (!pages) {
      const clear = document.createElement('button')
      clear.className = 'status'
      clear.textContent = '没有匹配的工具，清除筛选'
      clear.onclick = () => {
        query.value = select.value = ''
        filter()
        query.focus()
      }
      results.append(clear)
    }
  }
  function filter() {
    const keyword = normalize(query.value)
    matches = all.filter(t => (!select.value || t.category === select.value) &&
      normalize([t.site, t.action, t.category, t.example, t.id].join(' ')).includes(keyword))
    page = 0
    render()
  }
  previous.onclick = () => { page--; render() }
  next.onclick = () => { page++; render() }
  query.oninput = select.onchange = filter
  filter()
}

async function loadCatalog() {
  try {
    const response = await fetch('/TokenyTab/compare/assets/tools.json?v=11')
    if (!response.ok) throw new Error('Catalog unavailable')
    catalog(await response.json())
  } catch {
    const retry = document.createElement('button')
    retry.className = 'status'
    retry.textContent = '工具库加载失败，点击重试'
    retry.onclick = loadCatalog
    $('#results').replaceChildren(retry)
  }
}
loadCatalog()

// Carry only known campaign labels to the Chrome store. No cookies or tracking requests.
const channel = new URLSearchParams(location.search).get('src')
const source = ['pages', 'github', 'bilibili', 'juejin', 'csdn', 'wechat', 'douyin', 'pi'].includes(channel) ? channel : 'pages'
for (const link of $$('a[href^="https://chromewebstore.google.com/"]')) {
  const destination = new URL(link.href)
  destination.searchParams.set('utm_source', source)
  destination.searchParams.set('utm_medium', 'referral')
  destination.searchParams.set('utm_campaign', 'tab_compare')
  link.href = destination.href
}
const showEdgeGuide = () => { $('#edge-help').open = true }
for (const link of $$('[data-edge-help]')) link.addEventListener('click', showEdgeGuide)
if (location.hash === '#edge-help') showEdgeGuide()
window.addEventListener('hashchange', () => { if (location.hash === '#edge-help') showEdgeGuide() })
const copyQuote = $('#copy-quote')
copyQuote.onclick = async () => {
  try {
    await navigator.clipboard.writeText($('#quote-prompt').textContent)
    copyQuote.textContent = '已复制'
  } catch {
    const range = document.createRange()
    range.selectNodeContents($('#quote-prompt'))
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    copyQuote.textContent = '已选中，请手动复制'
  }
  setTimeout(() => { copyQuote.textContent = '复制指令' }, 2600)
}
