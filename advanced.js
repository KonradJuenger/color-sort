// Kohonen batch SOM. Accumulate statistics at winners, then update each
// prototype from the Gaussian-weighted population around it on the lattice.
export function somEmbedding(v, random) {
  const width = 12,
    height = 8,
    nodes = width * height,
    n = v.length / 3
  const weights = new Float64Array(3 * nodes)
  const sums = new Float64Array(weights.length),
    counts = new Uint32Array(nodes)
  for (let i = 0; i < nodes; i++) {
    const p = 3 * Math.floor(random() * n)
    for (let d = 0; d < 3; d++) weights[3 * i + d] = v[p + d]
  }
  function winner(p) {
    let best = Infinity,
      id = 0
    for (let j = 0; j < weights.length; j += 3) {
      const cost =
        (v[p] - weights[j]) ** 2 + (v[p + 1] - weights[j + 1]) ** 2 + (v[p + 2] - weights[j + 2]) ** 2
      if (cost < best) {
        best = cost
        id = j / 3
      }
    }
    return id
  }
  const sample = Math.min(n, 8192)
  for (let t = 0; t < 20; t++) {
    const sigma = 4 * (0.45 / 4) ** (t / 19)
    sums.fill(0)
    counts.fill(0)
    for (let i = 0; i < sample; i++) {
      const p = 3 * Math.floor(((i + random()) * n) / sample)
      const id = winner(p)
      counts[id]++
      for (let d = 0; d < 3; d++) sums[3 * id + d] += v[p + d]
    }
    for (let a = 0; a < nodes; a++) {
      let total = 0,
        x = 0,
        y = 0,
        z = 0
      for (let b = 0; b < nodes; b++) {
        if (!counts[b]) continue
        const dx = (a % width) - (b % width),
          dy = Math.floor(a / width) - Math.floor(b / width)
        const f = Math.exp(-(dx * dx + dy * dy) / (2 * sigma * sigma))
        total += f * counts[b]
        x += f * sums[3 * b]
        y += f * sums[3 * b + 1]
        z += f * sums[3 * b + 2]
      }
      weights[3 * a] = x / total
      weights[3 * a + 1] = y / total
      weights[3 * a + 2] = z / total
    }
  }
  // Estimate subcell offsets along the two local lattice tangents. Keep
  // the coordinates within the winning cell. Capacity balancing comes next.
  function offset(p, id, left, right) {
    let dot = 0,
      norm = 0
    for (let d = 0; d < 3; d++) {
      const delta =
        (weights[3 * right + d] - weights[3 * left + d]) / (left === id || right === id ? 1 : 2)
      dot += delta * (v[p + d] - weights[3 * id + d])
      norm += delta * delta
    }
    return Math.max(-0.499, Math.min(0.499, dot / (norm + 1e-14)))
  }
  const pos = new Float32Array(v.length)
  for (let p = 0; p < v.length; p += 3) {
    const id = winner(p),
      x = id % width,
      y = Math.floor(id / width)
    pos[p] = x + offset(p, id, x ? id - 1 : id, x < width - 1 ? id + 1 : id)
    pos[p + 1] = y + offset(p, id, y ? id - width : id, y < height - 1 ? id + width : id)
  }
  return pos
}

// A reusable shortest augmenting path (Hungarian) solver for tiny square
// assignment problems. Result maps each target column to a source row.
export function assignmentSolver(size) {
  const u = new Float64Array(size + 1),
    v = new Float64Array(size + 1)
  const best = new Float64Array(size + 1),
    used = new Uint8Array(size + 1)
  const via = new Int32Array(size + 1),
    match = new Int32Array(size + 1)
  const result = new Int32Array(size)
  return function solve(cost, n = size) {
    u.fill(0)
    v.fill(0)
    match.fill(0)
    for (let i = 1; i <= n; i++) {
      match[0] = i
      used.fill(0)
      best.fill(Infinity)
      let j = 0
      do {
        used[j] = 1
        const row = match[j]
        let delta = Infinity,
          next = 0
        for (let k = 1; k <= n; k++) {
          if (used[k]) continue
          const c = cost[(row - 1) * n + k - 1] - u[row] - v[k]
          if (c < best[k]) {
            best[k] = c
            via[k] = j
          }
          if (best[k] < delta) {
            delta = best[k]
            next = k
          }
        }
        for (let k = 0; k <= n; k++) {
          if (used[k]) {
            u[match[k]] += delta
            v[k] -= delta
          } else best[k] -= delta
        }
        j = next
      } while (match[j] !== 0)
      while (j !== 0) {
        match[j] = match[via[j]]
        j = via[j]
      }
    }
    for (let j = 0; j < n; j++) result[j] = match[j + 1] - 1
    return result
  }
}

// FLAS variant. Randomly shift a tiling at each sweep, then shuffle the
// occupied slots in each patch. Every pixel participates once per sweep.
export function localAssignments(colors, at, w, h, random) {
  const size = 8,
    solve = assignmentSolver(size)
  const costs = new Float64Array(size * size),
    ids = new Int32Array(size)
  const slots = new Int32Array(at.length)
  return (targets, radius) => {
    const side = 2 * radius + 1
    const x0 = -Math.floor(random() * side),
      y0 = -Math.floor(random() * side)
    for (let top = y0; top < h; top += side)
      for (let left = x0; left < w; left += side) {
        let count = 0
        for (let y = Math.max(0, top); y < Math.min(top + side, h); y++)
          for (let x = Math.max(0, left); x < Math.min(left + side, w); x++)
            if (at[y * w + x] >= 0) slots[count++] = y * w + x
        for (let i = count - 1; i > 0; i--) {
          const j = Math.floor(random() * (i + 1)),
            temp = slots[i]
          slots[i] = slots[j]
          slots[j] = temp
        }
        for (let start = 0; start < count - 1; start += size) {
          const n = Math.min(size, count - start)
          for (let i = 0; i < n; i++) {
            ids[i] = at[slots[start + i]]
            const p = 3 * ids[i]
            for (let j = 0; j < n; j++) {
              const q = 3 * slots[start + j]
              costs[i * n + j] =
                (colors[p] - targets[q]) ** 2 +
                (colors[p + 1] - targets[q + 1]) ** 2 +
                (colors[p + 2] - targets[q + 2]) ** 2
            }
          }
          const order = solve(costs, n)
          for (let j = 0; j < n; j++) at[slots[start + j]] = ids[order[j]]
        }
      }
  }
}
