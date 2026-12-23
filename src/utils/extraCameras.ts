import type { PublicPackage } from '../api/packages'

/** Whether the package takes cameras above its quota (it has a price for each). */
export const allowsExtraCameras = (pkg: PublicPackage): boolean => (pkg.extraCameraPriceCents ?? 0) > 0

/**
 * The quota and the price a package has with `extra` cameras added, for display only: the server prices every
 * payment from the package itself, and a preview or a checkout answer always has the last word.
 */
export const termsWithExtra = (pkg: PublicPackage, extra: number) => {
  const n = allowsExtraCameras(pkg) ? Math.max(extra, 0) : 0
  return {
    extraCameras: n,
    maxCameras: pkg.maxCameras + n,
    priceCents: pkg.priceCents + n * (pkg.extraCameraPriceCents ?? 0),
  }
}
