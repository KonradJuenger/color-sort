const $ = (id) => document.getElementById(id)
const canvas = $('plot'),
  ctx = canvas.getContext('2d', { alpha: false })
const model = $('model'),
  method = $('method'),
  amount = $('amount')
const tip = $('tip'),
  status = $('status')
let image,
  result,
  worker,
  is3d = false,
  sequence = 0,
  timer,
  frame,
  sliderTimer
let zoom, panX, panY, yaw, pitch, hit, scale
const samples = ['Afterglow', 'Hummingbird', 'Dunes']
const clamp = (x, low, high) => Math.max(low, Math.min(x, high))
function notify(message, duration = 2400) {
  clearTimeout(timer)
  status.textContent = message
  status.hidden = false
  if (duration) timer = setTimeout(() => (status.hidden = true), duration)
}

function reset() {
  zoom = 1
  panX = panY = 0
  yaw = -0.85
  pitch = 0.32
  schedule()
}
function schedule() {
  if (!frame) frame = requestAnimationFrame(draw)
}
function magnify(factor, x = canvas.clientWidth / 2, y = canvas.clientHeight / 2) {
  const next = clamp(zoom * factor, 0.25, 64)
  panX += (x - canvas.clientWidth / 2 - panX) * (1 - next / zoom)
  panY += (y - canvas.clientHeight / 2 - panY) * (1 - next / zoom)
  zoom = next
  tip.hidden = true
  schedule()
}
function draw() {
  frame = 0
  $('reset').textContent = Math.round(zoom * 100) + '%'
  const dpr = Math.min(devicePixelRatio, 2)
  const W = Math.round(canvas.clientWidth * dpr),
    H = Math.round(canvas.clientHeight * dpr)
  if (canvas.width !== W || canvas.height !== H) {
    canvas.width = W
    canvas.height = H
  }
  if (!result || !W || !H) return
  const buffer = ctx.createImageData(W, H),
    screen = new Uint32Array(buffer.data.buffer)
  screen.fill(0xff000000)
  if (hit?.length !== screen.length) hit = new Uint32Array(screen.length)
  hit.fill(0)
  const ox = W / 2 + panX * dpr,
    oy = H / 2 + panY * dpr
  const { v, xy, width, height } = result,
    colors = image.colors
  const grid = 'neighborDelta' in result
  const mobile = W < H
  scale = v
    ? (Math.min(W, H) * 0.83 * zoom) / result.span
    : Math.min(W / (mobile && !grid ? height : width), H / (mobile && !grid ? width : height)) *
      (grid ? 0.89 : 1) *
      zoom
  const size = Math.max(
    1,
    Math.round(Math.min(7 * dpr, Math.sqrt((W * H) / colors.length) * 0.72 * Math.sqrt(zoom))),
  )
  const c = Math.cos(yaw),
    s = Math.sin(yaw),
    cp = Math.cos(pitch),
    sp = Math.sin(pitch)
  const depth = v ? new Float32Array(W * H).fill(-Infinity) : null
  for (let i = 0; i < colors.length; i++) {
    let x, y, z
    if (v) {
      const a = v[i * 3] - result.center[0],
        b = v[i * 3 + 1] - result.center[1],
        d = v[i * 3 + 2] - result.center[2]
      x = ox + scale * (a * c - d * s)
      y = oy + scale * (-b * cp + (a * s + d * c) * sp)
      z = b * sp + (a * s + d * c) * cp
    } else {
      const a = xy[2 * i] + 0.5 - width / 2,
        b = xy[2 * i + 1] + 0.5 - height / 2
      x = ox + scale * (mobile && !grid ? b : a)
      y = oy + scale * (mobile && !grid ? -a : b)
    }
    const tile = grid && !v
    const radius = (tile ? scale : size) / 2
    const l = Math.round(x - radius),
      t = Math.round(y - radius)
    const right = tile ? Math.round(x + radius) : l + size,
      bottom = tile ? Math.round(y + radius) : t + size
    if (l >= W || right <= 0 || t >= H || bottom <= 0) continue
    for (let row = Math.max(0, t); row < Math.min(H, bottom); row++) {
      for (let col = Math.max(0, l); col < Math.min(W, right); col++) {
        const p = row * W + col
        if (depth) {
          if (z < depth[p]) continue
          depth[p] = z
        }
        screen[p] = colors[i]
        hit[p] = i + 1
      }
    }
  }
  // Keep pure black particles discoverable on the black background.
  // Only outline empty screen pixels. Export always uses the source data.
  if (image.hasBlack) {
    for (let i = W; i < screen.length - W; i++) {
      if (!hit[i] || screen[i] !== 0xff000000) continue
      if (!hit[i - W]) screen[i - W] = 0xff333333
      if (!hit[i + W]) screen[i + W] = 0xff333333
      if (i % W && !hit[i - 1]) screen[i - 1] = 0xff333333
      if (i % W < W - 1 && !hit[i + 1]) screen[i + 1] = 0xff333333
    }
  }
  ctx.putImageData(buffer, 0, 0)
  if (v) {
    ctx.save()
    ctx.translate(58 * dpr, H - 52 * dpr)
    ctx.scale(dpr, dpr)
    ctx.font = '11px Inter'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const names = {
      RGB: ['R', 'G', 'B'],
      OKLab: ['a', 'L', 'b'],
      CIELAB: ['a*', 'L*', 'b*'],
      HSV: ['S cos H', 'V', 'S sin H'],
    }
    ;[
      [c, s * sp],
      [0, -cp],
      [-s, c * sp],
    ].forEach(([x, y], i) => {
      ctx.strokeStyle = '#777'
      ctx.fillStyle = '#ccc'
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(30 * x, 30 * y)
      ctx.stroke()
      ctx.fillText(names[model.value][i], 42 * x, 42 * y)
    })
    ctx.restore()
  }
}
new ResizeObserver(schedule).observe(canvas)
function compute() {
  if (!image) return
  clearTimeout(sliderTimer)
  worker?.terminate()
  tip.hidden = true
  result = null
  $('score').textContent = '—'
  $('save').disabled = true
  clearTimeout(timer)
  timer = setTimeout(() => notify('Sorting pixels…', 0), 300)
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
  worker.onmessage = ({ data, target }) => {
    if (target !== worker) return
    if (data.progress) {
      if (!status.hidden) status.textContent = data.progress
      return
    }
    clearTimeout(timer)
    status.hidden = true
    result = data
    if (data.neighborDelta != null) $('score').textContent = data.neighborDelta.toFixed(2)
    if (data.clusters && data.clusters < +amount.value)
      notify('Found ' + data.clusters + (data.clusters === 1 ? ' group' : ' groups') + ' for this image')
    const v = data.v
    if (v) {
      const min = [Infinity, Infinity, Infinity],
        max = [-Infinity, -Infinity, -Infinity]
      for (let i = 0; i < v.length; i++) {
        const d = i % 3
        min[d] = Math.min(v[i], min[d])
        max[d] = Math.max(v[i], max[d])
      }
      result.center = min.map((x, d) => (x + max[d]) / 2)
      result.span = Math.max(0.001, ...max.map((x, d) => x - min[d]))
    }
    $('save').disabled = false
    reset()
    worker.terminate()
  }
  worker.onerror = () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    notify('Could not sort this image. Try a smaller file.', 0)
  }
  worker.postMessage({
    pixels: image.pixels,
    model: model.value,
    method: is3d ? '3D' : method.value,
    count: +amount.value,
  })
}
function mode(space) {
  is3d = space
  $('flat').setAttribute('aria-pressed', !space)
  $('space').setAttribute('aria-pressed', space)
  $('methodField').hidden = space
  const grid = ['Sorted grid', 'FLAS', 'SOM'].includes(method.value)
  $('quantity').hidden = space || grid
  $('metric').hidden = space || !grid
  $('instructions').hidden = !space
  compute()
}
$('flat').onclick = () => mode(false)
$('space').onclick = () => mode(true)
method.onchange = () => mode(false)
model.onchange = compute
function updateCount() {
  $('count').value = amount.value
  amount.style.setProperty(
    '--fill',
    (100 * (amount.value - amount.min)) / (amount.max - amount.min) + '%',
  )
}
updateCount()
amount.oninput = () => {
  updateCount()
  clearTimeout(sliderTimer)
  sliderTimer = setTimeout(compute, 130)
}

