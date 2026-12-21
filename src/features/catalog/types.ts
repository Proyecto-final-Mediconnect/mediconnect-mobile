import type { CancellationPolicy } from '../cancellation-policy/policy';
import type { RatingSummary } from '../reviews/types';

/* Tipos del catálogo de profesionales: los mismos que la web (ENG-49, ENG-50). */

export interface Specialty {
  id: string;
  name: string;
}

/** Un profesional en la lista de `GET /catalog/professionals`. */
export interface ProfessionalCard {
  id: string;
  firstName: string;
  lastName: string;
  photoUrl: string | null;
  primarySpecialty: Specialty | null;
  specialties: Specialty[];
  /** `null` mientras el profesional no publicó su precio. */
  price: number | null;
  currency: string;
  /**
   * El promedio de sus reseñas aprobadas (ENG-82); `null` sin reseñas.
   * Opcional para tolerar un backend anterior a backend#92.
   */
  rating?: RatingSummary | null;
}

export interface Education {
  id: string;
  institution: string;
  degree: string;
  year: number | null;
}

/** `GET /professionals/:id`. */
export interface PublicProfessionalProfile {
  id: string;
  firstName: string;
  lastName: string;
  photoUrl: string | null;
  bio: string | null;
  specialties: Specialty[];
  education: Education[];
  price: number | null;
  currency: string;
  /**
   * Política de cancelación (ENG-67). El backend la manda siempre, con el
   * default si el profesional no la configuró; es opcional solo para tolerar un
   * backend anterior.
   */
  cancellationPolicy?: CancellationPolicy;
  /** Como en el catálogo: opcional para un backend anterior a backend#92. */
  rating?: RatingSummary | null;
}

export interface ProfessionalsPage {
  data: ProfessionalCard[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNextPage: boolean;
  };
}

/** Lo que filtra el backend, incluida la búsqueda por nombre o especialidad. */
export interface CatalogFilters {
  /** Nombre, apellido o especialidad; sin tildes ni mayúsculas. Vacío: sin búsqueda. */
  search: string;
  specialtyIds: string[];
  /** Tope de precio; `null` es cualquier precio. */
  maxPrice: number | null;
  /** Orden de la lista (ENG-294). No es un filtro: no recorta resultados. */
  orden: CatalogOrder;
}

/** Los órdenes de `GET /catalog/professionals?orden=` (ENG-294). */
export type CatalogOrder = 'nombre' | 'precio-asc' | 'precio-desc' | 'calificacion';

export const CATALOG_ORDER_LABELS: Record<CatalogOrder, string> = {
  nombre: 'Nombre (A-Z)',
  calificacion: 'Mejor calificados',
  'precio-asc': 'Menor precio',
  'precio-desc': 'Mayor precio',
};

export const EMPTY_FILTERS: CatalogFilters = {
  search: '',
  specialtyIds: [],
  maxPrice: null,
  orden: 'nombre',
};
