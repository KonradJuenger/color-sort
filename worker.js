import { layout } from './layout.js'
onmessage = ({ data: { pixels, model, method, count } }) => {
  const result = layout(pixels, model, method, count, (progress) => postMessage({ progress }))
  postMessage(result, [(result.v || result.xy).buffer])
}
