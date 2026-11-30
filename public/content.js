/**
 * TokenyTab page bridge, vendored from Tokeny Browser Bridge 1.6.0.
 * Playwright-style accessibility snapshot + ref-based interaction, shared by the TokenyTab agent
 * and the Tokeny desktop app.
 */
// ══════════════════════════════════════════════════════════════════════════════
// Section 1: 常量与配置
// ══════════════════════════════════════════════════════════════════════════════

const INTERACTIVE_ROLES = new Set([
  'button', 'link', 'textbox', 'checkbox', 'radio', 'combobox', 'option',
  'menuitem', 'tab', 'switch', 'slider', 'spinbutton', 'searchbox',
  'menuitemcheckbox', 'menuitemradio', 'treeitem', 'listbox',
])

const NAME_FROM_CONTENT_ROLES = new Set([
  'button', 'link', 'heading', 'tab', 'menuitem', 'menuitemcheckbox',
  'menuitemradio', 'treeitem', 'option', 'cell', 'columnheader', 'rowheader',
  'switch', 'tooltip',
])

const TAG_ROLE_MAP = {
  A: 'link', BUTTON: 'button', INPUT: null, SELECT: 'combobox', TEXTAREA: 'textbox',
  DETAILS: 'group', SUMMARY: 'button', DIALOG: 'dialog', NAV: 'navigation',
  MAIN: 'main', ASIDE: 'complementary', HEADER: 'banner', FOOTER: 'contentinfo',
  FORM: 'form', TABLE: 'table', THEAD: 'rowgroup', TBODY: 'rowgroup', TFOOT: 'rowgroup',
  TH: 'columnheader', TD: 'cell', TR: 'row', CAPTION: 'caption',
  UL: 'list', OL: 'list', LI: 'listitem', DL: 'list', DT: 'term', DD: 'definition',
  H1: 'heading', H2: 'heading', H3: 'heading', H4: 'heading', H5: 'heading', H6: 'heading',
  IMG: 'img', SVG: 'img', VIDEO: 'video', AUDIO: 'audio',
  PROGRESS: 'progressbar', METER: 'meter', OUTPUT: 'status',
  FIELDSET: 'group', LEGEND: 'legend', FIGURE: 'figure', FIGCAPTION: 'caption',
  MENU: 'menu', SEARCH: 'search', SECTION: null, ARTICLE: null, DIV: null, SPAN: null,
}

const GENERIC_TAGS = new Set(['DIV', 'SPAN', 'SECTION', 'ARTICLE', 'ASIDE', 'HEADER', 'FOOTER', 'MAIN', 'NAV'])

const INPUT_ROLE_MAP = {
  text: 'textbox', search: 'searchbox', email: 'textbox', password: 'textbox',
  tel: 'textbox', url: 'textbox', number: 'spinbutton', range: 'slider',
  checkbox: 'checkbox', radio: 'radio', button: 'button', submit: 'button',
  reset: 'button', image: 'button', file: 'button', color: 'button',
}

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SLOT'])

// ══════════════════════════════════════════════════════════════════════════════
// Section 2: ComputedStyle 缓存
// ══════════════════════════════════════════════════════════════════════════════

let _styleCache = new WeakMap()
let _pointerCache = new WeakMap()
let _visibilityCache = new WeakMap()

function cachedStyle(el) {
  let s = _styleCache.get(el)
  if (!s) {
    const win = el.ownerDocument?.defaultView || window
    s = win.getComputedStyle(el)
    _styleCache.set(el, s)
  }
  return s
}

/** Sum bounding offsets of enclosing same-origin iframes so coordinates align with the top viewport. */
function getFrameOffset(el) {
  let dx = 0
  let dy = 0
  let win = el?.ownerDocument?.defaultView
  while (win && win !== window) {
    let frame = null
    try { frame = win.frameElement } catch { break }
    if (!frame) break
    const r = frame.getBoundingClientRect()
    dx += r.left
    dy += r.top
    win = frame.ownerDocument?.defaultView
  }
  return { dx, dy }
}

/** Element bounding rect in top-level viewport CSS pixels (works across nested same-origin iframes). */
function viewportRect(el) {
  const r = el.getBoundingClientRect()
  if (!el?.ownerDocument || el.ownerDocument === document) return r
  const { dx, dy } = getFrameOffset(el)
  return { left: r.left + dx, top: r.top + dy, right: r.right + dx, bottom: r.bottom + dy, width: r.width, height: r.height }
}

/** Safe same-origin iframe document lookup (returns null for cross-origin or detached iframes). */
function sameOriginFrameDoc(iframe) {
  try {
    const doc = iframe.contentDocument
    if (!doc || !doc.body) return null
    return doc
  } catch {
    return null
  }
}

function clearCaches() {
  _styleCache = new WeakMap()
  _pointerCache = new WeakMap()
  _visibilityCache = new WeakMap()
}

// ══════════════════════════════════════════════════════════════════════════════
// Section 3: 可见性与 Pointer Events
// ══════════════════════════════════════════════════════════════════════════════

function isVisible(el) {
  const cached = _visibilityCache.get(el)
  if (cached !== undefined) return cached

  let visible = true
  // BODY/HTML are document roots and commonly have offsetParent === null;
  // treating them as hidden makes content-mode snapshots empty on real pages (and same-origin iframes).
  const doc = el.ownerDocument || document
  const isDocumentRoot = el === doc.body || el === doc.documentElement
  if (!isDocumentRoot && el.offsetParent === null) {
    const style = cachedStyle(el)
    if (style.position !== 'fixed' && style.position !== 'sticky' && style.display !== 'contents') {
      visible = false
    }
  }
  if (visible) {
    const style = cachedStyle(el)
    if (style.display === 'none' || style.visibility === 'hidden') visible = false
    else if (parseFloat(style.opacity) === 0) visible = false
  }

  _visibilityCache.set(el, visible)
  return visible
}

function receivesPointerEvents(el) {
  const cached = _pointerCache.get(el)
  if (cached !== undefined) return cached

  let current = el
  let receives = true
  const chain = []

  while (current && current !== document.documentElement) {
    const c = _pointerCache.get(current)
    if (c !== undefined) {
      receives = c
      break
    }
    chain.push(current)
    const style = cachedStyle(current)
    if (style.pointerEvents === 'none') {
      receives = false
      break
    }
    current = current.parentElement
  }

  for (const node of chain) {
    _pointerCache.set(node, receives)
  }
  return receives
}

// ══════════════════════════════════════════════════════════════════════════════
// Section 4: 角色解析
// ══════════════════════════════════════════════════════════════════════════════

function getInputRole(el) {
  const t = (el.type || 'text').toLowerCase()
  return INPUT_ROLE_MAP[t] || 'textbox'
}

function resolveRole(el) {
  if (isAriaHidden(el)) return null

  const explicit = el.getAttribute('role')
  if (explicit) {
    if (explicit === 'none' || explicit === 'presentation') return null
    return explicit.split(/\s+/)[0]
  }

  const tag = el.tagName
  if (tag === 'INPUT') return getInputRole(el)
  if (tag === 'A') return el.hasAttribute('href') ? 'link' : 'generic'
  if (tag === 'SECTION' || tag === 'ARTICLE') {
    return computeAccessibleName(el, 'region') ? 'region' : 'generic'
  }

  const mapped = TAG_ROLE_MAP[tag]
  if (mapped) return mapped
  if (mapped === null || GENERIC_TAGS.has(tag)) return 'generic'
  return null
}

function isAriaHidden(el) {
  let current = el
  while (current && current !== document.body) {
    if (current.getAttribute('aria-hidden') === 'true') return true
    current = current.parentElement
  }
  return false
}

function isInteractiveElement(el, role) {
  if (INTERACTIVE_ROLES.has(role)) return true
  if (el.hasAttribute('tabindex') && el.getAttribute('tabindex') !== '-1') return true
  if (el.isContentEditable) return true
  if (el.hasAttribute('onclick') || el.hasAttribute('onmousedown')) return true
  const cursor = cachedStyle(el).cursor
  if (cursor === 'pointer') return true
  return false
}

// ══════════════════════════════════════════════════════════════════════════════
// Section 5: 可访问名称计算
// ══════════════════════════════════════════════════════════════════════════════

function computeAccessibleName(el, role) {
  const ariaLabel = el.getAttribute('aria-label')
  if (ariaLabel) return ariaLabel.trim()

  const labelledBy = el.getAttribute('aria-labelledby')
  if (labelledBy) {
    const parts = labelledBy.split(/\s+/).map(id => {
      const ref = document.getElementById(id)
      return ref ? getNameFromContent(ref) : ''
    }).filter(Boolean)
    if (parts.length) return parts.join(' ')
  }

  const tag = el.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    if (el.id) {
      const label = document.querySelector(`label[for="${CSS.escape(el.id)}"]`)
      if (label) return getNameFromContent(label)
    }
    const parentLabel = el.closest('label')
    if (parentLabel) return getNameFromContent(parentLabel)
    if (el.placeholder) return el.placeholder
    if (el.title) return el.title
    return ''
  }

  if (tag === 'IMG' || tag === 'SVG') return el.getAttribute('alt') || el.title || ''
  if (tag === 'FIELDSET') {
    const legend = el.querySelector('legend')
    if (legend) return getNameFromContent(legend)
  }
  if (tag === 'FIGURE') {
    const cap = el.querySelector('figcaption')
    if (cap) return getNameFromContent(cap)
  }
  if (tag === 'TABLE') {
    const cap = el.querySelector('caption')
    if (cap) return getNameFromContent(cap)
  }

  if (NAME_FROM_CONTENT_ROLES.has(role)) {
    return getNameFromContent(el)
  }

  if (el.title) return el.title
  return ''
}

function getNameFromContent(el, maxLen = 100) {
  let text = ''
  const before = getPseudoContent(el, '::before')
  if (before) text += before

  for (const node of el.childNodes) {
    if (text.length >= maxLen) break
    if (node.nodeType === Node.TEXT_NODE) {
      text += node.textContent
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      if (node.tagName === 'INPUT' || node.tagName === 'TEXTAREA') {
        text += node.value || node.placeholder || ''
      } else if (node.tagName === 'SELECT') {
        const opt = node.options?.[node.selectedIndex]
        text += opt ? opt.textContent : ''
      } else if (!SKIP_TAGS.has(node.tagName)) {
        text += getNameFromContent(node, maxLen - text.length)
      }
    }
  }

  const after = getPseudoContent(el, '::after')
  if (after) text += after

  return normalizeWhitespace(text).slice(0, maxLen)
}

