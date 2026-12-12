import '@testing-library/jest-dom'

// JSDOM doesn't implement scrollIntoView
// (node-environment tests have no window)
if (typeof window !== 'undefined') {
  window.HTMLElement.prototype.scrollIntoView = () => {}
}

// JSDOM has no canvas: 3D avatars stay off, so unit tests never load the three.js chunk.
if (typeof window !== 'undefined') {
  Object.defineProperty(window.HTMLCanvasElement.prototype, 'getContext', { value: () => null, configurable: true })
}
