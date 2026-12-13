/**
 * The robot seen from above, in a 36 x 36 box centred on its position: a rounded body with its two drive wheels and the
 * lidar on top, the nose pointing where it faces, on a soft halo so it reads over a scan's speckles. `rotate` is in
 * SVG degrees (clockwise, 0 faces right). The scan page and the POI map both draw the robot with it.
 */
export function RobotGlyph({ rotate }: { rotate: number }) {
  return (
    <>
      <circle r="16" fill="#2d719e" fillOpacity="0.16" stroke="#2d719e" strokeOpacity="0.35" strokeWidth="1" />
      <g transform={`rotate(${rotate})`}>
        <rect x="-6.5" y="-11.5" width="10" height="4" rx="1.6" fill="#0f2a40" stroke="#fff" strokeWidth="1.2" />
        <rect x="-6.5" y="7.5" width="10" height="4" rx="1.6" fill="#0f2a40" stroke="#fff" strokeWidth="1.2" />
        <path d="M8 -4.5 L15 0 L8 4.5 Z" fill="#1f5379" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" />
        <rect x="-10" y="-8.5" width="19" height="17" rx="5.5" fill="#2d719e" stroke="#fff" strokeWidth="2" />
        <rect x="5" y="-5" width="2" height="10" rx="1" fill="#fff" fillOpacity="0.85" />
        <circle cx="-1.5" r="3.4" fill="#fff" />
        <circle cx="-1.5" r="1.5" fill="#1f5379" />
      </g>
    </>
  )
}