function getPseudoContent(el, pseudo) {
  try {
    const content = getComputedStyle(el, pseudo).content
    if (!content || content === 'none' || content === 'normal') return ''
    const match = content.match(/^["'](.*)["']$/)
    return match ? match[1] : ''
  } catch { return '' }
}

function normalizeWhitespace(text) {
  return text.replace(/\s+/g, ' ').trim()
}

// ══════════════════════════════════════════════════════════════════════════════
// Section 6: AriaNode 树构建
// ══════════════════════════════════════════════════════════════════════════════

function buildAriaTree(root, depth, maxDepth) {
  if (depth > maxDepth) return []
  const nodes = []
  const children = getTraversableChildren(root)

  for (const child of children) {
    if (child.nodeType === Node.TEXT_NODE) {
      const text = child.textContent.trim()
      if (text) nodes.push({ textContent: text })
      continue
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue
    if (SKIP_TAGS.has(child.tagName)) continue
    if (!isVisible(child)) continue

    if (child.tagName === 'IFRAME') {
      const fdoc = sameOriginFrameDoc(child)
      const label = (child.getAttribute('title') || child.getAttribute('name') || child.getAttribute('aria-label') || '').trim()
      if (fdoc) {
        const subNodes = buildAriaTree(fdoc.body, depth + 1, maxDepth)
        if (subNodes.length > 0) {
          const node = {
            role: 'iframe',
            name: label || (fdoc.title || '').slice(0, 60),
            ref: null,
            element: child,
            attrs: {},
            children: subNodes,
            pseudoBefore: '',
            pseudoAfter: '',
            _fingerprint: null,
          }
          node._fingerprint = computeFingerprint(node)
          nodes.push(node)
        }
      } else {
        const src = (child.getAttribute('src') || '').slice(0, 100)
        const node = {
          role: 'iframe',
          name: `${label ? `${label} ` : ''}(cross-origin${src ? `: ${src}` : ''})`.trim(),
          ref: null,
          element: child,
          attrs: {},
          children: [],
          pseudoBefore: '',
          pseudoAfter: '',
          _fingerprint: null,
        }
        node._fingerprint = computeFingerprint(node)
        nodes.push(node)
      }
      continue
    }

    const role = resolveRole(child)
    if (role === null) continue

    const interactive = isInteractiveElement(child, role)
    const shouldAssignRef = interactive && receivesPointerEvents(child)

    if (role === 'generic' && !shouldAssignRef) {
      const subNodes = buildAriaTree(child, depth, maxDepth)
      nodes.push(...subNodes)
      continue
    }

    const name = computeAccessibleName(child, role)
    const ref = shouldAssignRef ? assignRef(child, role, name) : null
    const attrs = buildAttrs(child, role)
    const subNodes = buildAriaTree(child, depth + 1, maxDepth)

    // textbox/searchbox/spinbutton: 值已在 attrs.value 中，跳过子文本节点避免重复
    const filteredChildren = (role === 'textbox' || role === 'searchbox' || role === 'spinbutton')
      ? subNodes.filter(n => n.textContent === undefined)
      : subNodes

    const node = {
      role, name, ref, element: child, attrs,
      children: filteredChildren,
      pseudoBefore: getPseudoContent(child, '::before'),
      pseudoAfter: getPseudoContent(child, '::after'),
      _fingerprint: null,
    }
    node._fingerprint = computeFingerprint(node)

    if (role === 'generic' && ref && filteredChildren.length === 1 && filteredChildren[0].ref) {
      nodes.push(filteredChildren[0])
    } else {
      nodes.push(node)
    }
  }

  return nodes
}

function getTraversableChildren(el) {
  const children = []
  if (el.shadowRoot) {
    for (const child of el.shadowRoot.childNodes) children.push(child)
  } else if (el.tagName === 'SLOT') {
    const assigned = el.assignedNodes({ flatten: true })
    if (assigned.length) {
      for (const node of assigned) children.push(node)
    } else {
      for (const child of el.childNodes) children.push(child)
    }
  } else {
    for (const child of el.childNodes) children.push(child)
  }

  const owns = el.getAttribute?.('aria-owns')
  if (owns) {
    for (const id of owns.split(/\s+/)) {
      const owned = document.getElementById(id)
      if (owned && !children.includes(owned)) children.push(owned)
    }
  }
  return children
}

function buildAttrs(el, role) {
  const attrs = {}
  if (role === 'heading') {
    const m = el.tagName.match(/^H(\d)$/)
    if (m) attrs.level = parseInt(m[1])
    else {
      const level = el.getAttribute('aria-level')
      if (level) attrs.level = parseInt(level)
    }
  }
  if (role === 'checkbox' || role === 'radio' || role === 'switch' || role === 'menuitemcheckbox') {
    const checked = el.checked ?? el.getAttribute('aria-checked')
    if (checked === true || checked === 'true') attrs.checked = true
    else if (checked === 'mixed') attrs.checked = 'mixed'
  }
  if (el.disabled || el.getAttribute('aria-disabled') === 'true') attrs.disabled = true
  if (el.getAttribute('aria-expanded') === 'true') attrs.expanded = true
  else if (el.getAttribute('aria-expanded') === 'false') attrs.expanded = false
  if (el.getAttribute('aria-selected') === 'true') attrs.selected = true
  if (el.getAttribute('aria-pressed') === 'true') attrs.pressed = true
  if (el.getAttribute('aria-required') === 'true' || el.required) attrs.required = true

  if ((role === 'textbox' || role === 'searchbox' || role === 'spinbutton') && el.value) {
    attrs.value = el.value.slice(0, 50)
  }
  if (role === 'combobox' && el.value) {
    const opt = el.querySelector(`option[value="${CSS.escape(el.value)}"]`)
    attrs.value = (opt ? opt.textContent.trim() : el.value).slice(0, 50)
  }
  if (role === 'link' && el.href) {
    attrs.url = el.href.slice(0, 120)
  }
  if (role === 'img') {
    const src = el.src || el.dataset?.src || el.getAttribute('data-original') || ''
    if (src) attrs.src = src.slice(0, 200)
  }

  if (document.activeElement === el) attrs.active = true
  const cursor = cachedStyle(el).cursor
  if (cursor === 'pointer' && !INTERACTIVE_ROLES.has(role)) attrs.cursor = 'pointer'

  return attrs
}

// ══════════════════════════════════════════════════════════════════════════════
// Section 7: Ref 管理（稳定 ref，跨快照复用）
// ══════════════════════════════════════════════════════════════════════════════

let _nextRef = 1
let refMap = new Map()

function assignRef(el, role, name) {
  const cached = el.__ariaRef
  if (cached && cached.role === role && cached.name === name) {
    return cached.ref
  }
  const ref = _nextRef++
  el.__ariaRef = { role, name, ref }
  return ref
}

function buildRefMap(tree) {
  const map = new Map()
  const walk = (nodes) => {
    for (const node of nodes) {
      if (node.ref && node.element) {
        map.set(`e${node.ref}`, node.element)
      }
      if (node.children) walk(node.children)
    }
  }
  walk(tree)
  return map
}

// Refs handed out outside the accessibility tree (form fields, Set-of-Mark labels) must survive the next snapshot.
let _extraRefs = new Map()

function resolveRef(refStr) {
  const el = refMap.get(refStr) || _extraRefs.get(refStr)
  if (!el) return null
  if (!el.isConnected) {
    refMap.delete(refStr)
    _extraRefs.delete(refStr)
    return null
  }
  return el
}

function resetRefs() {
  _nextRef = 1
  refMap = new Map()
  _extraRefs = new Map()
  _prevTree = null
  _prevElements = null
}

/** A ref for any element, consistent with the ref the accessibility snapshot gives it. */
function refFor(el) {
  const role = resolveRole(el) || 'generic'
  const ref = `e${assignRef(el, role, computeAccessibleName(el, role))}`
  if (refMap.get(ref) !== el) _extraRefs.set(ref, el)
  return ref
}

// ══════════════════════════════════════════════════════════════════════════════
// Section 8: 增量 Diff 引擎
// ══════════════════════════════════════════════════════════════════════════════

let _prevTree = null
let _prevElements = null

function computeFingerprint(node) {
  const a = node.attrs
  return `${node.role}|${node.name}|${a.checked || ''}|${a.disabled || ''}|${a.value || ''}|${a.expanded ?? ''}|${a.selected || ''}|${a.active || ''}`
}

function buildElementMap(tree) {
  const map = new WeakMap()
  const walk = (nodes) => {
    for (const node of nodes) {
      if (node.element) map.set(node.element, node)
      if (node.children) walk(node.children)
    }
  }
  walk(tree)
  return map
}

function diffTree(currentNodes, prevElementMap) {
  if (!prevElementMap) return currentNodes.map(n => ({ ...n, _status: 'changed' }))

  return currentNodes.map(node => {
    if (node.textContent !== undefined) {
      return node
    }

    const prev = prevElementMap.get(node.element)
    if (!prev) {
      return { ...node, _status: 'changed', children: markAllChanged(node.children) }
    }

    if (node._fingerprint === prev._fingerprint) {
      const childrenChanged = hasChildrenChanged(node.children, prevElementMap)
      if (!childrenChanged) {
        return { ...node, _status: 'same' }
      }
      return {
        ...node,
        _status: 'partial',
        children: diffTree(node.children, prevElementMap),
      }
    }

    return { ...node, _status: 'changed', children: markAllChanged(node.children) }
  })
}

function hasChildrenChanged(children, prevElementMap) {
  for (const child of children) {
    if (child.textContent !== undefined) continue
    const prev = prevElementMap.get(child.element)
    if (!prev || child._fingerprint !== prev._fingerprint) return true
    if (hasChildrenChanged(child.children || [], prevElementMap)) return true
  }
  return false
}

function markAllChanged(nodes) {
  if (!nodes) return []
  return nodes.map(n => n.textContent !== undefined ? n : { ...n, _status: 'changed' })
}

// ══════════════════════════════════════════════════════════════════════════════
// Section 9: 快照渲染器（YAML-like 输出）
// ══════════════════════════════════════════════════════════════════════════════

function renderSnapshot(tree, incremental = false) {
  const lines = []
  renderNodes(tree, 0, lines, incremental)
  return lines.join('\n')
}

function renderNodes(nodes, depth, lines, incremental) {
  for (const node of nodes) {
    if (node.textContent !== undefined) {
      if (!incremental || !node._status || node._status !== 'same') {
        const text = normalizeWhitespace(node.textContent)
        if (text) lines.push(`${indent(depth)}- text: "${text.slice(0, 150)}"`)
      }
      continue
    }

    if (incremental && node._status === 'same' && node.ref) {
      lines.push(`${indent(depth)}- ref=e${node.ref} [unchanged]`)
      continue
    }
    if (incremental && node._status === 'same' && !node.ref) {
      continue
    }

    const line = renderNodeLine(node, depth)
    lines.push(line)

    if (node.attrs?.url) {
      lines.push(`${indent(depth + 1)}- /url: ${node.attrs.url}`)
    }

    if (node.children && node.children.length > 0 && !node._inlineCollapsed) {
      renderNodes(node.children, depth + 1, lines, incremental)
    }
  }
}

function renderNodeLine(node, depth) {
  let line = `${indent(depth)}- ${node.role}`
  if (node.name) line += ` "${node.name.slice(0, 80)}"`

  const a = node.attrs || {}
  if (a.level) line += ` [level=${a.level}]`
  if (a.checked === true) line += ' [checked]'
  else if (a.checked === 'mixed') line += ' [checked=mixed]'
  if (a.disabled) line += ' [disabled]'
  if (a.expanded === true) line += ' [expanded]'
  else if (a.expanded === false) line += ' [collapsed]'
  if (a.selected) line += ' [selected]'
  if (a.pressed) line += ' [pressed]'
  if (a.required) line += ' [required]'
  if (a.active) line += ' [active]'
  if (node.ref) line += ` [ref=e${node.ref}]`
  if (a.cursor) line += ` [cursor=${a.cursor}]`

  if (a.value) line += `: ${a.value}`
  else {
    const inlineText = getInlineText(node)
    if (inlineText) line += `: ${inlineText}`
  }

  return line
}

function getInlineText(node) {
  if (!node.children || node.children.length !== 1) return ''
  const child = node.children[0]
  if (child.textContent !== undefined) {
    const text = normalizeWhitespace(child.textContent)
    if (text && text.length <= 80) {
      node._inlineCollapsed = true
      return text
    }
  }
  return ''
}

function indent(depth) {
  return '  '.repeat(depth)
}

// ══════════════════════════════════════════════════════════════════════════════
// Section 10: Content 模式提取器
// ══════════════════════════════════════════════════════════════════════════════

function takeContentSnapshot() {
  const sections = []
  const seen = new Set()

  const mainContent = document.querySelector('main, [role="main"], article, .content, #content')
  const root = mainContent || document.body

  extractContent(root, sections, seen, 0)

  const snapshot = sections.join('\n')
  return {
    url: location.href,
    title: document.title,
    snapshot: snapshot || '(no readable content)',
    refCount: refMap.size,
    mode: 'content',
  }
}

function extractContent(el, sections, seen, depth) {
  if (depth > 15) return
  if (!isVisible(el)) return
  const tag = el.tagName
  if (SKIP_TAGS.has(tag) || tag === 'SVG') return

  if (/^H[1-6]$/.test(tag)) {
    const text = el.innerText?.trim()
    if (text && !seen.has(text)) {
      seen.add(text)
      sections.push(`${'#'.repeat(parseInt(tag[1]))} ${text}`)
    }
    return
  }

  if (tag === 'A' && el.href) {
    const text = el.innerText?.trim()
    if (text && text.length > 2 && !seen.has(text)) {
      seen.add(text)
      const ref = assignRef(el, 'link', text.slice(0, 80))
      refMap.set(`e${ref}`, el)
      sections.push(`[${text.slice(0, 100)}](${el.href.slice(0, 120)}) [ref=e${ref}]`)
    }
    return
  }

  if (tag === 'IMG' || tag === 'PICTURE') {
    const imgEl = tag === 'PICTURE' ? el.querySelector('img') : el
    if (imgEl) {
      const alt = imgEl.alt || imgEl.title || ''
      const src = imgEl.src || imgEl.dataset?.src || imgEl.dataset?.original || imgEl.getAttribute('data-lazy-src') || ''
      if (src) sections.push(`![${alt.slice(0, 80)}](${src.slice(0, 200)})`)
      else if (alt) sections.push(`[image: ${alt.slice(0, 80)}]`)
    }
    return
  }

  if (tag === 'VIDEO') {
    const title = el.title || el.getAttribute('aria-label') || ''
    const poster = el.poster || ''
    const src = el.src || el.querySelector('source')?.src || ''
    let line = `[video${title ? ': ' + title.slice(0, 60) : ''}]`
    if (poster) line += ` poster: ${poster.slice(0, 200)}`
    if (src) line += ` src: ${src.slice(0, 200)}`
    sections.push(line)
    return
  }

  if (tag === 'LI') {
    const text = el.innerText?.trim()
    if (text && text.length > 2 && !seen.has(text)) {
      seen.add(text)
      sections.push(`- ${text.slice(0, 300)}`)
    }
    return
  }

  if (tag === 'P' || tag === 'BLOCKQUOTE' || tag === 'FIGCAPTION' || tag === 'PRE') {
    const text = el.innerText?.trim()
    if (text && text.length > 2 && !seen.has(text)) {
      seen.add(text)
      sections.push(text.slice(0, 500))
    }
    return
  }

  const bgImage = cachedStyle(el).backgroundImage
  if (bgImage && bgImage !== 'none' && bgImage.startsWith('url(')) {
    const bgUrl = bgImage.slice(5, -2).replace(/['"]/g, '')
    if (bgUrl && !bgUrl.startsWith('data:') && bgUrl.length < 300) {
      sections.push(`![bg](${bgUrl.slice(0, 200)})`)
    }
  }

  const childEls = el.shadowRoot ? el.shadowRoot.children : el.children
  for (const child of childEls) {
    extractContent(child, sections, seen, depth + 1)
  }

  if (childEls.length === 0) {
    const text = el.innerText?.trim()
    if (text && text.length > 3 && !seen.has(text)) {
      seen.add(text)
      sections.push(text.slice(0, 300))
    }
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// Section 11: DOM 稳定检测
// ══════════════════════════════════════════════════════════════════════════════

function waitForDomStable(timeout = 5000, stableMs = 500) {
  return new Promise((resolve) => {
    let lastMutationTime = Date.now()
    let settled = false

    const observer = new MutationObserver(() => { lastMutationTime = Date.now() })
    observer.observe(document.body, { childList: true, subtree: true, characterData: true })

    const checkInterval = setInterval(() => {
      if (Date.now() - lastMutationTime >= stableMs && !settled) {
        settled = true
        cleanup()
        resolve('stable')
      }
    }, 100)

    const deadline = setTimeout(() => {
      if (!settled) { settled = true; cleanup(); resolve('timeout') }
    }, timeout)

    function cleanup() {
      observer.disconnect()
      clearInterval(checkInterval)
      clearTimeout(deadline)
    }
  })
}

// ══════════════════════════════════════════════════════════════════════════════
// Section 11b: Agent 光标、高亮环与状态条（closed shadow root，页面样式不会泄漏进来）
// ══════════════════════════════════════════════════════════════════════════════

const AGENT_IDLE_MS = 15000
const AGENT_MOVE_MS = 420
const STOP_GUARD_MS = 5000
const MARK_COLORS = ['#e5484d', '#0b7ff0', '#2f9e5f', '#e8590c', '#8e4ec6', '#d6409f', '#0c9488', '#a16207']
const _agent = { host: null, cursor: null, ripple: null, ring: null, pill: null, text: null, back: null, resume: null, marks: null, owner: '', backWanted: false, x: 0, y: 0, idleTimer: 0, stoppedAt: 0 }
/** How long the "已完成 · 回到对话" pill stays after a run ends. */
const AGENT_DONE_MS = 8000

const AGENT_CSS = `
:host{all:initial}
.cursor{position:fixed;left:0;top:0;width:28px;height:28px;opacity:0;transition:transform .42s cubic-bezier(.22,.8,.26,1),opacity .2s;filter:drop-shadow(0 2px 3px rgba(0,0,0,.35));will-change:transform;pointer-events:none}
.cursor.on{opacity:1}
.cursor svg{display:block}
.ripple{position:absolute;left:-11px;top:-13px;width:32px;height:32px;box-sizing:border-box;border-radius:50%;border:2px solid #7c6cff;opacity:0}
.ripple.go{animation:tt-rip .55s ease-out}
@keyframes tt-rip{0%{transform:scale(.3);opacity:.95}100%{transform:scale(1.7);opacity:0}}
.ring{position:fixed;left:0;top:0;width:0;height:0;border-radius:8px;box-shadow:0 0 0 2px #6d5dfc,0 0 0 6px rgba(109,93,252,.22);opacity:0;pointer-events:none;transition:left .32s cubic-bezier(.22,.8,.26,1),top .32s cubic-bezier(.22,.8,.26,1),width .32s cubic-bezier(.22,.8,.26,1),height .32s cubic-bezier(.22,.8,.26,1),opacity .2s}
.ring.on{opacity:1}
.pill{position:fixed;left:50%;bottom:22px;display:flex;align-items:center;gap:10px;max-width:min(560px,calc(100vw - 32px));box-sizing:border-box;padding:6px 6px 6px 14px;border-radius:999px;background:rgba(24,24,32,.92);color:#fff;font:500 13px/1.4 system-ui,-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.28),0 0 0 1px rgba(255,255,255,.1);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);opacity:0;transform:translate(-50%,10px);transition:opacity .2s,transform .2s;pointer-events:none}
.pill.on{opacity:1;transform:translate(-50%,0);pointer-events:auto}
.dot{flex:none;width:8px;height:8px;border-radius:50%;background:#8f84ff;animation:tt-pulse 1.4s ease-out infinite}
@keyframes tt-pulse{0%{box-shadow:0 0 0 0 rgba(143,132,255,.7)}100%{box-shadow:0 0 0 8px rgba(143,132,255,0)}}
.txt{min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.stop,.back,.resume{all:unset;flex:none;cursor:pointer;padding:4px 12px;border-radius:999px;background:rgba(255,255,255,.14);color:#fff;font-family:inherit;font-size:12px;font-weight:600;line-height:1.4}
.stop:hover{background:#e5484d}
.back{display:none;background:#6d5dfc}
.back:hover{background:#7f71ff}
.resume{display:none;background:#16a34a}
.resume:hover{background:#22c55e}
.pill.back-on .back{display:inline-block}
.pill.takeover .resume{display:inline-block}
.pill.takeover .dot{background:#f59e0b}
.stop:focus-visible,.back:focus-visible,.resume:focus-visible{outline:2px solid #fff;outline-offset:1px}
.pill.done .stop{display:none}
.pill.done .dot{background:#3ecf8e;animation:none}
.marks{position:fixed;inset:0;pointer-events:none}
.mark{position:fixed;box-sizing:border-box;border:2px solid;border-radius:3px}
.tag{position:absolute;left:-2px;top:-17px;padding:0 4px;border-radius:3px 3px 3px 0;color:#fff;font:700 11px/15px ui-monospace,SFMono-Regular,Consolas,monospace;white-space:nowrap}
.tag.in{top:0;left:0;border-radius:0 0 3px 0}
:host([data-capture]) .cursor,:host([data-capture]) .ring,:host([data-capture]) .pill{visibility:hidden;transition:none}
@media (prefers-reduced-motion:reduce){.cursor,.ring,.pill{transition:none}.ripple.go,.dot{animation:none}}
`

const sleepMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

function node$(tag, cls, parent) {
  const n = document.createElement(tag)
  if (cls) n.className = cls
  if (parent) parent.appendChild(n)
  return n
}

function cursorSvg() {
  const NS = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(NS, 'svg')
  svg.setAttribute('width', '28')
  svg.setAttribute('height', '28')
  svg.setAttribute('viewBox', '0 0 28 28')
  const defs = document.createElementNS(NS, 'defs')
  const grad = document.createElementNS(NS, 'linearGradient')
  grad.setAttribute('id', 'tt-cursor')
  grad.setAttribute('x1', '0')
  grad.setAttribute('y1', '0')
  grad.setAttribute('x2', '1')
  grad.setAttribute('y2', '1')
  for (const [offset, color] of [['0', '#7c6cff'], ['1', '#4f46e5']]) {
    const stop = document.createElementNS(NS, 'stop')
    stop.setAttribute('offset', offset)
    stop.setAttribute('stop-color', color)
    grad.appendChild(stop)
  }
  defs.appendChild(grad)
  svg.appendChild(defs)
  const path = document.createElementNS(NS, 'path')
  path.setAttribute('d', 'M5 3 L5 22 L10.2 17.2 L13.6 24.6 L16.9 23.1 L13.6 15.9 L20.6 15.9 Z')
  path.setAttribute('fill', 'url(#tt-cursor)')
  path.setAttribute('stroke', '#fff')
  path.setAttribute('stroke-width', '1.6')
  path.setAttribute('stroke-linejoin', 'round')
  svg.appendChild(path)
  return svg
}

function onAgentScroll() {
  _agent.ring?.classList.remove('on')
}

function agentEnsure() {
  if (_agent.host?.isConnected) return _agent
  const host = document.createElement('tokenytab-agent')
  host.setAttribute('style', 'all:initial !important;position:fixed !important;inset:0 !important;z-index:2147483647 !important;pointer-events:none !important;display:block !important;')
  const root = host.attachShadow({ mode: 'closed' })
  node$('style', '', root).textContent = AGENT_CSS
  _agent.marks = node$('div', 'marks', root)
  _agent.ring = node$('div', 'ring', root)
  _agent.cursor = node$('div', 'cursor', root)
  _agent.cursor.appendChild(cursorSvg())
  _agent.ripple = node$('span', 'ripple', _agent.cursor)
  _agent.pill = node$('div', 'pill', root)
  _agent.pill.setAttribute('role', 'status')
  node$('span', 'dot', _agent.pill)
  _agent.text = node$('span', 'txt', _agent.pill)
  _agent.resume = node$('button', 'resume', _agent.pill)
  _agent.resume.type = 'button'
  _agent.resume.textContent = '已完成，继续'
  _agent.resume.title = '完成手动操作后，让 TokenyTab 继续执行'
  _agent.resume.addEventListener('click', onAgentResume)
  _agent.back = node$('button', 'back', _agent.pill)
  _agent.back.type = 'button'
  _agent.back.textContent = '回到对话'
  _agent.back.title = '切回 TokenyTab 的对话页'
  _agent.back.addEventListener('click', onAgentBack)
  const stop = node$('button', 'stop', _agent.pill)
  stop.type = 'button'
  stop.textContent = '停止'
  stop.title = '停止 TokenyTab 的这次操作'
  stop.addEventListener('click', onAgentStop)
  _agent.host = host
  document.documentElement.appendChild(host)
  // The cursor enters from the status pill so its first move is visible.
  _agent.x = innerWidth / 2
  _agent.y = innerHeight - 60
  placeCursor(false)
  addEventListener('scroll', onAgentScroll, { capture: true, passive: true })
  return _agent
}

function placeCursor(animate) {
  const c = _agent.cursor
  c.style.transition = animate ? '' : 'none'
  c.style.transform = `translate(${_agent.x - 5}px, ${_agent.y - 3}px)`
  if (!animate) {
    void c.offsetWidth
    c.style.transition = ''
  }
}

function agentStatus(text) {
  if (_agent.text) _agent.text.textContent = text ? `TokenyTab 正在操作 · ${text}` : 'TokenyTab 正在操作'
}

function agentKeepAlive() {
  clearTimeout(_agent.idleTimer)
  _agent.idleTimer = setTimeout(agentHide, AGENT_IDLE_MS)
}

function agentShow(owner, status) {
  const a = agentEnsure()
  if (owner) a.owner = owner
  a.pill.classList.remove('done', 'takeover')
  a.pill.classList.toggle('back-on', _agent.backWanted)
  if (status || !a.text.textContent) agentStatus(status)
  a.pill.classList.add('on')
  a.cursor.classList.add('on')
  agentKeepAlive()
}

/** Pause for human-in-the-loop action (login, CAPTCHA, 2FA): hide cursor, keep pill visible with a Resume button. */
function agentTakeover(owner, reason) {
  const a = agentEnsure()
  if (owner) a.owner = owner
  a.pill.classList.remove('done')
  a.pill.classList.add('on', 'takeover')
  a.pill.classList.toggle('back-on', _agent.backWanted)
  a.cursor.classList.remove('on')
  a.ring?.classList.remove('on')
  if (a.text) a.text.textContent = reason ? `等待你操作 · ${reason}` : '请完成页面上的手动操作后点击继续'
  clearTimeout(_agent.idleTimer)
}

function onAgentResume(e) {
  e.preventDefault()
  e.stopPropagation()
  _agent.pill?.classList.remove('takeover')
  if (_agent.text) _agent.text.textContent = 'TokenyTab 正在继续操作…'
  try {
    chrome.runtime.sendMessage({ type: 'tokenytab:agent-resume', owner: _agent.owner }).catch(() => {})
  } catch {
    /* extension reloaded */
  }
  agentKeepAlive()
}

/** The run finished: the pill says so for a few seconds and offers the way back to the conversation. */
function agentDone() {
  if (!_agent.host) return
  _agent.pill.classList.add('done')
  _agent.pill.classList.toggle('back-on', _agent.backWanted)
  _agent.cursor.classList.remove('on')
  _agent.ring?.classList.remove('on')
  if (_agent.text) _agent.text.textContent = 'TokenyTab 已完成'
  clearTimeout(_agent.idleTimer)
  _agent.idleTimer = setTimeout(agentHide, AGENT_DONE_MS)
}

function onAgentBack(e) {
  e.preventDefault()
  e.stopPropagation()
  try {
    chrome.runtime.sendMessage({ type: 'tokenytab:agent-return', owner: _agent.owner }).catch(() => {})
  } catch {
    /* the extension was reloaded; the conversation page is gone */
  }
  if (_agent.pill?.classList.contains('done')) agentHide()
}

function agentHide() {
  clearTimeout(_agent.idleTimer)
  removeEventListener('scroll', onAgentScroll, { capture: true })
  _agent.host?.remove()
  Object.assign(_agent, { host: null, cursor: null, ripple: null, ring: null, pill: null, text: null, marks: null })
}

function onAgentStop(e) {
  e.preventDefault()
  e.stopPropagation()
  _agent.stoppedAt = Date.now()
  try {
    chrome.runtime.sendMessage({ type: 'tokenytab:agent-stop', owner: _agent.owner }).catch(() => {})
  } catch {
    /* the extension was reloaded; nothing left to stop */
  }
  if (_agent.text) _agent.text.textContent = 'TokenyTab 已停止操作'
  clearTimeout(_agent.idleTimer)
  _agent.idleTimer = setTimeout(agentHide, 1200)
}

/** Where the agent acts on an element: visually hidden inputs (custom checkboxes) act through their label. */
function pointTargetOf(el) {
  const r = el.getBoundingClientRect()
  if ((r.width < 2 || r.height < 2) && el.labels?.length) return el.labels[0]
  return el
}

/** Glide the cursor to an element (or {x, y}) and ring it; resolves when the move has played. */
async function agentPoint(target) {
  const a = _agent
  if (!a.host) return
  let x, y
  if (target instanceof Element) {
    const r = viewportRect(target)
    x = r.left + r.width / 2
    y = r.top + r.height / 2
    const ring = a.ring
    const fresh = !ring.classList.contains('on')
    if (fresh) ring.style.transition = 'none'
    Object.assign(ring.style, { left: `${r.left - 4}px`, top: `${r.top - 4}px`, width: `${r.width + 8}px`, height: `${r.height + 8}px`, borderRadius: '8px' })
    if (fresh) {
      void ring.offsetWidth
      ring.style.transition = ''
    }
    ring.classList.add('on')
  } else {
    x = target.x
    y = target.y
    Object.assign(a.ring.style, { left: `${x - 14}px`, top: `${y - 14}px`, width: '28px', height: '28px', borderRadius: '50%' })
    a.ring.classList.add('on')
  }
  x = Math.min(Math.max(x, 2), innerWidth - 2)
  y = Math.min(Math.max(y, 2), innerHeight - 2)
  const moved = Math.hypot(x - a.x, y - a.y) > 4
  a.x = x
  a.y = y
  placeCursor(true)
  if (moved && !reducedMotion()) await sleepMs(AGENT_MOVE_MS)
}

function agentPulse() {
  const r = _agent.ripple
  if (!r) return
  r.classList.remove('go')
  void r.offsetWidth
  r.classList.add('go')
}

/** Show the overlay for an action from the agent (messages carry `overlay` = the owning extension page). */
async function agentBefore(msg, target, status) {
  if (!msg.overlay) return
  if (Date.now() - _agent.stoppedAt < STOP_GUARD_MS) throw new Error('用户在页面上点击了「停止」，已终止 AI 操作')
  agentShow(msg.overlay, msg.status || status)
  if (target) await agentPoint(target)
}

function deepElementFromPoint(x, y) {
  let doc = document
  let cx = x
  let cy = y
  let el = doc.elementFromPoint(cx, cy)
  for (let depth = 0; el && depth < 12; depth++) {
    if (el.shadowRoot) {
      const inner = el.shadowRoot.elementFromPoint(cx, cy)
      if (!inner || inner === el) break
      el = inner
      continue
    }
    if (el.tagName === 'IFRAME') {
      const fdoc = sameOriginFrameDoc(el)
      if (!fdoc) break
      const fr = el.getBoundingClientRect()
      cx -= fr.left
      cy -= fr.top
      doc = fdoc
      const inner = fdoc.elementFromPoint(cx, cy)
      if (!inner || inner === el) break
      el = inner
      continue
    }
    break
  }
  return el
}

/** Hit-test the page under the overlay (the status pill accepts clicks, so hide it meanwhile). */
function pageElementAt(x, y) {
  const host = _agent.host
  host?.setAttribute('data-capture', '')
  try {
    const el = deepElementFromPoint(x, y)
    return el === host ? null : el
  } finally {
    host?.removeAttribute('data-capture')
  }
}

// ── Set-of-Mark：截图前给可交互元素画编号框，截图后移除 ──

function marksShow(labels) {
  const a = agentEnsure()
  a.host.setAttribute('data-capture', '')
  a.marks.textContent = ''
  if (!labels) return []
  clearCaches()
  const seen = new Set()
  const list = []
  for (const [ref, el] of [...refMap.entries(), ..._extraRefs.entries()]) {
    if (list.length >= 150) break
    if (seen.has(el) || !el.isConnected || el.tagName === 'FORM') continue
    seen.add(el)
    const r = viewportRect(el)
    if (r.width < 3 || r.height < 3 || r.bottom <= 0 || r.right <= 0 || r.top >= innerHeight || r.left >= innerWidth) continue
    const cx = Math.min(Math.max(r.left + r.width / 2, 1), innerWidth - 1)
    const cy = Math.min(Math.max(r.top + r.height / 2, 1), innerHeight - 1)
    const top = deepElementFromPoint(cx, cy)
    if (top && top !== el && !el.contains(top) && !top.contains(el)) continue
    const color = MARK_COLORS[list.length % MARK_COLORS.length]
    const box = node$('div', 'mark', a.marks)
    Object.assign(box.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, borderColor: color })
    const tag = node$('span', r.top < 17 ? 'tag in' : 'tag', box)
    tag.textContent = ref
    tag.style.background = color
    const role = resolveRole(el) || el.tagName.toLowerCase()
    list.push({ ref, role, name: (computeAccessibleName(el, role) || normalizeWhitespace(el.innerText || '')).slice(0, 40), x: Math.round(cx), y: Math.round(cy) })
  }
  clearCaches()
  return list
}

function marksHide() {
  if (!_agent.host) return
  _agent.marks.textContent = ''
  _agent.host.removeAttribute('data-capture')
  if (!_agent.pill.classList.contains('on')) agentHide()
}

// ── 效果验证：动作后 DOM 是否变化、URL 是否改变 ──

let _effect = null

function watchEffect() {
  if (_effect?.observers) for (const o of _effect.observers) o.disconnect()
  const effect = { mutations: 0, url: location.href, observers: [] }
  const attach = (doc) => {
    if (!doc?.documentElement) return
    const obs = new MutationObserver((records) => {
      for (const r of records) {
        const host = _agent.host
        if (host && (r.target === host || [...r.addedNodes, ...r.removedNodes].includes(host))) continue
        effect.mutations++
      }
    })
    obs.observe(doc.documentElement, { childList: true, subtree: true, attributes: true, characterData: true })
    effect.observers.push(obs)
  }
  attach(document)
  for (const iframe of document.querySelectorAll('iframe')) {
    const fdoc = sameOriginFrameDoc(iframe)
    if (fdoc) attach(fdoc)
  }
  _effect = effect
}

function takeEffect() {
  if (!_effect) return undefined
  for (const o of _effect.observers) o.disconnect()
  const result = { mutations: _effect.mutations, urlChanged: location.href !== _effect.url }
  _effect = null
  return result
}

// ── 真实感的鼠标事件序列 ──

function centerOf(el) {
  const r = el.getBoundingClientRect()
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
}

function pointerSequence(el, x, y) {
  const win = el.ownerDocument?.defaultView || window
  const base = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, view: win, button: 0 }
  const pointer = { ...base, pointerId: 1, pointerType: 'mouse', isPrimary: true }
  el.dispatchEvent(new win.PointerEvent('pointerover', pointer))
  el.dispatchEvent(new win.MouseEvent('mouseover', base))
  el.dispatchEvent(new win.PointerEvent('pointermove', pointer))
  el.dispatchEvent(new win.MouseEvent('mousemove', base))
  el.dispatchEvent(new win.PointerEvent('pointerdown', { ...pointer, buttons: 1 }))
  const proceed = el.dispatchEvent(new win.MouseEvent('mousedown', { ...base, buttons: 1 }))
  if (proceed && el !== (el.ownerDocument || document).activeElement && typeof el.focus === 'function' && el.tabIndex >= 0) el.focus({ preventScroll: true })
  el.dispatchEvent(new win.PointerEvent('pointerup', pointer))
  el.dispatchEvent(new win.MouseEvent('mouseup', base))
}

/** Press and release, then the element's own click() so default actions (links, toggles, submit) run. */
function clickLike(el) {
  const { x, y } = centerOf(el)
  pointerSequence(el, x, y)
  el.click()
}

function elName(el) {
  const role = resolveRole(el) || 'generic'
  return (computeAccessibleName(el, role) || normalizeWhitespace(el.innerText || el.value || '') || el.getAttribute('title') || el.tagName.toLowerCase()).slice(0, 30)
}

function isSubmitControl(el) {
  const type = (el.getAttribute('type') || '').toLowerCase()
  if (el.tagName === 'BUTTON') return (!type || type === 'submit') && !!el.form
  return el.tagName === 'INPUT' && (type === 'submit' || type === 'image')
}

/** What a click would hit, so the extension can ask before submitting or irreversible actions. */
function targetInfo(el) {
  const control = el.closest('button, input, a, [role="button"], [role="link"]') || el
  const role = resolveRole(control) || 'generic'
  const form = control.form || control.closest('form')
  return {
    tag: control.tagName.toLowerCase(),
    role,
    type: (control.getAttribute('type') || '').toLowerCase(),
    name: elName(control),
    submit: isSubmitControl(control),
    inForm: !!form,
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// Section 11c: 表单字段提取与赋值（React/Vue 安全）
// ══════════════════════════════════════════════════════════════════════════════

const FIELD_SELECTOR = 'input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"], [role="combobox"], [role="checkbox"], [role="switch"], [role="radio"]'
const NON_FIELD_TYPES = new Set(['hidden', 'submit', 'button', 'reset', 'image'])
const DATE_KINDS = new Set(['date', 'time', 'datetime-local', 'month', 'week'])
const TRUE_WORDS = /^(true|1|yes|y|on|checked|是|勾选|选中|选择|确认|同意)$/i
const FALSE_WORDS = /^(false|0|no|n|off|unchecked|否|不|不勾选|不选|取消|取消勾选)?$/i

function deepQueryAll(root, selector, out = [], depth = 0) {
  if (depth > 6) return out
  for (const el of root.querySelectorAll(selector)) out.push(el)
  for (const el of root.querySelectorAll('*')) {
    if (el.shadowRoot) deepQueryAll(el.shadowRoot, selector, out, depth + 1)
    if (el.tagName === 'IFRAME') {
      const fdoc = sameOriginFrameDoc(el)
      if (fdoc) deepQueryAll(fdoc, selector, out, depth + 1)
    }
  }
  return out
}

function fieldKind(el) {
  const tag = el.tagName
  if (tag === 'INPUT') {
    const type = (el.getAttribute('type') || 'text').toLowerCase()
    return NON_FIELD_TYPES.has(type) ? null : type
  }
  if (tag === 'TEXTAREA') return 'textarea'
  if (tag === 'SELECT') return el.multiple ? 'multiselect' : 'select'
  const role = el.getAttribute('role')
  if (role === 'checkbox' || role === 'switch') return 'checkbox-aria'
  if (role === 'radio') return 'radio-aria'
  if (role === 'combobox') return el.isContentEditable ? 'richtext' : 'combobox'
  if (el.isContentEditable) return el.parentElement?.isContentEditable ? null : 'richtext'
  return null
}

const textOf = (n) => (n ? normalizeWhitespace(n.innerText || n.textContent || '').slice(0, 80) : '')

/** Label text without the controls inside it (a <label> wrapping a <select> would read its options). */
function labelText(label) {
  const copy = label.cloneNode(true)
  for (const c of copy.querySelectorAll('input, select, textarea, button, [contenteditable]')) c.remove()
  return normalizeWhitespace(copy.textContent || '').slice(0, 80)
}

function explicitLabel(el) {
  const aria = el.getAttribute('aria-label')
  if (aria?.trim()) return aria.trim().slice(0, 80)
  const by = el.getAttribute('aria-labelledby')
  if (by) {
    const t = by.split(/\s+/).map((id) => textOf(document.getElementById(id))).filter(Boolean).join(' ')
    if (t) return t
  }
  if (el.labels?.length) {
    const t = [...el.labels].map(labelText).filter(Boolean).join(' ')
    if (t) return t
  }
  return ''
}

/** Text just before the field ("姓名：<input>", table cells, a <div> label above it). */
function nearbyLabel(el) {
  let node = el
  for (let depth = 0; node && node !== document.body && depth < 3; depth++, node = node.parentElement) {
    for (let p = node.previousSibling; p; p = p.previousSibling) {
      if (p.nodeType === Node.TEXT_NODE) {
        const t = normalizeWhitespace(p.textContent)
        if (t) return t.length <= 60 ? t : ''
        continue
      }
      if (p.nodeType !== Node.ELEMENT_NODE) continue
      if (p.matches(FIELD_SELECTOR) || p.querySelector('input:not([type="hidden"]), select, textarea')) return ''
      const t = textOf(p)
      if (t) return t.length <= 60 ? t : ''
    }
  }
  return ''
}

function groupLabel(el) {
  const legend = el.closest('fieldset')?.querySelector(':scope > legend')
  if (legend) return textOf(legend)
  const group = el.closest('[role="radiogroup"], [role="group"]')
  return group ? explicitLabel(group) : ''
}

function choiceLabel(el) {
  return explicitLabel(el) || textOf(el) || el.value || ''
}

const optionLabel = (o) => normalizeWhitespace(o.label || o.textContent || '').slice(0, 60)

function radioGroupOf(el) {
  if (el.getAttribute('role') === 'radio') {
    const group = el.closest('[role="radiogroup"]')
    return group ? [...group.querySelectorAll('[role="radio"]')] : [el]
  }
  if (!el.name) return [el]
  const scope = el.form || el.getRootNode()
  return [...scope.querySelectorAll('input[type="radio"]')].filter((r) => r.name === el.name && r.form === el.form)
}

const isChecked = (el) => (el.tagName === 'INPUT' ? el.checked : el.getAttribute('aria-checked') === 'true')

/** The field's label, without the trailing "：" / "*" that visual labels carry. */
function labelFor(el, kind) {
  let label
  if (kind === 'radio' || kind === 'radio-aria') {
    const first = radioGroupOf(el)[0] || el
    label = groupLabel(first) || explicitLabel(first.closest('[role="radiogroup"]') || first.parentElement || first) || nearbyLabel(first) || el.name
  } else if (kind === 'checkbox' || kind === 'checkbox-aria') {
    label = explicitLabel(el) || textOf(el) || nearbyLabel(el) || el.name
  } else {
    label = explicitLabel(el) || nearbyLabel(el) || el.getAttribute('aria-placeholder') || el.placeholder || el.title || el.name || el.id
  }
  return (label || '').replace(/[\s:：*＊]+$/, '')
}

function fieldVisible(el, kind) {
  if (isVisible(el)) {
    const r = el.getBoundingClientRect()
    if (r.width > 0 && r.height > 0) return true
  }
  // Custom checkboxes/radios hide the native input and show their label instead.
  return (kind === 'checkbox' || kind === 'radio') && !!el.labels && [...el.labels].some((l) => isVisible(l))
}

function maskedValue(el, value) {
  return el.type === 'password' && value ? '•'.repeat(Math.min(value.length, 8)) : value
}

function describeField(el, kind) {
  const f = { ref: refFor(el), kind, label: labelFor(el, kind) }
  const name = el.getAttribute('name')
  if (name) f.name = name
  if (el.required || el.getAttribute('aria-required') === 'true') f.required = true
  if (el.disabled || el.getAttribute('aria-disabled') === 'true') f.disabled = true
  if (el.readOnly) f.readonly = true
  if (el.placeholder) f.placeholder = el.placeholder.slice(0, 60)
  if (kind === 'radio' || kind === 'radio-aria') {
    f.options = radioGroupOf(el).map((r) => ({ ref: refFor(r), value: r.value ?? r.getAttribute('data-value') ?? '', label: choiceLabel(r), checked: isChecked(r) || undefined }))
    f.value = f.options.find((o) => o.checked)?.label || ''
  } else if (kind === 'checkbox' || kind === 'checkbox-aria') {
    f.checked = isChecked(el)
    const group = groupLabel(el)
    if (group && group !== f.label) f.group = group
    if (el.value && el.value !== 'on') f.value = el.value
  } else if (kind === 'select' || kind === 'multiselect') {
    f.options = [...el.options].slice(0, 80).map((o) => ({ value: o.value, label: optionLabel(o), selected: o.selected || undefined, disabled: o.disabled || undefined }))
    f.value = [...el.selectedOptions].map(optionLabel).join(', ')
  } else if (kind === 'richtext' || kind === 'combobox') {
    f.value = normalizeWhitespace(el.innerText || '').slice(0, 200)
  } else if (kind === 'file') {
    f.value = [...(el.files || [])].map((x) => x.name).join(', ')
  } else {
    f.value = maskedValue(el, el.value || '')
    if (el.min) f.min = el.min
    if (el.max) f.max = el.max
    if (el.maxLength > 0) f.maxLength = el.maxLength
    if (el.pattern) f.pattern = el.pattern
  }
  return f
}

function collectFormFields(root) {
  clearCaches()
  const fields = []
  const forms = []
  const radios = new Set()
  for (const el of deepQueryAll(root, FIELD_SELECTOR)) {
    if (fields.length >= 150) break
    const kind = fieldKind(el)
    if (!kind || !fieldVisible(el, kind)) continue
    if (kind === 'radio' || kind === 'radio-aria') {
      const group = radioGroupOf(el)
      if (group.some((r) => radios.has(r))) continue
      for (const r of group) radios.add(r)
    }
    const f = describeField(el, kind)
    const form = el.form || el.closest('form')
    if (form) {
      if (!forms.includes(form)) forms.push(form)
      f.form = forms.indexOf(form)
    }
    fields.push(f)
  }
  const formInfo = forms.map((form, index) => {
    const submits = [...form.querySelectorAll('button, input[type="submit"], input[type="image"]')]
      .filter((b) => isSubmitControl(b) && isVisible(b))
      .map((b) => ({ ref: refFor(b), label: elName(b) }))
    return { index, ref: refFor(form), name: form.getAttribute('name') || form.id || '', action: form.getAttribute('action') || '', method: (form.getAttribute('method') || 'get').toLowerCase(), submits }
  })
  clearCaches()
  return { url: location.href, title: document.title, fields, forms: formInfo, truncated: fields.length >= 150 }
}

function setNativeValue(el, value) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
  if (setter) setter.call(el, value)
  else el.value = value
}

function setNativeChecked(el, checked) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'checked')?.set
  if (setter) setter.call(el, checked)
  else el.checked = checked
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
}

function matchChoice(items, wanted) {
  const s = String(wanted).trim()
  const low = s.toLowerCase()
  if (!low) return undefined
  return items.find((i) => i.value === s) ||
    items.find((i) => i.label === s) ||
    items.find((i) => i.label.toLowerCase() === low || String(i.value).toLowerCase() === low) ||
    items.find((i) => i.label && i.label.toLowerCase().includes(low)) ||
    items.find((i) => i.label.length >= 2 && low.includes(i.label.toLowerCase()))
}

/** Put the caret at the end of (or select all of) an editable element. */
function selectEditable(el, all) {
  const range = document.createRange()
  range.selectNodeContents(el)
  if (!all) range.collapse(false)
  const sel = getSelection()
  sel.removeAllRanges()
  sel.addRange(range)
}

/** Find the real input behind a wrapper ref (custom components often expose the outer div). */
function editableOf(el) {
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el.isContentEditable) return el
  return el.querySelector('input:not([type="hidden"]), textarea, [contenteditable=""], [contenteditable="true"]') || el
}

/** Set one field to `value`; returns what reads back so the agent can verify instead of assume. */
async function fillField(el, value) {
  const kind = fieldKind(el)
  if (!kind) throw new Error('不是可填写的表单字段')
  if (el.disabled || el.getAttribute('aria-disabled') === 'true') throw new Error('字段已禁用')
  if (kind === 'file') throw new Error('文件选择框不能由 AI 填写，请让用户自己选择文件')
  if (kind === 'combobox') throw new Error('这是自定义下拉框：先用 browser_click 展开，再点击对应选项')

  if (kind === 'checkbox' || kind === 'checkbox-aria') {
    const want = typeof value === 'boolean' ? value : !FALSE_WORDS.test(String(value).trim())
    if (isChecked(el) !== want) clickLike(el)
    if (kind === 'checkbox' && el.checked !== want) setNativeChecked(el, want)
    return { verified: isChecked(el) === want, display: isChecked(el) ? '已勾选' : '未勾选' }
  }

  if (kind === 'radio' || kind === 'radio-aria') {
    const items = radioGroupOf(el).map((r) => ({ el: r, value: r.value ?? r.getAttribute('data-value') ?? '', label: choiceLabel(r) }))
    const matched = typeof value === 'boolean' ? undefined : matchChoice(items, value)
    const target = matched ? matched.el : value === true || TRUE_WORDS.test(String(value).trim()) ? el : null
    if (!target) throw new Error(`没有匹配「${value}」的选项；可选：${items.map((i) => i.label || i.value).join(' / ')}`)
    if (!isChecked(target)) {
      if (target !== el && _agent.host) await agentPoint(pointTargetOf(target))
      clickLike(target)
      if (target.tagName === 'INPUT' && !target.checked) setNativeChecked(target, true)
    }
    return { verified: isChecked(target), display: choiceLabel(target) }
  }

  if (kind === 'select' || kind === 'multiselect') {
    const items = [...el.options].map((o) => ({ el: o, value: o.value, label: optionLabel(o) }))
    const wanted = kind === 'multiselect' ? (Array.isArray(value) ? value : String(value).split(/[,，、]/)) : [Array.isArray(value) ? value[0] : value]
    const picked = wanted.map((w) => String(w).trim()).filter(Boolean).map((w) => {
      const m = matchChoice(items, w)
      if (!m) throw new Error(`没有匹配「${w}」的选项；可选：${items.slice(0, 30).map((i) => i.label || i.value).join(' / ')}`)
      return m.el
    })
    el.focus()
    if (kind === 'select') setNativeValue(el, picked[0]?.value ?? '')
    else for (const o of el.options) o.selected = picked.includes(o)
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
    el.blur()
    return { verified: picked.every((o) => o.selected), display: [...el.selectedOptions].map(optionLabel).join(', ') }
  }

  const text = Array.isArray(value) ? value.join(', ') : String(value ?? '')
  if (kind === 'richtext') {
    el.focus()
    selectEditable(el, true)
    let ok = false
    try {
      ok = document.execCommand(text ? 'insertText' : 'delete', false, text)
    } catch {
      ok = false
    }
    if (!ok || normalizeWhitespace(el.innerText) !== normalizeWhitespace(text)) {
      el.textContent = text
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }))
    }
    el.blur()
    const got = normalizeWhitespace(el.innerText || '')
    return { verified: got === normalizeWhitespace(text), display: got.slice(0, 80) }
  }

  if (el.readOnly) throw new Error('字段只读（通常是日期/下拉等自定义控件），请用 browser_click 操作')
  el.focus()
  setNativeValue(el, text)
  el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertReplacementText', data: text }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
  el.blur()
  const got = el.value
  const verified = got === text || (kind === 'number' && got !== '' && Number(got) === Number(text))
  let hint
  if (!verified && DATE_KINDS.has(kind)) hint = `${kind} 字段需要标准格式（date: YYYY-MM-DD，time: HH:MM，datetime-local: YYYY-MM-DDTHH:MM，month: YYYY-MM）`
  else if (!verified && got) hint = '页面改写了输入（可能有格式化或长度限制）'
  return { verified, display: maskedValue(el, got).slice(0, 120), hint }
}

