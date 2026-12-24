import { memo, useId } from 'react'

// Projection along the grain (x), across it (y) and vertically (z).
type Point = [number, number, number]
const project = ([x, y, z]: Point) => [0.9 * (x + y), 0.45 * (x - y) - z] as const
const points = (pts: Point[]) => pts.map((p) => project(p).join(',')).join(' ')
const shape = (pts: Point[]) => 'M' + points(pts) + 'Z'
const right = (x: number, y: number, Y: number, z: number, Z: number): Point[] => [
  [x, y, z],
  [x, Y, z],
  [x, Y, Z],
  [x, y, Z],
]
const left = (y: number, x: number, X: number, z: number, Z: number): Point[] => [
  [x, y, z],
  [X, y, z],
  [X, y, Z],
  [x, y, Z],
]
const upper = (z: number, x: number, X: number, y: number, Y: number): Point[] => [
  [x, y, z],
  [X, y, z],
  [X, Y, z],
  [x, Y, z],
]
type Direction = 'end' | 'up' | 'long'
function Grain({ direction }: { direction: Direction }) {
  // Use repeatable bands so that the grain remains still while logging in.
  const marks = Array.from({ length: direction === 'end' ? 60 : 144 }, (_, i) => {
    const weight = (Math.sin(i * 443.81) + 1) / 2
    const pos = ((Math.sin(i * 379.2) * 8037.3) % 1) * 0.5 + 0.5
    const amt = weight * 9 - 4
    return direction === 'end' ? (
      <ellipse
        key={i}
        cx="86"
        cy="62"
        rx={i * 6.4 + 1}
        ry={i * 4.3 + 1}
        transform="rotate(-21 86 62)"
        strokeWidth={0.6 + weight * 2.4}
        opacity={0.02 + weight * 0.065}
        stroke={i % 4 ? '#391300' : '#ffe7bf'}
      />
    ) : (
      <path
        key={i}
        strokeWidth={0.22 + weight * 1.15}
        opacity={0.02 + weight * 0.07}
        stroke={i % 3 ? '#251602' : '#fff7da'}
        d={
          direction === 'up'
            ? 'M' + pos * 300 + ' -3 q' + amt + ' 60 0 116 t1 99'
            : 'M-6 ' + pos * 200 + ' q80 ' + amt + ' 150 0 t165 ' + amt * 0.5
        }
      />
    )
  })
  return (
    <g id={'grain-' + direction} fill="none">
      {marks}
    </g>
  )
}
function Face({
  corners,
  colors,
  direction = 'long',
  hole,
}: {
  corners: Point[]
  colors: string[]
  direction?: Direction
  hole?: Point[]
}) {
  const id = useId()
  const path = shape(corners) + (hole ? shape(hole) : '')
  const [x, y] = project(corners[0]!),
    [b, c] = project(corners[1]!),
    [d, e] = project(corners[3]!)
  const matrix = [(b - x) / 300, (c - y) / 300, (d - x) / 200, (e - y) / 200, x, y].join(' ')
  return (
    <>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2=".85">
          {colors.map((color, i) => (
            <stop key={i} offset={i / (colors.length - 1)} stopColor={color} />
          ))}
        </linearGradient>
        <clipPath id={id + '-cut'}>
          <path d={path} clipRule="evenodd" />
        </clipPath>
      </defs>
      <path
        d={path}
        fill={'url(#' + id + ')'}
        fillRule="evenodd"
        stroke={colors[1]}
        strokeLinejoin="round"
        strokeWidth="1.1"
      />
      <g clipPath={'url(#' + id + '-cut)'}>
        <use href={'#grain-' + direction} transform={'matrix(' + matrix + ')'} />
      </g>
      <path d={path} fill="none" stroke="#fffae9" strokeOpacity=".3" strokeLinejoin="round" strokeWidth="1.3" />
    </>
  )
}
function Guides({ lines, dim, marks }: { lines: Point[][]; dim: Point[][]; marks: number[][] }) {
  return (
    <g className="guides" fill="none" stroke="currentColor" strokeWidth=".87" opacity=".45">
      {lines.map((line, i) => (
        <polyline key={i} points={points(line)} />
      ))}
      {dim.map((line, i) => (
        <polyline key={i} strokeDasharray="5 6" points={points(line)} />
      ))}
      {marks.map(([x, y], i) => (
        <path key={i} transform={'translate(' + x + ' ' + y + ')'} d="M-5 0h10M0 -5v10" />
      ))}
    </g>
  )
}
function Mortise() {
  const a = 83,
    b = 88,
    h = 151,
    u = 44,
    v = 46
  const hole = right(a, -u, u, -v, v)
  return (
    <svg viewBox="-300 -300 600 600" className="mortise">
      <defs>
        <Grain direction="end" />
        <Grain direction="up" />
        <Grain direction="long" />
        <clipPath id="aperture">
          <path d={shape(hole)} />
        </clipPath>
      </defs>
      <ellipse className="part-shadow" cx="-5" cy="203" rx="120" ry="28" />
      <Guides
        lines={[
          [
            [-265, -b, h],
            [185, -b, h],
          ],
          [
            [-285, b, h],
            [157, b, h],
          ],
          [
            [-a, -315, h],
            [-a, 152, h],
          ],
          [
            [a, -235, h],
            [a, 150, h],
          ],
          [
            [-a, -b, -240],
            [-a, -b, 226],
          ],
          [
            [a, b, -200],
            [a, b, 222],
          ],
          [
            [-a - 29, -b, h],
            [-a - 29, -b, -h],
          ],
          [
            [-a - 48, -b, h],
            [-a, -b, h],
          ],
          [
            [-a - 48, -b, -h],
            [-a, -b, -h],
          ],
        ]}
        dim={[
          [
            [-240, 0, 0],
            [261, 0, 0],
          ],
          [
            [0, 0, 300],
            [0, 0, -300],
          ],
          [
            [-220, -b, -h],
            [190, -b, -h],
          ],
          [
            [-220, b, -h],
            [187, b, -h],
          ],
          [
            [-a, -220, -h],
            [-a, 150, -h],
          ],
          [
            [a, -240, -h],
            [a, 160, -h],
          ],
          upper(-195, -a, a, -b, b),
        ]}
        marks={[
          [-210, -201],
          [202, -65],
          [78, 219],
          [-219, 112],
          [-5, -267],
        ]}
      />
      <Face corners={left(-b, -a, a, -h, h)} colors={['#228770', '#006253', '#00463f']} direction="up" />
      <g clipPath="url(#aperture)">
        <path d={shape(hole)} fill="#022822" />
        <Face corners={upper(-v, -a, a, -u, u)} colors={['#00251f', '#0c594f', '#418b79']} />
        <Face corners={left(u, -a, a, -v, v)} colors={['#082920', '#043129', '#105e4f']} direction="up" />
      </g>
      <Face
        corners={right(a, -b, b, -h, h)}
        colors={['#1c7764', '#34997e', '#207965']}
        direction="up"
        hole={hole}
      />
      <Face corners={upper(h, -a, a, -b, b)} colors={['#add8bb', '#82c9ad', '#56a98f']} direction="end" />
      <g className="guides" fill="currentColor">
        {hole.map(([x, y, z], i) => (
          <polyline
            key={i}
            points={points([
              [x, y, z],
              [162, y, z],
            ])}
            fill="none"
            stroke="currentColor"
            strokeDasharray="3 5"
            opacity=".45"
          />
        ))}
        <path d="M104 75l74 -78h62" stroke="#4b8274" fill="none" />
        <circle cx="104" cy="75" r="3" fill="#fff" />
        <text x="190" y="-16">
          卯眼
        </text>
      </g>
    </svg>
  )
}
function pinOutline(length: number) {
  const start = -110 - length
  return shape([
    [start, -44, -46],
    [-110, -44, -46],
    [-110, -44, 46],
    [-110, 44, 46],
    [start, 44, 46],
    [start, -44, 46],
  ])
}
function Tenon() {
  const l = -110,
    r = 105,
    f = -244,
    t = 80
  return (
    <svg viewBox="-300 -300 600 600" className="tenon">
      <ellipse className="part-shadow" cx="50" cy="150" rx="173" ry="24" transform="rotate(17)" />
      <Guides
        lines={[
          [
            [-180, -t, t],
            [215, -t, t],
          ],
          [
            [-210, t, t],
            [190, t, t],
          ],
          [
            [r, -t - 114, t],
            [r, t + 99, t],
          ],
          [
            [l, -t - 94, t],
            [l, t + 150, t],
          ],
          [
            [r, t, -t - 130],
            [r, t, t + 91],
          ],
          [
            [l, -t, -t - 60],
            [l, -t, t + 116],
          ],
        ]}
        dim={[
          [
            [-287, 0, 0],
            [315, 0, 0],
          ],
          [
            [-190, -t, -t],
            [177, -t, -t],
          ],
          [
            [-182, t, -t],
            [176, t, -t],
          ],
          [
            [r, -240, -t],
            [r, 140, -t],
          ],
          [
            [l, -165, -t],
            [l, 195, -t],
          ],
          [
            [0, 0, 302],
            [0, 0, -281],
          ],
          upper(-166, l, r, -t, t),
        ]}
        marks={[
          [-166, -225],
          [55, -234],
          [178, 142],
          [-116, 249],
          [0, -204],
        ]}
      />
      <clipPath id="insert">
        <path className="visible-pin" d={pinOutline(135)} />
      </clipPath>
      <g clipPath="url(#insert)">
        <Face corners={left(-44, f, l, -46, 46)} colors={['#e6a35f', '#c57b3a', '#a85d25']} />
        <Face corners={upper(46, f, l, -44, 44)} colors={['#ffdaa4', '#ebb171', '#dc944e']} />
      </g>
      <Face corners={left(-t, l, r, -t, t)} colors={['#e7ac68', '#cb7f39', '#aa5720']} />
      <Face corners={right(r, -t, t, -t, t)} colors={['#c48243', '#a95b29', '#783d20']} direction="end" />
      <Face corners={upper(t, l, r, -t, t)} colors={['#ffdeaa', '#f4be7a', '#e7a85d']} />
      <g className="guides" fill="currentColor">
        <path d="M-187 -104l-28 -74h-57" stroke="#986a36" fill="none" />
        <circle cx="-187" cy="-104" r="3" fill="white" />
        <text x="-266" y="-189">
          榫头
        </text>
      </g>
    </svg>
  )
}

