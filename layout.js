import { somEmbedding, localAssignments } from './advanced.js'
// The pixel index always refers to the decoded image. Only coordinates change.
const linear = Float64Array.from({ length: 256 }, (_, i) => {
  const x = i / 255
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
})
const labF = (x) => (x > 216 / 24389 ? Math.cbrt(x) : (841 / 108) * x + 4 / 29)

export function coordinates(data, model) {
  const v = new Float32Array((data.length / 4) * 3)
  for (let i = 0, j = 0; i < data.length; i += 4, j += 3) {
    const R = data[i],
      G = data[i + 1],
      B = data[i + 2]
    if (model === 'RGB') {
      v[j] = R / 255
      v[j + 1] = G / 255
      v[j + 2] = B / 255
    } else if (model === 'HSV') {
      const max = Math.max(R, G, B),
        d = max - Math.min(R, G, B)
      const h = !d
        ? 0
        : ((max === R ? (G - B) / d : max === G ? 2 + (B - R) / d : 4 + (R - G) / d) * Math.PI) / 3
      const s = max ? d / max : 0
      v[j] = s * Math.cos(h)
      v[j + 1] = max / 255
      v[j + 2] = s * Math.sin(h)
    } else {
      const r = linear[R],
        g = linear[G],
        b = linear[B]
      if (model === 'OKLab') {
        const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
        const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
        const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
        v[j] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
        v[j + 1] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
        v[j + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
      } else {
        const x = labF((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047)
        const y = labF(0.2126729 * r + 0.7151522 * g + 0.072175 * b)
        const z = labF((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883)
        v[j] = 5 * (x - y)
        v[j + 1] = 1.16 * y - 0.16
        v[j + 2] = 2 * (y - z)
      }
    }
  }
  return v
}

function randomGenerator() {
  let state = 821
  return () => (state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296
}

function distance(v, i, c) {
  return (v[i] - c[0]) ** 2 + (v[i + 1] - c[1]) ** 2 + (v[i + 2] - c[2]) ** 2
}

// Fit k-means++ on a bounded sample, then label every pixel.
function kmeans(v, k, random) {
  const n = v.length / 3,
    size = Math.min(n, 10000)
  const sample = Uint32Array.from(
    { length: size },
    (_, i) => 3 * Math.floor(((i + random()) * n) / size),
  )
  const best = new Float64Array(size).fill(Infinity),
    centers = []
  let index = sample[0]
  while (centers.length < k) {
    const c = v.slice(index, index + 3)
    centers.push(c)
    let sum = 0
    for (let i = 0; i < size; i++) sum += best[i] = Math.min(best[i], distance(v, sample[i], c))
    if (!sum) break
    let choice = random() * sum,
      i = 0
    while (i < size - 1 && choice >= best[i]) choice -= best[i++]
    index = sample[i]
  }
  function nearest(i) {
    let choice = 0,
      min = Infinity
    for (let j = 0; j < centers.length; j++) {
      const d = distance(v, i, centers[j])
      if (d < min) {
        choice = j
        min = d
      }
    }
    return choice
  }
  for (let t = 0; t < 12; t++) {
    const sums = centers.map(() => [0, 0, 0, 0])
    for (const i of sample) {
      const a = sums[nearest(i)]
      a[0] += v[i]
      a[1] += v[i + 1]
      a[2] += v[i + 2]
      a[3]++
    }
    sums.forEach((s, i) => {
      if (s[3]) for (let j = 0; j < 3; j++) centers[i][j] = s[j] / s[3]
    })
  }
  return Uint8Array.from({ length: n }, (_, i) => nearest(i * 3))
}

function widest(v, ids) {
  const low = [Infinity, Infinity, Infinity],
    high = [-Infinity, -Infinity, -Infinity]
  let axis = 0,
    range = 0
  for (const id of ids)
    for (let d = 0; d < 3; d++) {
      const x = v[id * 3 + d]
      if (x < low[d]) low[d] = x
      if (x > high[d]) high[d] = x
      if (high[d] - low[d] > range) {
        axis = d
        range = high[d] - low[d]
      }
    }
  return { axis, range }
}

// Three-way selection keeps large runs of identical shades linear.
function split(v, ids, d, k) {
  let start = 0,
    end = ids.length
  while (start < end) {
    const pivot = v[3 * ids[(start + end) >> 1] + d]
    let lo = start,
      hi = end,
      i = start
    while (i < hi) {
      const id = ids[i],
        value = v[id * 3 + d]
      if (value < pivot) {
        ids[i++] = ids[lo]
        ids[lo++] = id
      } else if (value > pivot) {
        ids[i] = ids[--hi]
        ids[hi] = id
      } else i++
    }
    if (k < lo) end = lo
    else if (k > hi) start = hi
    else break
  }
  return [ids.subarray(0, k), ids.subarray(k)]
}
function medianCut(v, k) {
  const ids = Uint32Array.from({ length: v.length / 3 }, (_, i) => i)
  const box = (ids) => ({ ids, ...widest(v, ids) })
  const boxes = [box(ids)]
  while (boxes.length < k) {
    boxes.sort((a, b) => a.ids.length * a.range - b.ids.length * b.range)
    if (!boxes.at(-1).range) break
    const { ids, axis } = boxes.pop()
    boxes.push(...split(v, ids, axis, ids.length >> 1).map(box))
  }
  const labels = new Uint8Array(ids.length)
  boxes.forEach(({ ids }, i) => {
    for (const id of ids) labels[id] = i
  })
  return labels
}

// Fix a smoothed target in each slot. Reassign occupants to reduce total
// squared error falls. Targets are never used as output colors.
function refineGrid(v, xy, w, h, method, lab, progress) {
  const n = v.length / 3,
    random = randomGenerator()
  const at = new Int32Array(w * h).fill(-1)
  for (let i = 0; i < n; i++) at[xy[i * 2] + w * xy[i * 2 + 1]] = i
  const targets = new Float32Array(at.length * 3)
  const sums = new Float64Array((w + 1) * (h + 1))
  const stride = w + 1
  // Empty slots never move. Count occupied cells once for masked box means.
  const mask = n === at.length ? null : new Uint32Array(sums.length)
  if (mask)
    for (let y = 0; y < h; y++) {
      let row = 0
      for (let x = 0; x < w; x++) {
        if (at[y * w + x] >= 0) row++
        mask[(y + 1) * stride + x + 1] = row + mask[y * stride + x + 1]
      }
    }
  const advanced = method !== 'Sorted grid'
  const assign = advanced && localAssignments(v, at, w, h, random)
  const decay = n > 500000 ? 0.32 : advanced ? 0.78 : 0.6
  const start =
    method === 'SOM' ? Math.min(5, Math.max(1, w >> 5)) : Math.max(1, w >> (method === 'FLAS' ? 2 : 4))
  const radii = []
  for (let r = start; r >= 1; r = Math.floor(r * decay)) radii.push(r)
  if (advanced && n <= 500000) radii.push(1, 1)
  for (const [index, r] of radii.entries()) {
    progress?.('Refining grid · ' + (index + 1) + ' / ' + radii.length)
    // Integral images make every box mean constant-time.
    for (let d = 0; d < 3; d++) {
      for (let y = 0; y < h; y++) {
        let row = 0
        for (let x = 0; x < w; x++) {
          const i = at[y * w + x]
          if (i >= 0) row += v[3 * i + d]
          sums[(y + 1) * stride + x + 1] = row + sums[y * stride + x + 1]
        }
      }
      for (let y = 0; y < h; y++) {
        const a = Math.max(0, y - r),
          b = Math.min(h, y + r + 1)
        for (let x = 0; x < w; x++) {
          const l = Math.max(0, x - r),
            u = Math.min(w, x + r + 1)
          const count = mask
            ? mask[b * stride + u] - mask[b * stride + l] - mask[a * stride + u] + mask[a * stride + l]
            : (u - l) * (b - a)
          targets[3 * (y * w + x) + d] =
            (sums[b * stride + u] - sums[b * stride + l] - sums[a * stride + u] + sums[a * stride + l]) /
            (count || 1)
        }
      }
    }
    if (assign) {
      assign(targets, r)
      if (n <= 500000) assign(targets, r)
      continue
    }
    for (let t = 0; t < Math.min(3 * n, 600000); t++) {
      const p = Math.floor(random() * at.length)
      const x = (p % w) + Math.floor((random() - 0.5) * (4 * r + 1) + 0.5)
      const y = Math.floor(p / w) + Math.floor((random() - 0.5) * (4 * r + 1) + 0.5)
      if (x < 0 || x >= w || y < 0 || y >= h) continue
      const q = y * w + x,
        i = at[p],
        j = at[q]
      if (i < 0 || j < 0 || i === j) continue
      let dot = 0
      for (let d = 0; d < 3; d++)
        dot += (v[3 * i + d] - v[3 * j + d]) * (targets[3 * p + d] - targets[3 * q + d])
      if (dot < 0) {
        at[p] = j
        at[q] = i
      }
    }
  }
  let sum = 0,
    pairs = 0
  function measure(i, j) {
    if (j < 0) return
    const p = i * 3,
      q = j * 3
    sum += Math.sqrt(
      (lab[p] - lab[q]) ** 2 + (lab[p + 1] - lab[q + 1]) ** 2 + (lab[p + 2] - lab[q + 2]) ** 2,
    )
    pairs++
  }
  for (let p = 0; p < at.length; p++) {
    if (at[p] < 0) continue
    if (p % w) measure(at[p], at[p - 1])
    if (p >= w) measure(at[p], at[p - w])
    xy[2 * at[p]] = p % w
    xy[2 * at[p] + 1] = Math.floor(p / w)
  }
  return pairs ? (100 * sum) / pairs : null
}

function grid(v, method, lab, progress) {
  const pos = method === 'SOM' ? somEmbedding(v, randomGenerator()) : null
  const n = v.length / 3,
    width = Math.min(n, Math.ceil(Math.sqrt(n * 1.5))),
    height = Math.ceil(n / width)
  const xy = new Uint32Array(2 * n)
  // Recursively match color partitions to equal-capacity rectangles.
  function fill(ids, x, y, w, h) {
    if (!ids.length) return
    if (ids.length === 1) {
      xy[ids[0] * 2] = x
      xy[ids[0] * 2 + 1] = y
      return
    }
    const vertical = w > h,
      cut = (vertical ? w : h) >> 1
    const size = vertical ? cut * h : w * cut
    const axis = pos ? (vertical ? 0 : 1) : widest(v, ids).axis
    const [a, b] = split(pos || v, ids, axis, Math.min(size, ids.length))
    if (vertical) {
      fill(a, x, y, cut, h)
      fill(b, x + cut, y, w - cut, h)
    } else {
      fill(a, x, y, w, cut)
      fill(b, x, y + cut, w, h - cut)
    }
  }
  fill(
    Uint32Array.from({ length: n }, (_, i) => i),
    0,
    0,
    width,
    height,
  )
  const neighborDelta = refineGrid(v, xy, width, height, method, lab, progress)
  return { xy, width, height, neighborDelta }
}

// Place cluster centers by relaxing pairwise color-distance stresses with
// a short-range repulsion proportional to the area needed by each group.
function arrange(groups) {
  let max = 0
  for (const a of groups) {
    a.dist = groups.map((b) => Math.sqrt(distance(a.mean, 0, b.mean)))
    max = Math.max(max, ...a.dist)
  }
  for (let t = 0; t < 200; t++) {
    for (const a of groups) {
      let fx = 0,
        fy = 0
      groups.forEach((b, j) => {
        if (a === b) return
        const dx = a.x - b.x,
          dy = a.y - b.y,
          d = Math.hypot(dx, dy) || 1e-6
        const gap = (a.radius + b.radius) * 1.12
        const target = (a.dist[j] / (max || 1)) ** 0.82 * 1.35
        const force = ((target - d) / (target + 0.14) / groups.length + Math.max(0, gap - d) * 1.4) / d
        fx += dx * force
        fy += dy * force
      })
      a.x += fx * 0.18
      a.y += fy * 0.18
    }
  }
}

export function layout(data, model, method, k, progress) {
  const v = coordinates(data, model)
  if (method === '3D') return { v }
  if (['Sorted grid', 'FLAS', 'SOM'].includes(method))
    return grid(v, method, model === 'OKLab' ? v : coordinates(data, 'OKLab'), progress)
  const random = randomGenerator(),
    n = data.length / 4
  const labels = method === 'K-means' ? kmeans(v, k, random) : medianCut(v, k)
  const groups = Array.from({ length: k }, () => ({ mean: [0, 0, 0], x: 0, y: 0, n: 0 }))
  for (let i = 0; i < n; i++) {
    const a = groups[labels[i]]
    for (let j = 0; j < 3; j++) a.mean[j] += v[3 * i + j]
    const r = data[4 * i] / 255,
      g = data[4 * i + 1] / 255,
      b = data[4 * i + 2] / 255
    a.x += r - b
    a.y += 0.45 * (r + b) - g
    a.n++
  }
  const used = groups.filter((a) => a.n)
  for (const a of used) {
    a.x = a.x / a.n + 0.02 * random()
    a.y = a.y / a.n + 0.02 * random()
    a.mean = a.mean.map((x) => x / a.n)
    a.radius = 0.51 * Math.sqrt(a.n / n) + 0.016
    a.angle = random() * Math.PI
  }
  arrange(used)
  const xs = new Float32Array(n),
    ys = new Float32Array(n)
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity
  for (let i = 0; i < n; i++) {
    const a = groups[labels[i]]
    // Seed an elliptical cloud with a sparse outer halo. Apply the same
    // continuous displacement field to nearby points to keep them together.
    const r = a.radius * Math.sqrt(-Math.log(1 - random() * 0.99995)) * 0.59
    const theta = random() * 2 * Math.PI
    const u = r * Math.cos(theta) * 1.28,
      w = r * Math.sin(theta) * 0.74
    const x = a.x + u * Math.cos(a.angle) - w * Math.sin(a.angle)
    const y = a.y + u * Math.sin(a.angle) + w * Math.cos(a.angle)
    const X = (xs[i] =
      x +
      0.044 * Math.sin(16 * y + 4 * x + 1.6 * Math.cos(8 * x + 7 * y)) +
      0.012 * Math.sin(46 * y - 21 * x + 1.8 * Math.sin(31 * x + 5 * y)) +
      0.006 * Math.sin(104 * y + 40 * x))
    const Y = (ys[i] =
      y -
      0.07 * x +
      0.055 * Math.sin(12 * x - 3 * y + 1.6 * Math.cos(9 * y - 5 * x)) +
      0.012 * Math.sin(40 * x + 17 * y + 1.7 * Math.cos(23 * y - 14 * x)) +
      0.007 * Math.sin(90 * x - 65 * y))
    left = Math.min(left, X)
    right = Math.max(right, X)
    top = Math.min(top, Y)
    bottom = Math.max(bottom, Y)
  }
  // One occupied cell per source pixel. Retry collisions in widening
  // neighborhoods, preserving the original color even for duplicates.
  const width = Math.min(5300, Math.max(80, Math.ceil(Math.sqrt(n) * 5))),
    height = Math.round(width * 0.58)
  const occupied = new Uint8Array(width * height),
    xy = new Uint32Array(2 * n)
  for (let i = 0; i < n; i++) {
    const x = right === left ? width / 2 : width * (0.02 + (0.96 * (xs[i] - left)) / (right - left))
    const y = bottom === top ? height / 2 : height * (0.02 + (0.96 * (ys[i] - top)) / (bottom - top))
    let X = Math.round(x),
      Y = Math.round(y),
      radius = 1
    while (occupied[Y * width + X]) {
      X = Math.min(width - 1, Math.max(0, Math.round(x + (random() - 0.5) * radius * 2)))
      Y = Math.min(height - 1, Math.max(0, Math.round(y + (random() - 0.5) * radius * 2)))
      radius = Math.min(width, radius * 1.16)
    }
    occupied[Y * width + X] = 1
    xy[2 * i] = X
    xy[2 * i + 1] = Y
  }
  return { xy, width, height, labels, sizes: groups.map((a) => a.n), clusters: used.length }
}