// ══════════════════════════════════════════════════════════════════════════════
// Section 12: 主入口与消息处理器
// ══════════════════════════════════════════════════════════════════════════════

function takeSnapshot(maxDepth = 20, mode = 'accessibility', incremental = false) {
  clearCaches()

  if (mode === 'content') {
    const result = takeContentSnapshot()
    clearCaches()
    return result
  }

  const tree = buildAriaTree(document.body, 0, maxDepth)
  refMap = buildRefMap(tree)

  let snapshot
  if (incremental && _prevElements) {
    const diffResult = diffTree(tree, _prevElements)
    snapshot = renderSnapshot(diffResult, true)
  } else {
    snapshot = renderSnapshot(tree, false)
  }

  _prevTree = tree
  _prevElements = buildElementMap(tree)
  clearCaches()

  return {
    url: location.href,
    title: document.title,
    snapshot: snapshot || '(empty page)',
    refCount: refMap.size,
  }
}

function needRef(ref) {
  const el = resolveRef(ref)
  if (!el) throw new Error(`ref ${ref} 未找到或已失效，请重新获取快照`)
  return el
}

/** Run an async action and answer once; the listener must return true to keep the channel open. */
function asyncReply(sendResponse, fn) {
  Promise.resolve()
    .then(fn)
    .then(
      (result) => sendResponse({ success: true, ...result }),
      (e) => sendResponse({ success: false, error: e?.message || String(e) }),
    )
  return true
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Overlay messages say whether the owning page can be returned to (a TokenyTab tab, not the side panel).
  if (msg.overlay) _agent.backWanted = !!msg.overlayBack
  if (msg.action === 'ping') {
    sendResponse({ alive: true, url: window.location.href })
    return false
  }

  if (msg.action === 'waitForCondition') {
    const timeout = Math.min(Math.max(Number(msg.timeout) || 5000, 200), 10000)
    const selector = typeof msg.selector === 'string' && msg.selector.trim() ? msg.selector.trim() : null
    const text = typeof msg.text === 'string' && msg.text.trim() ? msg.text.trim() : null
    const matches = () => {
      if (selector) {
        try {
          const el = document.querySelector(selector)
          if (el && isVisible(el)) return true
        } catch {
          return false
        }
      }
      if (text) {
        const bodyText = document.body?.innerText || ''
        if (bodyText.includes(text)) return true
      }
      return false
    }
    if (!selector && !text) {
      sleepMs(timeout).then(() => sendResponse({ success: true, matched: true }))
      return true
    }
    if (matches()) {
      sendResponse({ success: true, matched: true })
      return false
    }
    return asyncReply(sendResponse, () => new Promise((resolve) => {
      let done = false
      const finish = (matched) => {
        if (done) return
        done = true
        observer.disconnect()
        clearInterval(poll)
        clearTimeout(timer)
        resolve({ matched })
      }
      const check = () => { if (matches()) finish(true) }
      const observer = new MutationObserver(check)
      if (document.body) observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true })
      const poll = setInterval(check, 150)
      const timer = setTimeout(() => finish(false), timeout)
    }))
  }

  if (msg.action === 'waitForStable') {
    waitForDomStable(msg.timeout || 5000, msg.stableMs || 500).then((reason) => {
      sendResponse({ success: true, reason })
    })
    return true
  }

  if (msg.action === 'snapshot') {
    try {
      if (msg.overlay && msg.status) agentShow(msg.overlay, msg.status)
      const result = takeSnapshot(msg.maxDepth, msg.mode, msg.incremental)
      const effect = takeEffect()
      if (effect) result.effect = effect
      // 诊断信息：空快照时附加 DOM 状态
      if (!result.snapshot || result.snapshot === '(empty page)') {
        result._debug = {
          bodyChildCount: document.body?.children?.length || 0,
          bodyInnerLength: (document.body?.innerHTML || '').length,
          bodyFirstChildTag: document.body?.firstElementChild?.tagName || 'none',
          bodyFirstChildId: document.body?.firstElementChild?.id || '',
          readyState: document.readyState,
          url: location.href,
        }
      }
      sendResponse({ success: true, ...result })
    } catch (e) {
      sendResponse({ success: false, error: e.message, stack: e.stack })
    }
    return false
  }

  if (msg.action === 'resetRefs') {
    resetRefs()
    sendResponse({ success: true })
    return false
  }

  if (msg.action === 'resolveRef') {
    const el = resolveRef(msg.ref)
    sendResponse({ found: !!el })
    return false
  }

  if (msg.action === 'clickRef') {
    return asyncReply(sendResponse, async () => {
      const el = needRef(msg.ref)
      el.scrollIntoView({ block: 'center', behavior: 'instant' })
      const target = targetInfo(el)
      await agentBefore(msg, pointTargetOf(el), `点击「${target.name}」`)
      watchEffect()
      agentPulse()
      clickLike(el)
      return { target }
    })
  }

  if (msg.action === 'clickAt') {
    return asyncReply(sendResponse, async () => {
      const x = Number(msg.x)
      const y = Number(msg.y)
      if (!(x >= 0 && y >= 0 && x <= innerWidth && y <= innerHeight)) throw new Error(`坐标 (${msg.x}, ${msg.y}) 不在视口内（视口 ${innerWidth}×${innerHeight} CSS 像素）`)
      const el = pageElementAt(x, y)
      if (!el) throw new Error(`坐标 (${x}, ${y}) 处没有元素`)
      const target = targetInfo(el)
      await agentBefore(msg, { x, y }, `点击 (${Math.round(x)}, ${Math.round(y)})${target.name ? `「${target.name}」` : ''}`)
      watchEffect()
      const base = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, view: window, button: 0 }
      for (let i = 1; i <= (msg.double ? 2 : 1); i++) {
        agentPulse()
        pointerSequence(el, x, y)
        el.dispatchEvent(new MouseEvent('click', { ...base, detail: i }))
      }
      if (msg.double) el.dispatchEvent(new MouseEvent('dblclick', { ...base, detail: 2 }))
      return { target }
    })
  }

  if (msg.action === 'describeTarget') {
    try {
      const el = msg.ref ? resolveRef(msg.ref) : pageElementAt(Number(msg.x), Number(msg.y))
      sendResponse({ success: true, target: el ? targetInfo(el) : null })
    } catch (e) {
      sendResponse({ success: false, error: e.message })
    }
    return false
  }

  if (msg.action === 'typeRef') {
    return asyncReply(sendResponse, async () => {
      const el = editableOf(needRef(msg.ref))
      el.scrollIntoView({ block: 'center', behavior: 'instant' })
      const name = elName(el)
      await agentBefore(msg, el, `输入「${name}」`)
      watchEffect()
      agentPulse()
      el.focus()
      const text = String(msg.text ?? '')
      if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) {
        if (!el.isContentEditable) throw new Error(`「${name}」不是输入框`)
        selectEditable(el, !!msg.clearFirst)
        if (msg.clearFirst) document.execCommand('delete')
        if (!document.execCommand('insertText', false, text)) {
          el.textContent = msg.clearFirst ? text : `${el.textContent}${text}`
          el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }))
        }
        const got = normalizeWhitespace(el.innerText || '')
        return { target: { name }, value: got.slice(-120), verified: got.includes(normalizeWhitespace(text)) }
      }
      let current = msg.clearFirst ? '' : el.value
      if (msg.clearFirst) {
        setNativeValue(el, '')
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }))
      }
      for (const char of text) {
        el.dispatchEvent(new KeyboardEvent('keydown', { key: char, bubbles: true, cancelable: true }))
        current += char
        setNativeValue(el, current)
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: char }))
        el.dispatchEvent(new KeyboardEvent('keyup', { key: char, bubbles: true }))
      }
      el.dispatchEvent(new Event('change', { bubbles: true }))
      const got = el.value
      return { target: { name }, value: maskedValue(el, got).slice(-120), verified: msg.clearFirst ? got === text : got.endsWith(text) }
    })
  }

  if (msg.action === 'hoverRef') {
    return asyncReply(sendResponse, async () => {
      const el = needRef(msg.ref)
      el.scrollIntoView({ block: 'center', behavior: 'instant' })
      const name = elName(el)
      await agentBefore(msg, el, `悬停「${name}」`)
      watchEffect()
      const { x, y } = centerOf(el)
      const base = { bubbles: true, clientX: x, clientY: y, view: window }
      el.dispatchEvent(new PointerEvent('pointerover', { ...base, pointerType: 'mouse', isPrimary: true }))
      el.dispatchEvent(new PointerEvent('pointerenter', { ...base, bubbles: false, pointerType: 'mouse', isPrimary: true }))
      el.dispatchEvent(new MouseEvent('mouseenter', base))
      el.dispatchEvent(new MouseEvent('mouseover', base))
      el.dispatchEvent(new MouseEvent('mousemove', base))
      return { target: { name } }
    })
  }

  if (msg.action === 'selectRef') {
    return asyncReply(sendResponse, async () => {
      const el = needRef(msg.ref)
      if (el.tagName !== 'SELECT') throw new Error('目标元素不是 select；自定义下拉框请用 browser_click 展开后点选')
      el.scrollIntoView({ block: 'center', behavior: 'instant' })
      const name = elName(el)
      await agentBefore(msg, el, `选择「${name}」`)
      watchEffect()
      agentPulse()
      const out = await fillField(el, msg.values || msg.value)
      return { target: { name }, value: out.display, verified: out.verified }
    })
  }

  if (msg.action === 'formFields') {
    try {
      const root = msg.ref ? resolveRef(msg.ref) : document
      if (!root) throw new Error(`ref ${msg.ref} 未找到或已失效，请重新获取快照`)
      if (msg.overlay) agentShow(msg.overlay, '读取表单')
      sendResponse({ success: true, ...collectFormFields(root) })
    } catch (e) {
      sendResponse({ success: false, error: e.message })
    }
    return false
  }

  if (msg.action === 'fillFields') {
    return asyncReply(sendResponse, async () => {
      const list = Array.isArray(msg.fields) ? msg.fields : []
      const results = []
      for (let i = 0; i < list.length; i++) {
        const { ref, value } = list[i]
        const r = { ref, label: '', value: '', verified: false }
        try {
          let el = needRef(ref)
          if (!fieldKind(el)) el = el.querySelector(FIELD_SELECTOR) || el
          r.label = labelFor(el, fieldKind(el)) || elName(el)
          el.scrollIntoView({ block: 'center', behavior: 'instant' })
          await agentBefore(msg, pointTargetOf(el), `填写表单 ${i + 1}/${list.length} ·「${r.label.slice(0, 20)}」`)
          agentPulse()
          const out = await fillField(el, value)
          r.value = out.display
          r.verified = out.verified
          if (!out.verified) r.error = out.hint || '读回的值与期望不一致'
        } catch (e) {
          r.error = e.message
        }
        results.push(r)
        if (msg.overlay) await sleepMs(80)
      }
      if (msg.overlay && _agent.host) agentStatus(`已填写 ${results.filter((r) => r.verified).length}/${list.length} 项（未提交）`)
      return { url: location.href, title: document.title, results }
    })
  }

  if (msg.action === 'marks') {
    try {
      if (msg.op === 'hide') {
        marksHide()
        sendResponse({ success: true })
      } else {
        const marks = marksShow(!!msg.labels)
        sendResponse({ success: true, marks, viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio } })
      }
    } catch (e) {
      sendResponse({ success: false, error: e.message })
    }
    return false
  }

  if (msg.action === 'agentOverlay') {
    if (msg.op === 'hide') agentHide()
    else if (msg.op === 'done') agentDone()
    else if (msg.op === 'takeover') agentTakeover(msg.overlay, msg.status)
    else agentShow(msg.overlay, msg.status)
    sendResponse({ success: true })
    return false
  }

  if (msg.action === 'extractTextRef') {
    try {
      const el = resolveRef(msg.ref)
      if (!el) { sendResponse({ success: false, error: `ref ${msg.ref} 未找到或已失效` }); return false }
      sendResponse({ success: true, text: el.innerText || '' })
    } catch (e) {
      sendResponse({ success: false, error: e.message })
    }
    return false
  }

  if (msg.action === 'scrollRef') {
    return asyncReply(sendResponse, async () => {
      const el = msg.ref ? resolveRef(msg.ref) : null
      await agentBefore(msg, el, msg.ref && el ? `滚动「${elName(el)}」` : '滚动页面')
      const px = msg.amount || 300
      const map = { up: [0, -px], down: [0, px], left: [-px, 0], right: [px, 0] }
      const [x, y] = map[msg.direction] || [0, px]
      if (!el) window.scrollBy(x, y)
      else el.scrollBy(x, y)
      return {}
    })
  }

  if (msg.action === 'pressKey') {
    return asyncReply(sendResponse, async () => {
      const target = msg.ref ? resolveRef(msg.ref) : document.activeElement || document.body
      if (msg.ref && !target) throw new Error(`ref ${msg.ref} 未找到或已失效`)
      const key = msg.key
      await agentBefore(msg, msg.ref ? target : null, `按键 ${[...(msg.modifiers || []), key].join('+')}`)
      watchEffect()
      const opts = { key, bubbles: true, cancelable: true }
      if (key === 'Enter') { opts.keyCode = 13; opts.code = 'Enter' }
      else if (key === 'Escape') { opts.keyCode = 27; opts.code = 'Escape' }
      else if (key === 'Tab') { opts.keyCode = 9; opts.code = 'Tab' }
      else if (key === 'Backspace') { opts.keyCode = 8; opts.code = 'Backspace' }
      else if (key === 'ArrowUp') { opts.keyCode = 38; opts.code = 'ArrowUp' }
      else if (key === 'ArrowDown') { opts.keyCode = 40; opts.code = 'ArrowDown' }
      else if (key === 'ArrowLeft') { opts.keyCode = 37; opts.code = 'ArrowLeft' }
      else if (key === 'ArrowRight') { opts.keyCode = 39; opts.code = 'ArrowRight' }

      if (msg.modifiers) {
        if (msg.modifiers.includes('Control') || msg.modifiers.includes('Ctrl')) opts.ctrlKey = true
        if (msg.modifiers.includes('Shift')) opts.shiftKey = true
        if (msg.modifiers.includes('Alt')) opts.altKey = true
        if (msg.modifiers.includes('Meta')) opts.metaKey = true
      }

      target.dispatchEvent(new KeyboardEvent('keydown', opts))
      target.dispatchEvent(new KeyboardEvent('keypress', opts))
      target.dispatchEvent(new KeyboardEvent('keyup', opts))

      if (key === 'Enter' && target.form) {
        target.form.requestSubmit ? target.form.requestSubmit() : target.form.submit()
      }
      return { target: { name: elName(target), inForm: !!target.form } }
    })
  }

  // ── 元素选择器（Inspector Mode）──
  if (msg.action === 'inspector:enable') { enableInspector(); sendResponse({ ok: true }); return false }
  if (msg.action === 'inspector:disable') { disableInspector(); sendResponse({ ok: true }); return false }
})

