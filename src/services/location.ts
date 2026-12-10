import { cityNames, regionCodes, regionNameOverrides, provinceNames } from './locationData.js'

export { regionCodes } from './locationData.js'

export const provinces = Object.entries(provinceNames).map(([code, name]) => ({
  code,
  name,
  cities: Object.entries(cityNames)
    .filter(([city]) => city.startsWith(code.slice(0, 2)))
    .map(([code, name]) => ({ code, name })),
}))

export type UserLocation = {
  region: string
  province?: string
  city?: string
  district?: string
}

const regions = new Set(regionCodes)
const regionNames = {
  'zh-CN': new Intl.DisplayNames(['zh-CN'], { type: 'region' }),
  'en-US': new Intl.DisplayNames(['en-US'], { type: 'region' }),
}

export const getRegionName = (code: string, locale: 'zh-CN' | 'en-US'): string =>
  regions.has(code)
    ? (regionNameOverrides[locale][code] ?? regionNames[locale].of(code) ?? code)
    : ''

export const normalizeLocation = (value: unknown): UserLocation | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }
  const location = value as Record<string, unknown>
  const { region, province, city, district } = location
  if (typeof region !== 'string' || !regions.has(region)) {
    return null
  }
  // Free-text subdivisions for every region; no GPS or external lookups.
  const clean = (input: unknown) => typeof input === 'string'
    ? input.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 100) || undefined
    : undefined
  const localDistrict = clean(district)
  if (region !== 'CN') {
    return { region, province: clean(province), city: clean(city), district: localDistrict }
  }
  if (province === undefined) {
    return city === undefined ? { region, district: localDistrict } : null
  }
  const selectedProvince = provinces.find((item) => item.code === province)
  if (!selectedProvince) {
    return null
  }
  if (city === undefined) {
    return { region, province: selectedProvince.code, district: localDistrict }
  }
  const selectedCity = selectedProvince.cities.find((item) => item.code === city)
  return selectedCity ? { region, province: selectedProvince.code, city: selectedCity.code, district: localDistrict } : null
}

/** Ordered, full manually selected place, independent of interface language. */
export const getLocationParts = (location: UserLocation | null, locale: 'zh-CN' | 'en-US'): string[] => {
  if (!location) return []
  const province = location.region === 'CN' ? provinces.find(item => item.code === location.province) : undefined
  const names = [getRegionName(location.region, locale),
    location.region === 'CN' ? province?.name : location.province,
    location.region === 'CN' ? province?.cities.find(item => item.code === location.city)?.name : location.city,
    location.district]
  return [...new Set(names.filter((name): name is string => !!name))]
}
