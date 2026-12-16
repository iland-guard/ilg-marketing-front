import { BACKEND_URL } from '../constants/backend'

export type PublicPackage = {
  id: string
  name: string
  description?: string
  maxCameras: number
  priceCents: number
  currency: string
  billingCycle: 'MONTHLY' | 'YEARLY'
  /** The package the shop marks as recommended (set per package by the staff; absent on an older server). */
  isHighlighted?: boolean
}

/** The packages on sale, and the currency each billing country pays in, as the server has them. */
export type PackageList = {
  packages: PublicPackage[]
  countryCurrencies: Record<string, string>
}

export async function fetchPublicPackages(
  signal?: AbortSignal,
): Promise<PackageList> {
  const res = await fetch(`${BACKEND_URL}/billing/public/packages`, { signal })
  if (!res.ok) throw new Error(`Packages request failed: ${res.status}`)
  return (await res.json()) as PackageList
}