// ══════════════════════════════════════════════════════════════
// Inspector Mode — 元素选择器
// ══════════════════════════════════════════════════════════════

let _inspectorEnabled = false
let _inspectorOverlay = null
let _inspectorSelected = []

function getCssSelector(el) {
  if (el.id) return `#${el.id}`
  const parts = []
  let cur = el
  while (cur && cur !== document.body && cur !== document.documentElement) {
    let sel = cur.tagName.toLowerCase()
    if (cur.id) { parts.unshift(`#${cur.id}`); break }
    if (cur.className && typeof cur.className === 'string') {
      const cls = cur.className.trim().split(/\s+/).slice(0, 2).join('.')
      if (cls) sel += `.${cls}`
    }
    const parent = cur.parentElement
    if (parent) {
      const siblings = [...parent.children].filter(c => c.tagName === cur.tagName)
      if (siblings.length > 1) sel += `:nth-of-type(${siblings.indexOf(cur) + 1})`
    }
    parts.unshift(sel)
    cur = cur.parentElement
  }
  return parts.join(' > ')
}

function _inspectorMouseMove(e) {
  if (!_inspectorEnabled) return
  try { if (!chrome.runtime?.id) { disableInspector(); return } } catch { disableInspector(); return }
  const el = document.elementFromPoint(e.clientX, e.clientY)
  if (!el || el === _inspectorOverlay) return
  const rect = el.getBoundingClientRect()
  if (!_inspectorOverlay) return
  Object.assign(_inspectorOverlay.style, {
    display: 'block',
    top: rect.top + 'px', left: rect.left + 'px',
    width: rect.width + 'px', height: rect.height + 'px',
  })
}

