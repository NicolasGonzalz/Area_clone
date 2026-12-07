const props = {
  'aria-hidden': true,
  viewBox: '0 0 16 16',
  width: 16,
  height: 16,
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
}

export function ChevronLeft() {
  return <svg {...props}><path d="M10 3 5 8l5 5" /></svg>
}

export function ChevronRight() {
  return <svg {...props}><path d="m6 3 5 5-5 5" /></svg>
}

export function Cross() {
  return <svg {...props}><path d="M4 4l8 8M12 4l-8 8" /></svg>
}

export function Plus() {
  return <svg {...props}><path d="M8 3v10M3 8h10" /></svg>
}
