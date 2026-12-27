import { RiderCatalogSchema, type DataSourceInfo, type Rider } from '../../types/domain';

let cachedCatalog: { riders: Rider[]; dataSource: DataSourceInfo | null; generatedAt: string } | null = null;

export async function loadStaticRiderCatalogWithMeta(): Promise<{
  riders: Rider[];
  dataSource: DataSourceInfo | null;
  generatedAt: string;
}> {
  if (cachedCatalog) return cachedCatalog;

  const baseUrl = import.meta.env.BASE_URL || './';
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const response = await fetch(`${normalizedBase}data/riders-catalog.json`);
  if (!response.ok) {
    throw new Error(`Failed to load rider catalog (${response.status})`);
  }
  const raw: unknown = await response.json();
  const parsed = RiderCatalogSchema.parse(raw);
  cachedCatalog = {
    riders: parsed.riders,
    dataSource: parsed.dataSource ?? null,
    generatedAt: parsed.generatedAt,
  };
  return cachedCatalog;
}

export async function loadStaticRiderCatalog(): Promise<Rider[]> {
  const loaded = await loadStaticRiderCatalogWithMeta();
  return loaded.riders;
}
