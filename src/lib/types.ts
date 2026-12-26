export interface Station {
  id: string;
  brand: string;
  name?: string;
  address: string;
  lat: number;
  lng: number;
  prices: {
    regular?: number;
    midgrade?: number;
    premium?: number;
    diesel?: number;
  };
  postedAt?: string;
  distance?: number;
}

export interface PricePoint {
  date: string;
  medianCentsPerLitre: number;
  p10CentsPerLitre?: number;
  p90CentsPerLitre?: number;
  meanCentsPerLitre?: number;
}