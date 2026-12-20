/**
 * Responsive WebP sources for the home page pictures in `public/images/home-3d/`.
 * Each picture ships at two widths; the browser picks one from `sizes`.
 */
type HomeImage = 'hero-robot-v3' | 'courtyard' | 'aerial' | 'closing-smartbus' | 'student'

const WIDTHS: Record<HomeImage, readonly [small: number, large: number]> = {
  'hero-robot-v3': [800, 1600],
  courtyard: [600, 1200],
  aerial: [600, 860],
  'closing-smartbus': [800, 1600],
  student: [640, 1200],
}

/** Full-bleed pictures cover a box that is taller than 16:9 on portrait screens. */
export const FULL_BLEED_SIZES = '(max-aspect-ratio: 16/9) 178vh, 100vw'

export function homeImage(name: HomeImage) {
  const [small, large] = WIDTHS[name]
  const path = (width: number) => `/images/home-3d/${name}-${width}.webp`
  return {
    src: path(large),
    srcSet: `${path(small)} ${small}w, ${path(large)} ${large}w`,
    width: large,
    height: name === 'aerial' ? 573 : name === 'courtyard' ? 774 : Math.round((large * 9) / 16),
  }
}
