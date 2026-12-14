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

export function Plus() {
  return <svg {...props}><path d="M8 3v10M3 8h10" /></svg>
}
