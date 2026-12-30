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
  /** Price of each camera above `maxCameras`, per billing cycle; absent or null = the package takes no extra cameras. */
  extraCameraPriceCents?: number | null
  /** Most extra cameras one subscription may add; absent or null = no ceiling. */
  maxExtraCameras?: number | null
}

/** The packages on sale, and the currency each billing country pays in, as the server has them. */
export type PackageList = {
  packages: PublicPackage[]
  countryCurrencies: Record<string, string>
  /** Set while every country pays in this one currency: the list needs no billing country. */
  singleMarketCurrency?: string | null
  /** Automatic charging is on: a payment needs the ticked consent to the recurring charge. */
  recurringConsentRequired?: boolean
  /** The version of the legal documents the consent box refers to; sent back with the consent. */
  legalDocumentsVersion?: string
}

/** The price list of the market of `country`; the international default while the country is not chosen. */
export async function fetchPublicPackages(
  country?: string,
  signal?: AbortSignal,
): Promise<PackageList> {
  const query = country ? `?country=${encodeURIComponent(country)}` : ''
  const res = await fetch(`${BACKEND_URL}/billing/public/packages${query}`, { signal })
  if (!res.ok) throw new Error(`Packages request failed: ${res.status}`)
  return (await res.json()) as PackageList
}
