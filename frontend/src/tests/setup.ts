import '@testing-library/jest-dom'

// JSDOM doesn't implement scrollIntoView
// (node-environment tests have no window)
if (typeof window !== 'undefined') {
  window.HTMLElement.prototype.scrollIntoView = () => {}
}