export const Joinery = memo(function Joinery() {
  return (
    <div className="login-drawing" aria-hidden="true">
      <Mortise />
      <Tenon />
    </div>
  )
})

// Move along the projected joint axis only after alignment. Hide the inserted length inside the mortise.
export function assemble() {
  const root = document.querySelector<HTMLElement>('.login-page')
  if (!root || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const left = root.querySelector<SVGSVGElement>('.mortise'),
    right = root.querySelector<SVGSVGElement>('.tenon')
  const pin = right?.querySelector('.visible-pin')
  if (!left || !right || !pin) return
  root.classList.add('joined')
  const start = performance.now()
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, 780)
    function frame(now: number) {
      const t = Math.min(1, Math.max(0, (now - start) / 590))
      const progress = t * t * (3 - 2 * t)
      const stop = Math.min(1, progress / 0.69),
        slide = Math.max(0, (progress - 0.69) / 0.31)
      const seat = -94 + slide * 8
      const rail = seat + 0.9 * (193 + 134 * (1 - slide))
      const width = left!.getBoundingClientRect().width
      for (const [node, x] of [
        [left!, seat],
        [right!, rail],
      ] as const) {
        const dx = (x * width * stop) / 600
        node.style.transform =
          'translate(-50%,-50%) translate(calc(var(--x)*' +
          (1 - stop) +
          ' + ' +
          dx +
          'px),calc(var(--y)*' +
          (1 - stop) +
          ' + ' +
          dx / 2 +
          'px))'
      }
      pin!.setAttribute('d', pinOutline(134 * (1 - slide)))
      if (t < 1 && root?.isConnected) requestAnimationFrame(frame)
      else {
        clearTimeout(timer)
        setTimeout(resolve, 96)
      }
    }
    requestAnimationFrame(frame)
  })
}
