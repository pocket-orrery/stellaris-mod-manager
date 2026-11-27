import logoUrl from '../assets/logo.svg'
import logoSmallUrl from '../assets/logo-small.svg'

/** The app logo (same artwork as the .exe icon, see scripts/build-icons.mjs). Small sizes use the simplified variant. */
export function BrandMark({ size = 32 }: { size?: number }) {
  return <img className="brand-mark" src={size <= 40 ? logoSmallUrl : logoUrl} width={size} height={size} alt="" draggable={false} />
}
