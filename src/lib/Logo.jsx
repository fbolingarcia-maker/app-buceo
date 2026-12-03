// Logotipo de DivingSlot. Colores en styles.css (.lg-i tinta, .lg-a terracota, .lg-s franja de la bandera), con modo oscuro.
import { LOGO } from './logoPaths'

export default function Logo({ height = 24, className = '' }) {
  return (
    <svg className={'logo ' + className} viewBox={`0 ${LOGO.y0} ${LOGO.w} ${LOGO.h}`} height={height} width={Math.round(height * LOGO.w / LOGO.h)} role="img" aria-label="DivingSlot">
      <path className="lg-i" d={LOGO.ink} />
      <path className="lg-a" d={LOGO.acc} />
      <circle className="lg-a" cx={LOGO.cx} cy={LOGO.cy} r={LOGO.r} />
      <path className="lg-s" d={LOGO.stripe} />
    </svg>
  )
}
