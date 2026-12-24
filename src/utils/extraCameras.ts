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

/**
 * What a lapsed subscription is paid with: the package its renewal is due at (a scheduled change counts) and the extra
 * cameras it is due at, as the server reports them. Anything else chosen is shown as it is.
 */
export const dueRenewalTerms = (
  chosen: PublicPackage,
  lapsed: { package: { id: string }; nextRenewal?: { package: PublicPackage; extraCameras: number } } | null | undefined,
): { shown: PublicPackage; extraCameras: number | null } =>
  lapsed && lapsed.package.id === chosen.id && lapsed.nextRenewal
    ? { shown: { ...chosen, ...lapsed.nextRenewal.package, id: chosen.id }, extraCameras: lapsed.nextRenewal.extraCameras }
    : { shown: chosen, extraCameras: null }
