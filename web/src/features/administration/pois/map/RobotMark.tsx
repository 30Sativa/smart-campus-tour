import { Bot } from 'lucide-react'
import { ROBOT_LENGTH, ROBOT_WIDTH } from './robot-footprint'

const ROBOT = '#dc2626'

/**
 * The robot seen from above at its real footprint (never smaller than a mark that can be found), turned to the
 * heading it reports, with wheels and a nose; the robot icon on it stays upright so it reads as the robot.
 * An old pose is drawn faded. Drawn inside a map's SVG, in image units.
 */
export function RobotMark({ at, heading, length, unit, fresh }: { at: { u: number; v: number }; heading: number; length: number; unit: number; fresh: boolean }) {
  const width = length * ROBOT_WIDTH / ROBOT_LENGTH
  const wheel = { length: length * 0.32, width: width * 0.16 }
  const icon = width * 0.78
  // The white edge thins with a small robot, so it does not swallow the red body.
  const edge = Math.min(2 * unit, width * 0.12)
  return <g data-testid="robot-mark" transform={`translate(${at.u} ${at.v})`} opacity={fresh ? 1 : 0.45}>
    <g transform={`rotate(${heading * 180 / Math.PI})`}>
      {[-1, 1].flatMap(side => [-1, 1].map(end =>
        <rect key={`${side}${end}`} x={end * length * 0.24 - wheel.length / 2} y={side * (width / 2 + wheel.width * 0.1) - wheel.width / 2} width={wheel.length} height={wheel.width} rx={wheel.width / 2} fill="#1e293b" />))}
      <rect x={-length / 2} y={-width / 2} width={length} height={width} rx={width * 0.28} fill={ROBOT} stroke="#fff" strokeWidth={edge} />
      <path d={`M ${length / 2 + width * 0.05} ${-width * 0.2} L ${length / 2 + width * 0.38} 0 L ${length / 2 + width * 0.05} ${width * 0.2} Z`} fill={ROBOT} stroke="#fff" strokeWidth={edge * 0.75} strokeLinejoin="round" />
    </g>
    <Bot x={-icon / 2} y={-icon / 2} width={icon} height={icon} color="#fff" strokeWidth={2.4} aria-hidden="true" />
  </g>
}