async function load(src, name) {
  const id = ++sequence
  try {
    const img = new Image()
    img.src = src
    await img.decode()
    if (id !== sequence) return
    const ratio = Math.min(
      1,
      Math.sqrt(4194304 / (img.width * img.height)),
      8192 / Math.max(img.width, img.height),
    )
    const source = document.createElement('canvas')
    const w = (source.width = Math.max(1, Math.floor(img.width * ratio)))
    const h = (source.height = Math.max(1, Math.floor(img.height * ratio)))
    const context = source.getContext('2d', { alpha: false })
    context.drawImage(img, 0, 0, w, h)
    const pixels = context.getImageData(0, 0, w, h).data
    const colors = new Uint32Array(pixels.buffer)
    image = { pixels, colors, name, hasBlack: colors.includes(0xff000000) }
    const thumb = document.createElement('canvas')
    thumb.width = 180
    thumb.height = 130
    const fit = Math.max(180 / w, 130 / h)
    thumb.getContext('2d').drawImage(source, (180 - w * fit) / 2, (130 - h * fit) / 2, w * fit, h * fit)
    $('thumb').src = thumb.toDataURL()
    $('name').textContent = name
    $('stats').textContent =
      w.toLocaleString('en-US') +
      ' × ' +
      h.toLocaleString('en-US') +
      ' px' +
      (ratio < 1 ? ' · resized' : '')
    compute()
  } catch {
    notify('Could not read that image. Try a PNG, JPEG or WebP.')
  }
}
async function upload(file) {
  if (!file) return
  const url = URL.createObjectURL(file)
  try {
    await load(url, file.name)
  } finally {
    URL.revokeObjectURL(url)
  }
}
$('open').onclick = () => $('file').click()
$('file').onchange = (e) => {
  upload(e.target.files[0])
  e.target.value = ''
}
window.ondragover = (e) => {
  e.preventDefault()
  $('drop').hidden = false
}
window.ondragleave = (e) => {
  if (!e.relatedTarget) $('drop').hidden = true
}
window.ondrop = (e) => {
  e.preventDefault()
  $('drop').hidden = true
  upload(e.dataTransfer.files[0])
}
window.onpaste = (e) => upload(e.clipboardData.files[0])
function menu(show) {
  $('samples').hidden = !show
  $('source').setAttribute('aria-expanded', show)
}
$('source').onclick = () => menu($('samples').hidden)
document.addEventListener('click', (e) => {
  if (!e.target.closest('.source')) menu(false)
})
for (const name of samples) {
  const b = document.createElement('button'),
    img = new Image()
  img.src = 'assets/' + name + '.jpg'
  img.alt = ''
  b.append(img, name)
  b.onclick = () => {
    menu(false)
    load(img.src, name + '.jpg')
  }
  $('samples').append(b)
}
$('about').onclick = () => $('help').showModal()
$('dismiss').onclick = () => $('help').close()
$('help').onclick = (e) => {
  if (e.target === $('help')) {
    const r = e.target.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      e.target.close()
  }
}
$('less').onclick = () => magnify(0.8)
$('more').onclick = () => magnify(1.25)
$('reset').onclick = reset
$('full').onclick = () =>
  document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()
