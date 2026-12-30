import { test } from 'node:test'
import assert from 'node:assert/strict'
import { coordinates, layout } from './layout.js'

const models = ['RGB', 'OKLab', 'CIELAB', 'HSV']
const methods = ['K-means', 'Median cut', 'Sorted grid']
const sample = Uint8ClampedArray.from({ length: 997 * 4 }, (_, i) =>
  i % 4 === 3 ? 255 : (i * 17 + (i % 37)) % 256,
)

test('reference colors and lightness ordering', () => {
  const colors = new Uint8ClampedArray([255, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 255])
  const red = {
    RGB: [1, 0, 0],
    OKLab: [0.22486, 0.62796, 0.12585],
    CIELAB: [0.80092, 0.53241, 0.67203],
    HSV: [1, 1, 0],
  }
  for (const model of models) {
    const v = coordinates(colors, model)
    red[model].forEach((value, i) => assert.ok(Math.abs(value - v[i]) < 0.0001))
    assert.ok(Math.abs(1 - v[4]) < 0.0001)
    assert.ok(Math.abs(v[7]) < 0.0001)
  }
})
test('HSV wraps red hues across zero', () => {
  const v = coordinates([255, 1, 0, 255, 255, 0, 1, 255], 'HSV')
  assert.ok(Math.abs(v[2] - v[5]) < 0.01)
})
for (const method of methods)
  test(method + ' maps every pixel to a unique in-bounds slot', () => {
    for (const model of models)
      for (const colors of [sample, new Uint8Array(4), new Uint8Array(4 * 769)]) {
        const { xy, width, height, sizes } = layout(colors, model, method, 24)
        assert.equal(xy.length, colors.length / 2)
        const cells = new Set()
        for (let i = 0; i < xy.length; i += 2) {
          assert.ok(xy[i] < width && xy[i + 1] < height)
          cells.add(xy[i] + xy[i + 1] * width)
        }
        assert.equal(cells.size, colors.length / 4)
        if (sizes)
          assert.equal(
            sizes.reduce((a, b) => a + b),
            colors.length / 4,
          )
      }
  })
test('two separated shades produce two k-means groups, including repeats', () => {
  const colors = [255, 0, 0, 255, 0, 0, 255, 255, 255, 0, 0, 255]
  const { labels, clusters } = layout(colors, 'OKLab', 'K-means', 32)
  assert.equal(clusters, 2)
  assert.equal(labels[0], labels[2])
  assert.notEqual(labels[0], labels[1])
})
test('sorted grid reduces mean adjacent OKLab distance versus input order', () => {
  const { xy, width, height } = layout(sample, 'OKLab', 'Sorted grid')
  const v = coordinates(sample, 'OKLab')
  function mean(sorted) {
    const cells = Array(width * height).fill(-1)
    for (let i = 0; i < sample.length / 4; i++)
      cells[sorted ? xy[i * 2] + width * xy[i * 2 + 1] : i] = 3 * i
    let sum = 0,
      count = 0
    cells.forEach((a, i) => {
      for (const b of [i % width ? cells[i - 1] : -1, cells[i + width]])
        if (a >= 0 && b >= 0) {
          sum += Math.hypot(v[a] - v[b], v[a + 1] - v[b + 1], v[a + 2] - v[b + 2])
          count++
        }
    })
    return sum / count
  }
  assert.ok(mean(true) < mean(false) * 0.5)
})