function _inspectorClick(e) {
  e.preventDefault()
  e.stopPropagation()
  const el = document.elementFromPoint(e.clientX, e.clientY)
  if (!el || el === _inspectorOverlay) return
  try {
    if (!chrome.runtime?.id) { disableInspector(); return }
  } catch { disableInspector(); return }
  const rect = el.getBoundingClientRect()
  el.style.outline = '2px solid #2563eb'
  el.style.outlineOffset = '-2px'
  _inspectorSelected.push(el)
  chrome.runtime.sendMessage({
    type: 'inspector:selected',
    data: {
      cssSelector: getCssSelector(el),
      tagName: el.tagName.toLowerCase(),
      text: (el.textContent || '').trim().slice(0, 200),
      boundingRect: { top: rect.top, left: rect.left, width: rect.width, height: rect.height },
    },
  })
}

function enableInspector() {
  if (_inspectorEnabled) return
  _inspectorEnabled = true
  _inspectorOverlay = document.createElement('div')
  _inspectorOverlay.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483647;border:2px solid #4a9eff;background:rgba(74,158,255,0.1);display:none;'
  document.documentElement.appendChild(_inspectorOverlay)
  document.addEventListener('mousemove', _inspectorMouseMove, true)
  document.addEventListener('click', _inspectorClick, true)
}

function disableInspector() {
  _inspectorEnabled = false
  if (_inspectorOverlay) { _inspectorOverlay.remove(); _inspectorOverlay = null }
  document.removeEventListener('mousemove', _inspectorMouseMove, true)
  document.removeEventListener('click', _inspectorClick, true)
  for (const el of _inspectorSelected) { el.style.outline = ''; el.style.outlineOffset = '' }
  _inspectorSelected = []
}