if (!document.fullscreenEnabled) $('full').hidden = true

function inspect(e) {
  if (!result || !hit || frame) return
  const ratio = canvas.width / canvas.clientWidth
  const X = Math.floor(e.offsetX * ratio),
    Y = Math.floor(e.offsetY * ratio)
  for (let r = 0; r <= 4 * ratio; r++)
    for (let y = Y - r; y <= Y + r; y++)
      for (let x = X - r; x <= X + r; x++) {
        if (x < 0 || x >= canvas.width) continue
        const id = hit[y * canvas.width + x] - 1
        if (id >= 0) {
          const rgb = image.pixels.subarray(id * 4, id * 4 + 3)
          const hex =
            '#' +
            Array.from(rgb, (v) => v.toString(16).padStart(2, '0'))
              .join('')
              .toUpperCase()
          const share = result.labels
            ? (100 * result.sizes[result.labels[id]]) / image.colors.length
            : null
          return { hex, share }
        }
      }
}
const pointers = new Map()
let moved = false,
  start
function separation() {
  const [a, b] = pointers.values()
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1
}
canvas.onpointerdown = (e) => {
  canvas.setPointerCapture(e.pointerId)
  pointers.set(e.pointerId, e)
  start = e
  moved = pointers.size > 1
  tip.hidden = true
}
canvas.onpointermove = (e) => {
  const prev = pointers.get(e.pointerId)
  if (prev) {
    const old = pointers.size === 2 ? separation() : 0
    pointers.set(e.pointerId, e)
    if (Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) > 3) moved = true
    if (!moved) return
    if (old) {
      const [a, b] = pointers.values()
      magnify(separation() / old, (a.offsetX + b.offsetX) / 2, (a.offsetY + b.offsetY) / 2)
    } else {
      const dx = e.clientX - prev.clientX,
        dy = e.clientY - prev.clientY
      if (is3d) {
        yaw -= dx * 0.009
        pitch = clamp(pitch + dy * 0.009, -Math.PI / 2, Math.PI / 2)
      } else {
        panX += dx
        panY += dy
      }
      schedule()
    }
    return
  }
  const { hex, share } = inspect(e) || {}
  tip.hidden = !hex
  if (hex) {
    tip.firstElementChild.style.background = hex
    tip.lastElementChild.textContent =
      hex + (share == null ? '' : ' · Cluster ' + (share < 0.1 ? '<0.1' : share.toFixed(1)) + '%')
    tip.style.left = Math.min(e.clientX + 14, innerWidth - tip.offsetWidth - 8) + 'px'
    tip.style.top = e.clientY - 42 + 'px'
  }
}
canvas.onpointerleave = () => (tip.hidden = true)
canvas.onpointercancel = (e) => pointers.delete(e.pointerId)
canvas.onpointerup = async (e) => {
  pointers.delete(e.pointerId)
  if (moved) return
  const hex = inspect(e)?.hex
  if (hex) {
    try {
      await navigator.clipboard.writeText(hex)
      notify(hex + ' copied', 1000)
    } catch {
      notify(hex)
    }
  }
}
canvas.onwheel = (e) => {
  e.preventDefault()
  magnify(Math.exp(-clamp(e.deltaY, -150, 150) * 0.002), e.offsetX, e.offsetY)
}
document.onkeydown = (e) => {
  if (e.key === 'Escape') menu(false)
  if (e.target !== canvas) return
  if (e.key === '+' || e.key === '=') magnify(1.25)
  if (e.key === '-') magnify(0.8)
  if (e.key === '0') reset()
  if (e.key.startsWith('Arrow')) {
    const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft')
    const dy = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp')
    if (is3d) {
      yaw -= dx * 0.1
      pitch += dy * 0.1
    } else {
      panX += dx * 24
      panY += dy * 24
    }
    schedule()
  }
}
$('save').onclick = () => {
  if (!result) return
  let output = canvas
  if (result.xy) {
    output = document.createElement('canvas')
    const { width, height, xy } = result
    output.width = width
    output.height = height
    const context = output.getContext('2d')
    const data = context.createImageData(width, height),
      pixels = new Uint32Array(data.data.buffer)
    for (let i = 0; i < image.colors.length; i++)
      pixels[xy[i * 2 + 1] * width + xy[i * 2]] = image.colors[i]
    context.putImageData(data, 0, 0)
  }
  const link = document.createElement('a')
  link.download =
    image.name.replace(/\.[^.]*$/, '') + '-' + model.value + '-' + (is3d ? '3D' : method.value) + '.png'
  output.toBlob((blob) => {
    if (!blob) return notify('Export failed. Try a smaller image.')
    link.href = URL.createObjectURL(blob)
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 10000)
  })
}
reset()
$('samples').firstElementChild.click()
