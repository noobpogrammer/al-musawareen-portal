import type { UserProfile } from '../types';

interface MemberDetailsRow {
  full_name: string;
  full_name_ar?: string | null;
  city_raza?: string | null;
  city_domicile?: string | null;
  date_arrival?: string | null;
  mohalla?: string | null;
  cameras?: string[] | null;
  lenses?: string[] | null;
  other_equipment?: string | null;
}

export type MemberDetailsUpdate = Partial<Omit<MemberDetailsRow, 'city_domicile' | 'date_arrival'>>;

export const memberDetailsColumns = 'full_name,full_name_ar,city_raza,city_domicile,date_arrival,mohalla,cameras,lenses,other_equipment';

export function mapMemberDetails(row: MemberDetailsRow): Pick<UserProfile,
  'fullName' | 'fullNameAr' | 'cityRaza' | 'cityDomicile' | 'dateArrival' | 'mohalla' | 'cameras' | 'lenses' | 'otherEquipment'
> {
  return {
    fullName: row.full_name,
    fullNameAr: row.full_name_ar ?? undefined,
    cityRaza: row.city_raza ?? '',
    cityDomicile: row.city_domicile ?? undefined,
    dateArrival: row.date_arrival ?? undefined,
    mohalla: row.mohalla ?? undefined,
    cameras: row.cameras ?? undefined,
    lenses: row.lenses ?? undefined,
    otherEquipment: row.other_equipment ?? undefined,
  };
}
